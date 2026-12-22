// Button feedback (owner's picks E, I, M, Q from the demo, 2026-12-08): every button visibly changes under a
// mouse (FE-PRESS-01), every button shades while pressed by a finger (FE-PRESS-02), no hover colour is left
// behind after a tap (FE-PRESS-03), and the gold buttons' shine (FE-PRESS-04).
// A colour counts as a visible change only at a contrast ratio of 1.15 or more against the old colour, with
// translucent fills laid over what is behind them. A shrink alone is not a visible press (it was the only
// press feedback before, and it snaps with reduced motion).
import { test, expect } from '@playwright/test'
import { meAs, meFixture } from '../test/support/fixtures/me.js'
import { ADMIN_NOW } from '../test/support/fixtures/admin.js'
import { axeSerious } from './support/layoutChecks.js'
import { mockApi, signInAs } from './support/mockApi.js'

const OWNER = { id: 'user_owner', firstName: 'Teion', lastName: 'Sealey' }
const CLIENT = { id: 'user_ria', firstName: 'Ria', lastName: 'Baptiste' }
const SITE = ['/', '/book', '/account', '/consultation']
const ADMIN = ['/admin', '/admin/appointments', '/admin/clients?tab=all', '/admin/services', '/admin/schedule']
const BUTTONS = 'button, a.btn, a.app-button, a.adm-btn, a.navbar-book, [role="tab"]'

async function open(page, path) {
  if (path.startsWith('/admin')) {
    await page.clock.install({ time: ADMIN_NOW })
    await signInAs(page, OWNER)
    await mockApi(page, { me: meFixture({ isOwner: true }) })
  } else {
    await signInAs(page, CLIENT)
    await mockApi(page, { me: meAs('returning') })
  }
  await page.goto(path)
  await page.waitForLoadState('networkidle')
}

// What the eye gets: the element's colours (a translucent fill laid over the first solid one behind it),
// and the other properties a hover or press may use.
function look(locator) {
  return locator.evaluate((el) => {
    const parse = (c) => {
      const m = c.match(/^rgba?\(([^)]+)\)$/)
      if (m) {
        const [r, g, b, a = '1'] = m[1].split(/[\s,/]+/).filter(Boolean)
        return [+r, +g, +b, +a]
      }
      const s = c.match(/^color\(srgb ([^)]+)\)$/)
      if (s) {
        const [r, g, b, a = '1'] = s[1].split(/[\s/]+/).filter(Boolean)
        return [r * 255, g * 255, b * 255, +a]
      }
      return [0, 0, 0, 0]
    }
    const over = (top, under) => top.slice(0, 3).map((v, i) => v * top[3] + under[i] * (1 - top[3])).concat(1)
    const solidBehind = (node) => {
      const layers = []
      for (let n = node; n; n = n.parentElement) {
        const c = parse(getComputedStyle(n).backgroundColor)
        if (c[3] > 0) layers.push(c)
        if (c[3] >= 1) break
      }
      return layers.reduceRight((acc, c) => over(c, acc), [255, 255, 255, 1])
    }
    const s = getComputedStyle(el)
    const bg = solidBehind(el)
    return {
      bg,
      color: over(parse(s.color), bg),
      border: over(parse(s.borderTopColor), bg),
      backgroundImage: s.backgroundImage,
      boxShadow: s.boxShadow,
      filter: s.filter,
      underline: `${s.textDecorationLine} ${s.textDecorationThickness}`,
      after: getComputedStyle(el, '::after').transform,
      transform: s.transform,
    }
  })
}

const lum = ([r, g, b]) => {
  const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}
const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)

// The visible differences between two looks (the transform is left out: a shrink alone doesn't count)
function changes(a, b) {
  const out = []
  for (const k of ['bg', 'color', 'border']) if (ratio(a[k], b[k]) >= 1.15) out.push(k)
  for (const k of ['backgroundImage', 'boxShadow', 'filter', 'underline', 'after']) if (a[k] !== b[k]) out.push(k)
  return out
}

// The scale of a computed transform: 1 for none, else the matrix's first value
const scaleOf = (transform) => (transform === 'none' ? 1 : Number(/matrix\(([^,]+)/.exec(transform)?.[1] ?? 1))

// The element's scale once a press has had time to settle (up to a second): a colour can change a frame first
async function settledScale(locator) {
  let scale = scaleOf((await look(locator)).transform)
  for (let i = 0; i < 10 && scale > 0.995; i += 1) {
    await locator.page().waitForTimeout(100)
    scale = scaleOf((await look(locator)).transform)
  }
  return scale
}

// Polls for up to a second: reduced motion gives every transition 0.01 ms, but a frame may still be pending
async function changesAfter(locator, before, act) {
  await act()
  let now = await look(locator)
  for (let i = 0; i < 10 && changes(before, now).length === 0; i += 1) {
    await locator.page().waitForTimeout(100)
    now = await look(locator)
  }
  return { now, changed: changes(before, now) }
}

// One of each kind of button on the screen: the first enabled, visible element of each class list
async function oneOfEach(page) {
  const all = await page.locator(BUTTONS).all()
  const kinds = new Map()
  for (const b of all) {
    const info = await b.evaluate((el) => ({
      key: `${el.tagName.toLowerCase()}.${[...el.classList].sort().join('.')}`,
      usable: el.checkVisibility({ visibilityProperty: true }) && !el.disabled && el.getAttribute('aria-disabled') !== 'true',
      selected: el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-selected') === 'true',
      name: (el.textContent || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 30),
    }))
    if (info.usable && !kinds.has(info.key)) kinds.set(info.key, { ...info, locator: b })
  }
  return [...kinds.values()]
}

test.describe('FE-PRESS-01: every button reacts to a mouse', () => {
  for (const path of [...SITE, ...ADMIN]) {
    test(`${path}: each kind of button changes on hover and again on press`, async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop-chromium', 'mouse feedback, measured once')
      test.setTimeout(120_000)
      await open(page, path)
      const misses = []
      for (const b of await oneOfEach(page)) {
        await b.locator.scrollIntoViewIfNeeded()
        await page.mouse.move(1, 1)
        const rest = await look(b.locator)
        const hover = await changesAfter(b.locator, rest, () => b.locator.hover())
        // A chosen tab keeps its chosen look under the mouse (Review Focus 3); it still shades when pressed
        if (!b.selected && hover.changed.length === 0) misses.push(`${b.key} "${b.name}": no hover`)
        const press = await changesAfter(b.locator, hover.now, () => page.mouse.down())
        // Every button also shrinks while pressed (pick M; PR #37's owner's check found three that didn't)
        if ((await settledScale(b.locator)) > 0.995) misses.push(`${b.key} "${b.name}": no shrink`)
        await page.mouse.move(1, 1)
        await page.mouse.up()
        if (press.changed.length === 0) misses.push(`${b.key} "${b.name}": no press shade`)
      }
      expect(misses, misses.join('\n')).toEqual([])
    })
  }

  test('a disabled button and a chosen tab keep their look under the mouse', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'mouse feedback')
    await open(page, '/admin/schedule')
    const chosen = page.locator('.adm-chip[aria-pressed="true"], .adm-chip[aria-selected="true"]').first()
    await page.mouse.move(1, 1)
    const before = await look(chosen)
    await chosen.hover()
    await page.waitForTimeout(300)
    expect((await look(chosen)).bg).toEqual(before.bg)

    await open(page, '/admin')
    const refresh = page.getByRole('button', { name: 'Refresh' })
    await refresh.evaluate((el) => { el.disabled = true })
    await page.mouse.move(1, 1)
    const idle = await look(refresh)
    await refresh.hover({ force: true })
    await page.waitForTimeout(300)
    expect(changes(idle, await look(refresh))).toEqual([])
  })

  test('hovered buttons keep readable text (axe)', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'mouse feedback')
    await open(page, '/admin')
    await page.locator('.adm-head-actions .adm-btn--primary').hover()
    expect(await axeSerious(page)).toEqual([])
    await open(page, '/')
    await page.getByRole('link', { name: 'Book an appointment' }).first().hover()
    expect(await axeSerious(page)).toEqual([])
  })
})

// A press, held, at the phone's size and layout. Headless Chromium never sets :active from emulated touches
// (neither raw touch events nor its own tap gesture, measured 2026-12-08), so both phones press with the
// pointer; a real finger is the browser's part, checked on Teion's phone in the walkthrough.
async function holdDown(page, locator) {
  const box = await locator.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  return async () => {
    await page.mouse.move(1, 1)
    await page.mouse.up()
  }
}

test.describe('FE-PRESS-02: a held press shades the button on a phone', () => {
  const CASES = [
    ['/', (p) => p.getByRole('link', { name: 'Book an appointment' }).first()],
    ['/account', (p) => p.getByRole('link', { name: 'Book another' })],
    ['/admin', (p) => p.locator('.adm-head-actions .adm-btn--primary')],
  ]
  for (const [path, find] of CASES) {
    test(`${path}`, async ({ page }, info) => {
      test.skip(!info.project.name.startsWith('phone'), 'phones')
      await open(page, path)
      const button = find(page)
      await button.scrollIntoViewIfNeeded()
      const rest = await look(button)
      let lift
      const press = await changesAfter(button, rest, async () => {
        lift = await holdDown(page, button)
      })
      await lift()
      expect(press.changed.length, `pressed look: ${JSON.stringify(press.now)}`).toBeGreaterThan(0)
    })
  }
})

test('FE-PRESS-03: after a tap no hover colour stays behind', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-webkit', 'iPhone')
  await open(page, '/account')
  const button = page.getByRole('link', { name: 'Book another' })
  const rest = await look(button)
  await button.tap()
  await expect(page).toHaveURL(/\/book/)
  await page.goBack()
  await expect(button).toBeVisible()
  await page.waitForTimeout(300)
  expect(changes(rest, await look(button))).toEqual([])
})

test.describe('FE-PRESS-04: the gold buttons shine under a mouse', () => {
  test.use({ reducedMotion: 'no-preference' })
  test('a light crosses "Book an appointment"', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'mouse feedback')
    await open(page, '/')
    const gold = page.getByRole('link', { name: 'Book an appointment' }).first()
    await gold.scrollIntoViewIfNeeded()
    await page.mouse.move(1, 1)
    const start = (await look(gold)).after
    await gold.hover()
    await expect.poll(async () => (await look(gold)).after, { timeout: 1000 }).not.toBe(start)
  })
})

test('FE-PRESS-04: with reduced motion the gold brightens instead', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'mouse feedback')
  await open(page, '/')
  const gold = page.getByRole('link', { name: 'Book an appointment' }).first()
  await gold.scrollIntoViewIfNeeded()
  await page.mouse.move(1, 1)
  await gold.hover()
  await expect.poll(async () => (await look(gold)).filter).toContain('brightness')
})

test('FE-BUSY-06: Save notes shows a turning ring, then a ✓, and keeps its width', async ({ page }, info) => {
  test.skip(!['phone-webkit', 'desktop-chromium'].includes(info.project.name), 'iPhone and laptop')
  await open(page, '/admin/appointments/appt-ria')
  await page.route('**/api/v1/admin/appointments/appt-ria', async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback()
    await new Promise((ok) => setTimeout(ok, 600))
    const body = route.request().postDataJSON()
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'appt-ria', ownerNotes: body.ownerNotes, version: body.version + 1 }) })
  })
  await page.getByRole('textbox', { name: 'Your notes' }).fill('Likes tea')
  const save = page.getByRole('button', { name: 'Save notes' })
  const width = async () => (await save.boundingBox()).width
  const mark = () => save.evaluate((el) => {
    const after = getComputedStyle(el, '::after')
    return { content: after.content, ring: after.borderTopStyle, words: getComputedStyle(el).webkitTextFillColor }
  })
  const before = await width()
  await save.click()
  await expect(save).toHaveAttribute('aria-busy', 'true')
  expect(await mark()).toMatchObject({ ring: 'solid' })
  expect(Math.abs((await width()) - before)).toBeLessThanOrEqual(1)
  await expect(save).toHaveAttribute('data-done', '')
  expect((await mark()).content).toBe('"✓"')
  expect(Math.abs((await width()) - before)).toBeLessThanOrEqual(1)
  await expect(save).not.toHaveAttribute('data-done', { timeout: 2500 })
  expect(Math.abs((await width()) - before)).toBeLessThanOrEqual(1)
})

test('FE-PRESS-05: a just-taken time does not react to the mouse', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'mouse feedback')
  await page.clock.install({ time: new Date('2026-11-02T12:00:00Z') })
  await signInAs(page, CLIENT)
  await mockApi(page, { me: meAs('returning') })
  await page.goto('/book?service=svc-hair-styling&date=2026-11-12')
  await page.waitForLoadState('networkidle')
  // The taken chip as TimeStep draws it: a disabled React Aria radio with time-chip-taken
  const chip = page.locator('label.time-chip:not([data-selected])').first()
  await chip.evaluate((el) => {
    el.classList.add('time-chip-taken')
    el.setAttribute('data-disabled', 'true')
  })
  await chip.scrollIntoViewIfNeeded()
  await page.mouse.move(1, 1)
  const rest = await look(chip)
  await chip.hover()
  await page.waitForTimeout(300)
  expect(changes(rest, await look(chip))).toEqual([])
  await page.mouse.down()
  await page.waitForTimeout(300)
  expect(changes(rest, await look(chip))).toEqual([])
  expect((await look(chip)).transform).toBe('none')
  await page.mouse.move(1, 1)
  await page.mouse.up()
})

test('FE-PRESS-06: pressed danger buttons keep their words at 4.5:1', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'mouse feedback')
  const held = async (button) => {
    const box = await button.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.waitForTimeout(300)
    const l = await look(button)
    await page.mouse.move(1, 1)
    await page.mouse.up()
    return ratio(l.color, l.bg)
  }
  await open(page, '/account/appointments/appt-1')
  const cancel = page.getByRole('button', { name: 'Cancel appointment' })
  await cancel.scrollIntoViewIfNeeded()
  expect(await held(cancel)).toBeGreaterThanOrEqual(4.5)
  await open(page, '/admin')
  // The admin danger style, on a button that is on Today (dialogs hold the real ones)
  await page.locator('.adm-head-actions .adm-btn--primary').evaluate((el) => el.classList.replace('adm-btn--primary', 'adm-btn--danger'))
  expect(await held(page.locator('.adm-head-actions .adm-btn--danger'))).toBeGreaterThanOrEqual(4.5)
})

// PR #37's owner's check (2026-12-09): Account, Sign out and the Move arrows shaded but didn't shrink.
// Buttons shrink 0.96; full-width rows (Sign out and View site, the phone menu's account rows) 0.99.
test.describe('FE-PRESS-07: the last three buttons shrink when pressed', () => {
  // Holds a press, reads the settled look, lets go off the button so nothing is clicked
  async function pressed(page, button) {
    await button.scrollIntoViewIfNeeded()
    await page.mouse.move(1, 1)
    const rest = await look(button)
    const lift = await holdDown(page, button)
    const scale = await settledScale(button)
    const changed = changes(rest, await look(button))
    await lift()
    return { scale, changed }
  }

  test('07a: Account, Sign out and a Move arrow shrink and shade', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'mouse feedback')
    await open(page, '/')
    const account = await pressed(page, page.getByRole('button', { name: 'Account' }))
    expect(account.scale).toBeCloseTo(0.96, 2)
    await open(page, '/admin')
    const signOut = await pressed(page, page.getByRole('button', { name: 'Sign out' }))
    expect(signOut.scale).toBeCloseTo(0.99, 2)
    expect(signOut.changed).toContain('bg')
    await open(page, '/admin/services')
    const move = await pressed(page, page.locator('.svc-move:not(:disabled)').first())
    expect(move.scale).toBeCloseTo(0.96, 2)
    expect(move.changed).toContain('bg')
  })

  test('07b: a disabled Move arrow does not shrink', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'mouse feedback')
    await open(page, '/admin/services')
    const disabled = page.locator('.svc-move:disabled').first()
    await disabled.scrollIntoViewIfNeeded()
    const box = await disabled.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.waitForTimeout(300)
    expect((await look(disabled)).transform).toBe('none')
    await page.mouse.move(1, 1)
    await page.mouse.up()
  })

  test('07c: a keyboard press on Sign out neither moves nor shades', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'keyboard')
    await open(page, '/admin')
    const signOut = page.getByRole('button', { name: 'Sign out' })
    await page.mouse.move(1, 1)
    const rest = await look(signOut)
    await signOut.focus()
    await page.keyboard.down('Space')
    await page.waitForTimeout(300)
    const held = await look(signOut)
    // Let go away from the button, so the keyup doesn't sign out
    await signOut.evaluate((el) => el.blur())
    await page.keyboard.up('Space')
    expect(held.transform).toBe('none')
    expect(changes(rest, held)).not.toContain('bg')
  })

  test('07d: the phone menu\'s account rows shrink as rows', async ({ page }, info) => {
    test.skip(info.project.name !== 'phone-chromium', 'the phone menu')
    await open(page, '/')
    await page.getByRole('button', { name: 'Menu' }).click()
    const row = page.getByRole('dialog', { name: 'Menu' }).locator('.account-link').first()
    await expect(row).toBeVisible()
    expect((await pressed(page, row)).scale).toBeCloseTo(0.99, 2)
  })
})

test.describe('FE-PRESS-04 review: the shine passes under the words', () => {
  test.use({ reducedMotion: 'no-preference' })
  test('the light sits behind the label, inside the button', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'mouse feedback')
    await open(page, '/')
    const gold = page.getByRole('link', { name: 'Book an appointment' }).first()
    await gold.hover()
    const s = await gold.evaluate((el) => ({ iso: getComputedStyle(el).isolation, z: getComputedStyle(el, '::after').zIndex }))
    expect(s).toEqual({ iso: 'isolate', z: '-1' })
  })
})
