// Step D (01 §3.26 ideas 11–17, 2026-11-07): booking and account feedback, in the browser, with motion on.
import { test, expect } from '@playwright/test'
import { appointmentFixture, wigFixture } from '../test/support/fixtures/appointments.js'
import { salonInstant } from '../test/support/fixtures/availability.js'
import { meAs } from '../test/support/fixtures/me.js'
import { mockApi, signInAs } from './support/mockApi.js'

test.use({ reducedMotion: 'no-preference' })

const SHANI = { id: 'user_new', firstName: 'Shani', lastName: 'Persad' }
const T0 = new Date('2026-11-02T12:00:00Z')
const T1100 = salonInstant('2026-11-12', '11:00')
const SVC = 'svc-hair-styling'
const isPhone = (info) => info.project.name.startsWith('phone')
const pickTime = (page, time) => page.locator('label.time-chip', { hasText: new RegExp(`^${time}$`) }).click()
const names = (sel, pseudo) => (page) =>
  page.locator(sel).first().evaluate((el, p) => el.getAnimations({ subtree: Boolean(p) }).map((a) => a.animationName ?? ''), pseudo)

function accountState() {
  const state = { appts: { 'appt-1': appointmentFixture(), 'appt-2': wigFixture() }, slow: 0 }
  state.options = {
    me: meAs('returning', { eligibility: { upcomingCount: 2 } }),
    appointment: (id) => state.appts[id] ?? null,
    appointments: () => ({ data: Object.values(state.appts), nextCursor: null }),
    extra: {
      'POST /api/v1/me/appointments/appt-1/cancel': async () => {
        if (state.slow) await new Promise((r) => setTimeout(r, state.slow))
        state.appts['appt-1'] = appointmentFixture({ status: 'cancelled', canCancel: false, cancellation: { at: T0.toISOString(), by: 'client' } })
        return { status: 200, body: state.appts['appt-1'] }
      },
    },
  }
  return state
}

async function start(page, options) {
  await page.clock.install({ time: T0 })
  await signInAs(page, SHANI)
  await mockApi(page, options)
}

async function open(page, path, h1) {
  await page.goto(path)
  await expect(page.getByRole('heading', { level: 1, name: h1 })).toBeVisible()
  await page.waitForLoadState('networkidle')
}

test('idea 11: a waiting button shows a turning spinner, and presses in', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'desktop')
  const state = accountState()
  state.slow = 1500
  await start(page, state.options)
  await open(page, '/account/appointments/appt-1', 'Appointment')
  await page.getByRole('button', { name: 'Cancel appointment' }).click()
  const dialog = page.getByRole('dialog', { name: 'Cancel this appointment?' })
  await dialog.getByRole('button', { name: 'Cancel appointment' }).click()
  const busy = dialog.getByRole('button', { name: 'Cancelling…' })
  await expect(busy).toHaveAttribute('aria-busy', 'true')
  const spinner = await busy.evaluate((el) => ({ name: getComputedStyle(el, '::before').animationName, content: getComputedStyle(el, '::before').content }))
  expect(spinner).toEqual({ name: 'spin', content: '""' })
})

test('idea 12: a time chosen by pointer glides there (a view transition), by keyboard it does not', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium' && info.project.name !== 'phone-chromium', 'Chromium has typed view transitions')
  await page.addInitScript(() => {
    window.__vt = []
    const real = document.startViewTransition?.bind(document)
    if (real) document.startViewTransition = (arg) => {
      window.__vt.push(typeof arg === 'function' ? 'plain' : (arg?.types ?? []).join(','))
      return real(arg)
    }
  })
  await start(page, { me: meAs('returning') })
  await open(page, `/book?service=${SVC}&date=2026-11-12&time=${encodeURIComponent(T1100)}`, isPhone(info) ? 'Choose a time' : 'Choose a day and time')
  await pickTime(page, '1:00 PM')
  await expect(page.locator('label.time-chip[data-selected]')).toHaveText('1:00 PM')
  expect(await page.evaluate(() => window.__vt)).toEqual(['choice'])
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(100)
  expect(await page.evaluate(() => window.__vt)).toEqual(['choice'])
})

test('idea 12: a day chosen by pointer pops', async ({ page }, info) => {
  test.skip(isPhone(info), 'the day and the times share a screen from 768 px')
  await start(page, { me: meAs('returning') })
  await open(page, `/book?service=${SVC}&date=2026-11-12`, 'Choose a day and time')
  await page.getByRole('button', { name: /(^|\W)16 November 2026\b/ }).click()
  await expect.poll(() => names('.cal-day[data-selected]')(page)).toContain('choice-pop')
})

test('idea 13: the Upcoming/Past marker slides to the tab', async ({ page }, info) => {
  test.skip(info.project.name === 'phone-webkit', 'one engine is enough')
  const state = accountState()
  await start(page, state.options)
  await open(page, '/account/appointments', 'My appointments')
  const marker = () => page.locator('.appt-tabs').evaluate((el) => {
    const cs = getComputedStyle(el, '::before')
    return { translate: cs.translate, duration: cs.transitionDuration }
  })
  const before = await marker()
  expect(before.duration).not.toBe('0s')
  await page.getByRole('link', { name: 'Past' }).click()
  await expect.poll(async () => (await marker()).translate).toBe('100%')
  expect(before.translate).not.toBe('100%')
})

test('idea 14: rows cascade in once, each a little after the one above', async ({ page }) => {
  const state = accountState()
  await start(page, state.options)
  await page.goto('/account/appointments')
  await expect(page.locator('.appt-list .appt')).toHaveCount(2)
  // read from the style, so a fast engine that has already finished the cascade still answers
  const rows = await page.locator('.appt-list .appt').evaluateAll((els) =>
    els.map((el) => ({ name: getComputedStyle(el).animationName, delay: parseFloat(getComputedStyle(el).animationDelay) })))
  expect(rows.map((r) => r.name)).toEqual(['rise', 'rise'])
  expect(rows[1].delay).toBeGreaterThan(rows[0].delay)
})

test('idea 16: after a cancel the new status settles in from a blur', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'desktop')
  const state = accountState()
  await start(page, state.options)
  await open(page, '/account/appointments/appt-1', 'Appointment')
  await page.getByRole('button', { name: 'Cancel appointment' }).click()
  await page.getByRole('dialog', { name: 'Cancel this appointment?' }).getByRole('button', { name: 'Cancel appointment' }).click()
  const pill = page.locator('.pill', { hasText: 'Cancelled' })
  await expect(pill).toHaveAttribute('data-changed', 'true')
  await expect.poll(() => pill.evaluate((el) => el.getAnimations().map((a) => a.animationName))).toContain('pill-settle')
})

test('idea 17: on a phone the cancel sheet closes when swiped down, and springs back from a small drag', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-chromium', 'phone (Chromium pointer events)')
  const state = accountState()
  await start(page, state.options)
  await open(page, '/account/appointments/appt-1', 'Appointment')
  const openSheet = async () => {
    await page.getByRole('button', { name: 'Cancel appointment' }).click()
    const dialog = page.getByRole('dialog', { name: 'Cancel this appointment?' })
    await expect(dialog).toBeVisible()
    await page.waitForTimeout(350)
    return dialog
  }
  const drag = async (dialog, dy) => {
    const box = await dialog.locator('.dialog-handle').boundingBox()
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    for (let i = 1; i <= 6; i++) await page.mouse.move(x, y + (dy * i) / 6)
    await page.mouse.up()
  }
  let dialog = await openSheet()
  await drag(dialog, 30)
  await page.waitForTimeout(400)
  await expect(dialog).toBeVisible()
  expect(await dialog.evaluate((el) => getComputedStyle(el).translate)).toMatch(/^(none|0px)$/)
  await drag(dialog, 200)
  await expect(dialog).toBeHidden()
  // nothing was sent: a swipe is Keep
  expect(state.appts['appt-1'].status).toBe('confirmed')
  dialog = await openSheet()
  await expect(dialog.getByRole('button', { name: 'Keep appointment' })).toBeFocused()
})

test('with reduced motion none of it moves', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'desktop')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const state = accountState()
  await start(page, state.options)
  await page.goto('/account/appointments')
  await expect(page.locator('.appt-list .appt')).toHaveCount(2)
  const running = await page.evaluate(() =>
    document.getAnimations().filter((a) => (a.effect?.getComputedTiming().duration ?? 0) > 1).map((a) => a.animationName))
  expect(running).toEqual([])
})

// Final review fixes
test('review: the sheet handle is a 44 px strip that takes the drag from the browser', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-chromium', 'phone')
  const state = accountState()
  await start(page, state.options)
  await open(page, '/account/appointments/appt-1', 'Appointment')
  await page.getByRole('button', { name: 'Cancel appointment' }).click()
  const handle = page.getByRole('dialog', { name: 'Cancel this appointment?' }).locator('.dialog-handle')
  const box = await handle.boundingBox()
  // A sub-pixel box (43.99997 px) is still a 44 px strip (known issues, 2026-12-07)
  expect(Math.round(box.height)).toBeGreaterThanOrEqual(44)
  expect(await handle.evaluate((el) => getComputedStyle(el).touchAction)).toBe('none')
})

test('review: a day chosen with the keyboard does not pop', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'desktop')
  await start(page, { me: meAs('returning') })
  await open(page, `/book?service=${SVC}&date=2026-11-12`, 'Choose a day and time')
  await page.getByRole('button', { name: /(^|\W)12 November 2026\b/ }).focus()
  // four days on: Monday 16 (Sunday 15 is closed)
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect(page.locator('.cal-day[data-selected]')).toHaveText(/16/)
  await page.keyboard.press('Tab')
  await page.waitForTimeout(50)
  expect(await names('.cal-day[data-selected]')(page)).not.toContain('choice-pop')
})

test('review: outside a choice the chosen chip has no transition name (page cross-fades stay whole)', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'desktop')
  await start(page, { me: meAs('returning') })
  await open(page, `/book?service=${SVC}&date=2026-11-12&time=${encodeURIComponent(T1100)}`, 'Choose a day and time')
  expect(await page.locator('label.time-chip[data-selected]').evaluate((el) => getComputedStyle(el).viewTransitionName)).toBe('none')
})

test('review: hovering the open sheet does not lift the row behind it', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'desktop')
  const state = accountState()
  await start(page, state.options)
  await open(page, '/account/appointments', 'My appointments')
  await page.getByRole('button', { name: /^Cancel the appointment/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Cancel this appointment?' })
  await dialog.getByText('Reason (optional)').hover()
  await page.waitForTimeout(250)
  expect(await page.locator('.appt-list .appt').first().evaluate((el) => getComputedStyle(el).translate)).toBe('none')
})
