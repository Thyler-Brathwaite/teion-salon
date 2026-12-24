import { test, expect } from '@playwright/test'
import { mockApi } from './support/mockApi.js'
import { axeSerious, findOverflow } from './support/layoutChecks.js'
import { salonFixture } from '../test/support/fixtures/salon.js'
import { teionServicesFixture } from '../test/support/fixtures/services.js'

test.beforeEach(async ({ page }) => {
  await mockApi(page, { services: teionServicesFixture() })
})

const LINKS = ['About us', 'Services', 'Our work', 'Consultation', 'Contact']

async function expectLandedUnderHeader(page, selector) {
  await expect(page.locator(selector)).toBeVisible()
  await expect
    .poll(async () => {
      const header = await page.locator('header').boundingBox()
      const target = await page.locator(selector).boundingBox()
      const gap = target.y - (header.y + header.height)
      return gap >= -1 && gap <= 24
    })
    .toBe(true)
}

for (const width of [320, 390]) {
  test(`FE-HOME-07: phone header and menu at ${width}`, async ({ page }, info) => {
    test.skip(!info.project.name.startsWith('phone'), 'phone projects only')
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/')
    await expect(page.getByRole('banner').getByRole('link', { name: 'Book now' })).toBeVisible()
    const menu = page.getByRole('button', { name: 'Menu' })
    await menu.click()
    const dialog = page.getByRole('dialog', { name: 'Menu' })
    await expect(dialog).toBeVisible()
    for (const name of LINKS) await expect(dialog.getByRole('link', { name })).toBeVisible()
    await dialog.getByRole('button', { name: 'Close' }).click()
    await expect(dialog).toBeHidden()
    await expect(menu).toBeFocused()
    await menu.click()
    await page.getByRole('dialog', { name: 'Menu' }).getByRole('link', { name: 'Services' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page).toHaveURL(/\/#services$/)
    await expectLandedUnderHeader(page, '#services')
  })
}

for (const from of ['/nope', '/consultation']) {
test(`FE-HOME-07b: from ${from}, Services lands on /#services under the header`, async ({ page }) => {
  await page.goto(from)
  if ((page.viewportSize()?.width ?? 0) < 1024) {
    await page.getByRole('button', { name: 'Menu' }).click()
    await page.getByRole('dialog', { name: 'Menu' }).getByRole('link', { name: 'Services' }).click()
  } else {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Services' }).click()
  }
  await expect(page).toHaveURL(/\/#services$/)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expectLandedUnderHeader(page, '#services')
})
}

test('FE-HOME-12: the name and both hero buttons are in the first viewport', async ({ page }) => {
  await page.goto('/')
  const vh = page.viewportSize().height
  for (const locator of [
    page.getByRole('heading', { level: 1, name: "Teion's Salon" }),
    page.getByRole('link', { name: 'Book an appointment' }).first(),
    page.locator('#top').getByRole('link', { name: 'Services' }),
  ]) {
    await expect(locator).toBeVisible()
    const box = await locator.boundingBox()
    expect(box.y + box.height).toBeLessThanOrEqual(vh)
  }
})

for (const [width, height] of [[390, 844], [1440, 900]]) {
  test(`FE-HOME-14: hero is centred and Meet Teion is composed at ${width}`, async ({ page }, info) => {
    test.skip(info.project.name !== (width === 390 ? 'phone-chromium' : 'desktop-chromium'), 'one project per width')
    await page.setViewportSize({ width, height })
    await page.goto('/')
    const hero = page.locator('#top')
    const centre = async (loc) => {
      const b = await loc.boundingBox()
      return b.x + b.width / 2
    }
    for (const loc of [
      hero.getByRole('heading', { level: 1 }),
      hero.locator('.hero-tagline'),
      hero.locator('.hero-lead'),
    ]) {
      expect(Math.abs((await centre(loc)) - width / 2)).toBeLessThanOrEqual(2)
    }
    // the buttons themselves, not their full-width row
    const buttons = await hero.locator('.hero-actions .btn').evaluateAll((els) => {
      const rs = els.map((e) => e.getBoundingClientRect())
      return { left: Math.min(...rs.map((r) => r.left)), right: Math.max(...rs.map((r) => r.right)) }
    })
    expect(Math.abs((buttons.left + buttons.right) / 2 - width / 2)).toBeLessThanOrEqual(2)
    // the name stays on one line
    const h1 = await hero.getByRole('heading', { level: 1 }).boundingBox()
    expect(h1.height).toBeLessThan(width * 0.5)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)

    const owner = page.locator('#owner')
    await owner.scrollIntoViewIfNeeded()
    const portrait = await owner.getByRole('img', { name: 'Teion Sealey, owner and hair stylist' }).boundingBox()
    const label = await owner.locator('.owner-label').boundingBox()
    const title = await owner.getByRole('heading', { level: 2, name: 'Meet Teion' }).boundingBox()
    if (width >= 1024) {
      expect(portrait.x + portrait.width).toBeLessThanOrEqual(label.x + 1)
      expect(label.x + label.width).toBeLessThanOrEqual(title.x + 1)
    } else {
      expect(portrait.y).toBeLessThan(label.y)
      expect(label.y).toBeLessThan(title.y)
    }

    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({ path: `test-results/f2-before-after/hero-${width}.png` })
    await owner.screenshot({ path: `test-results/f2-before-after/owner-${width}.png` })
  })
}

for (const width of [320, 360]) {
  test(`FE-HOME-14c: at ${width} the hero's logo, lead and buttons fit, the logo centred`, async ({ page }, info) => {
    test.skip(!info.project.name.startsWith('phone'), 'phone projects only')
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/')
    await page.evaluate(() => document.fonts.ready)
    const r = await page.locator('#top').evaluate((hero) => {
      // the text's own extent, not its box: nowrap text can run past its box
      const textRect = (el) => {
        const range = document.createRange()
        range.selectNodeContents(el)
        return range.getBoundingClientRect()
      }
      const vw = window.innerWidth
      // the name is the logo since 01 §3.57: its box is what shows
      const name = hero.querySelector('h1 img').getBoundingClientRect()
      const out = { outside: [], offCentre: 0 }
      const parts = [['logo', name], ['lead', textRect(hero.querySelector('.hero-lead'))]]
      for (const b of hero.querySelectorAll('.hero-actions .btn')) {
        parts.push([b.textContent.trim(), b.getBoundingClientRect()], [`${b.textContent.trim()} text`, textRect(b)])
      }
      for (const [what, rect] of parts) {
        if (rect.left < -0.5 || rect.right > vw + 0.5) out.outside.push(`${what} ${Math.round(rect.left)}..${Math.round(rect.right)}`)
      }
      out.offCentre = Math.round(Math.abs((name.left + name.right) / 2 - vw / 2))
      return out
    })
    expect(r.outside).toEqual([])
    expect(r.offCentre).toBeLessThanOrEqual(2)
  })
}

// FE-HERO-04 (01 §3.57): the logo is mockup F's size at every width, inside the screen, centred, and never shown
// larger than its file at 2x. Below 1024 px: clamp(16rem, 86vw, 35rem); from 1024 px: min(44vw, 40rem).
const logoWidth = (vw) => (vw >= 1024 ? Math.min(0.44 * vw, 640) : Math.min(Math.max(256, 0.86 * vw), 560))
for (const [width, projects] of [
  [320, 'phone'],
  [360, 'phone'],
  [390, 'phone'],
  [768, 'phone'],
  [1023, 'desktop'],
  [1024, 'desktop'],
  [1440, 'desktop'],
]) {
  test(`FE-HERO-04: at ${width} the logo is its size, centred and sharp`, async ({ page }, info) => {
    test.skip(!info.project.name.startsWith(projects), `${projects} projects only`)
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    const img = page.locator('#top h1 img')
    await img.evaluate((el) => el.decode())
    const r = await img.evaluate((el) => {
      const rect = el.getBoundingClientRect()
      // naturalWidth is divided by the srcset density, so read the file the browser chose instead
      const natural = /logo-hero-1280-/.test(el.currentSrc) ? 1280 : /logo-hero-720-/.test(el.currentSrc) ? 720 : 0
      return { left: rect.left, right: rect.right, width: rect.width, vw: window.innerWidth, natural, dpr: devicePixelRatio }
    })
    expect(r.left).toBeGreaterThanOrEqual(-0.5)
    expect(r.right).toBeLessThanOrEqual(r.vw + 0.5)
    expect(Math.abs((r.left + r.right) / 2 - r.vw / 2)).toBeLessThanOrEqual(2)
    expect(Math.abs(r.width - logoWidth(r.vw)), `width ${r.width} at ${r.vw}`).toBeLessThanOrEqual(2)
    expect(r.natural).toBeGreaterThanOrEqual(r.width * Math.min(r.dpr, 2))
  })
}

for (const width of [320, 390, 768]) {
  test(`FE-HOME-11: the week list fits at ${width} without clipping`, async ({ page }, info) => {
    test.skip(info.project.name !== 'phone-chromium', 'one project is enough for the geometry')
    await page.setViewportSize({ width, height: 900 })
    await mockApi(page, {
      services: teionServicesFixture(),
      salon: salonFixture({
        closures: [{ startAt: '2099-12-02T04:00:00Z', endAt: '2099-12-05T04:00:00Z', publicLabel: 'Closed for a long family event and training '.repeat(4) }],
      }),
    })
    await page.goto('/')
    const week = page.locator('#contact').getByRole('list', { name: 'Opening hours' })
    await expect(week.getByRole('listitem')).toHaveCount(7)
    await expect(page.locator('#contact .hours-closures li')).toHaveCount(1)
    const fits = await page.locator('#contact').evaluate((section) => {
      const list = section.querySelector('[aria-label="Opening hours"]')
      const closures = section.querySelector('.hours-closures')
      const rect = list.getBoundingClientRect()
      const cells = [...list.querySelectorAll('li > *')]
      return {
        list: list.scrollWidth <= list.clientWidth,
        closures: closures.scrollWidth <= closures.clientWidth,
        page: document.documentElement.scrollWidth <= window.innerWidth,
        cells: cells.every((c) => c.scrollWidth <= c.clientWidth + 1 && c.getBoundingClientRect().right <= rect.right + 1),
      }
    })
    expect(fits).toEqual({ list: true, closures: true, page: true, cells: true })
  })
}

test('running text in the hours section and the footer uses the full ink, never muted', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'colour check, one project')
  await page.goto('/')
  await expect(page.locator('#contact .hours-week li')).toHaveCount(7)
  // polled: the seven rows exist while the hours load, and under reduced motion (Ruling O) base.css gives
  // every element a 0.01 ms transition, so a colour read in the frame of a class change is the old one
  await expect.poll(() => page.evaluate(() => {
    const ink = (el) => {
      const probe = document.createElement('span')
      probe.style.color = 'var(--ink)'
      el.closest('[data-field]').appendChild(probe)
      const c = getComputedStyle(probe).color
      probe.remove()
      return c
    }
    const tuesday = [...document.querySelectorAll('#contact .hours-day')].find((li) => li.textContent.includes('Tuesday'))
    const closedCell = tuesday.querySelector('.hours-time')
    const tuesdayName = tuesday.querySelector('.hours-day-name')
    const foot = [...document.querySelectorAll('footer p')]
    const find = (t) => foot.find((p) => p.textContent.includes(t))
    const pairs = { closed: closedCell, tuesdayName, address: find('Goodwill Road'), plus: find('Plus code'), hours: find('Closed Tuesday'), legal: find('© 2026') }
    return Object.fromEntries(Object.entries(pairs).map(([k, el]) => [k, getComputedStyle(el).color === ink(el)]))
  })).toEqual({ closed: true, tuesdayName: true, address: true, plus: true, hours: true, legal: true })
})

test('FE-HOME-10: the gallery ends above the next section at every width', async ({ page }, info) => {
  const widths = { 'phone-chromium': 390, 'phone-webkit': 390, 'tablet-chromium': 768, 'desktop-chromium': 1440 }
  await page.goto('/')
  const gallery = page.locator('#gallery')
  await gallery.scrollIntoViewIfNeeded()
  await page.evaluate(() => Promise.all([...document.querySelectorAll('#gallery img')].map((i) => { i.loading = 'eager'; return i.decode().catch(() => {}) })))
  const gap = await page.evaluate(() => {
    const g = document.querySelector('#gallery')
    return g.nextElementSibling.getBoundingClientRect().top - g.getBoundingClientRect().bottom
  })
  expect(gap).toBeGreaterThanOrEqual(-1)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
  expect(overflow).toBe(true)
  const w = widths[info.project.name]
  if (info.project.name === 'phone-chromium' || info.project.name === 'tablet-chromium' || info.project.name === 'desktop-chromium') {
    await gallery.screenshot({ path: `test-results/f2-before-after/gallery-${w}.png` })
  }
})

test('FE-RSP-07: tapping a gallery image leaves no hover transform on touch', async ({ page }, info) => {
  test.skip(!info.project.name.startsWith('phone') && info.project.name !== 'tablet-chromium', 'touch projects only')
  await page.goto('/')
  const img = page.locator('#gallery img').first()
  await img.scrollIntoViewIfNeeded()
  await img.tap()
  expect(await img.evaluate((el) => getComputedStyle(el).transform)).toBe('none')
})

test('FE-HOME-13: Why, How booking works and Final fit, use full ink and have 44 px targets', async ({ page }, info) => {
  await page.goto('/')
  await expect(page.locator('#final')).toBeAttached()
  const result = await page.evaluate(() => {
    const out = { overflow: document.documentElement.scrollWidth > window.innerWidth, muted: [], small: [], cols: 0 }
    for (const id of ['why', 'how-booking-works', 'final']) {
      const section = document.getElementById(id)
      const probe = document.createElement('span')
      probe.style.color = 'var(--ink)'
      section.appendChild(probe)
      const ink = getComputedStyle(probe).color
      probe.remove()
      for (const el of section.querySelectorAll('p, h2, h3, li, .how-tel')) {
        if (getComputedStyle(el).color !== ink) out.muted.push(`${id}: ${el.className}`)
      }
      for (const el of section.querySelectorAll('a:not(.how-tel)')) { // .how-tel is an inline link in a paragraph: exempt from the 44 px rule
        if (el.getBoundingClientRect().height < 44) out.small.push(el.textContent)
      }
    }
    out.cols = new Set([...document.querySelectorAll('#why .why-col')].map((c) => c.getBoundingClientRect().top)).size
    return out
  })
  expect(result.overflow).toBe(false)
  expect(result.muted).toEqual([])
  expect(result.small).toEqual([])
  const expectedRows = { 'phone-chromium': 4, 'phone-webkit': 4, 'tablet-chromium': 2, 'desktop-chromium': 1 }[info.project.name]
  expect(result.cols).toBe(expectedRows)

  if (['phone-chromium', 'desktop-chromium'].includes(info.project.name)) {
    const w = info.project.name === 'phone-chromium' ? 390 : 1440
    for (const [name, id] of [['why', 'why'], ['how', 'how-booking-works'], ['final', 'final']]) {
      await page.locator(`#${id}`).scrollIntoViewIfNeeded()
      await page.locator(`#${id}`).screenshot({ path: `test-results/f2-before-after/${name}-${w}.png` })
    }
  }
})

for (const [width, height] of [[390, 844], [1440, 900]]) {
  test(`FE-CNS-03: consultation links and sign-in redirect at ${width}`, async ({ page }, info) => {
    test.skip(info.project.name !== (width === 390 ? 'phone-chromium' : 'desktop-chromium'), 'one project per width')
    await page.setViewportSize({ width, height })
    const openNav = async () => {
      if (width < 1024) {
        await page.getByRole('button', { name: 'Menu' }).click()
        return page.getByRole('dialog', { name: 'Menu' })
      }
      return page.getByRole('navigation', { name: 'Main' })
    }
    await page.goto('/')
    await (await openNav()).getByRole('link', { name: 'Consultation' }).click()
    await expect(page).toHaveURL(/\/consultation$/)
    await page.goto('/')
    await page.locator('#services').getByRole('link', { name: 'Book a consultation' }).click()
    await expect(page).toHaveURL(/\/consultation$/)
    await page.goto('/')
    await page.getByRole('link', { name: 'Book a consultation' }).last().click()
    await expect(page).toHaveURL(/\/consultation$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Book a consultation' })).toBeVisible()
    const family = (sel) => page.locator(sel).first().evaluate((el) => getComputedStyle(el).fontFamily)
    const lede = await family('.consult-lede')
    expect(lede).toContain('Archivo')
    expect(lede).toBe(await family('.consult-body p'))
    await page.getByRole('link', { name: 'Choose a time' }).click()
    await expect(page).toHaveURL(/\/sign-in\?redirect_url=%2Fbook%3Fservice%3Dsvc-consultation/)
  })

  test(`consultation screenshot at ${width}`, async ({ page }, info) => {
    test.skip(info.project.name !== (width === 390 ? 'phone-chromium' : 'desktop-chromium'), 'one project per width')
    await page.setViewportSize({ width, height })
    await page.goto('/consultation')
    await expect(page.getByRole('link', { name: 'Choose a time' })).toBeVisible()
    await page.screenshot({ path: `test-results/f2-before-after/consultation-${width}.png`, fullPage: true })
  })
}

// ---- Task 10: landing-wide checks (FE-A11Y-02..04, FE-RSP-01..04/10, FE-SEO-07) ----

const FIXED_NOW = '2026-11-02T14:42:00Z' // Mon 10:42 Trinidad time
const PAGES = ['/', '/consultation']

async function openLanding(page, path = '/') {
  await page.clock.setFixedTime(FIXED_NOW)
  await page.goto(path)
  if (path === '/') {
    await expect(page.locator('#services .service-card')).toHaveCount(7)
    await expect(page.locator('#contact .hours-week li')).toHaveCount(7)
  } else {
    await expect(page.getByRole('link', { name: 'Choose a time' })).toBeVisible()
  }
  await page.evaluate(() => document.fonts.ready)
}

// Presses Tab until focus leaves the page or wraps, describing each focused element.
async function tabThrough(page, limit = 200) {
  const seen = []
  for (let i = 0; i < limit; i += 1) {
    await page.keyboard.press('Tab')
    const info = await page.evaluate((i) => {
      const el = document.activeElement
      if (!el || el === document.body) return null
      const first = !el.dataset.tabSeen
      if (first) el.dataset.tabSeen = String(i)
      const cs = getComputedStyle(el)
      return {
        key: el.dataset.tabSeen,
        first,
        tag: el.tagName.toLowerCase(),
        tabindex: el.getAttribute('tabindex'),
        label: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 40),
        outline: cs.outlineStyle,
        outlineWidth: parseFloat(cs.outlineWidth) || 0,
        shadow: cs.boxShadow,
      }
    }, i)
    if (!info || !info.first) break
    seen.push(info)
  }
  return seen
}

test('FE-A11Y-02: every interactive element is a link or button, reached by Tab in reading order', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'keyboard order, one project')
  await openLanding(page)
  const seen = await tabThrough(page)
  expect(seen.length).toBeGreaterThan(15)
  const bad = seen.filter((s) => !(s.tag === 'a' || s.tag === 'button' || s.tabindex === '0')).map((s) => `${s.tag} "${s.label}"`)
  expect(bad).toEqual([])
  // DOM order: each focused element follows the one before it.
  const ordered = await page.evaluate((keys) => {
    const els = keys.map((k) => document.querySelector(`[data-tab-seen="${k}"]`))
    return els.every((el, i) => i === 0 || (els[i - 1].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0)
  }, seen.map((s) => s.key))
  expect(ordered).toBe(true)
  // Nothing that looks clickable (cursor: pointer) lacks a role.
  const roleless = await page.evaluate(() =>
    [...document.querySelectorAll('body *')]
      .filter((el) => getComputedStyle(el).cursor === 'pointer')
      .filter((el) => !el.closest('a[href], button, summary, label, [role="button"], [role="link"]'))
      .map((el) => `${el.tagName.toLowerCase()}.${el.className}`),
  )
  expect(roleless).toEqual([])
})

for (const path of PAGES) {
  test(`FE-A11Y-03: axe finds no serious or critical issues on ${path}`, async ({ page }, info) => {
    test.skip(info.project.name === 'tablet-chromium', 'phone and desktop sizes')
    await openLanding(page, path)
    expect(await axeSerious(page)).toEqual([])
  })

  test(`FE-A11Y-04: every control shows a focus ring when reached by keyboard on ${path}`, async ({ page }, info) => {
    test.skip(info.project.name === 'phone-webkit', 'mobile WebKit emulation does not move focus on Tab')
    await openLanding(page, path)
    const seen = await tabThrough(page)
    expect(seen.length).toBeGreaterThan(3)
    const invisible = seen
      .filter((s) => (s.outline === 'none' || s.outlineWidth === 0) && (!s.shadow || s.shadow === 'none'))
      .map((s) => `${s.tag} "${s.label}"`)
    expect(invisible).toEqual([])
  })
}

test('FE-RSP-01: no horizontal overflow at 320, 390, 768, 1024 and 1440', async ({ page }, info) => {
  // Desktop Chromium resizes through every width; the other projects check their own.
  const widths = info.project.name === 'desktop-chromium' ? [320, 390, 768, 1024, 1440] : [page.viewportSize().width]
  for (const path of PAGES) {
    for (const width of widths) {
      if (info.project.name === 'desktop-chromium') await page.setViewportSize({ width, height: 900 })
      await openLanding(page, path)
      const r = await findOverflow(page)
      // No overflow rule on html/body: clip or hidden there would hide real overflow instead of fixing it.
      expect({ path, width, ...r }).toEqual({ path, width, fits: true, html: 'visible', body: 'visible', outside: [] })
    }
  }
})

// FE-RSP-01 lets a clipping ancestor hold an element in, so nothing that holds the hero's text may clip:
// only the photo's own frame does, for its settle and drift (final review of Task 11, Important 2).
test('FE-RSP-01c: in the hero only the photo frame clips, so FE-RSP-01 still sees the text', async ({ page }) => {
  await openLanding(page)
  const r = await page.locator('#top').evaluate((hero) => {
    const clips = (el) => {
      const cs = getComputedStyle(el)
      return cs.overflowX !== 'visible' || cs.overflowY !== 'visible'
    }
    const holders = new Set()
    for (const el of hero.querySelectorAll('h1, p, a')) {
      for (let n = el.parentElement; n && n !== document.documentElement; n = n.parentElement) {
        if (clips(n)) holders.add(`${n.tagName.toLowerCase()}.${[...n.classList].join('.')}`)
      }
    }
    return { holders: [...holders], frame: clips(hero.querySelector('.hero-photo').parentElement) }
  })
  expect(r).toEqual({ holders: [], frame: true })
})

test('FE-RSP-02: header, hero, card and hours targets are at least 44 x 44', async ({ page }) => {
  await openLanding(page)
  const small = await page.evaluate(() => {
    const out = []
    for (const sel of ['header.navbar', '#top', '#services .service-card', '#contact']) {
      for (const scope of document.querySelectorAll(sel)) {
        for (const el of scope.querySelectorAll('a, button')) {
          if (el.closest('dialog:not([open])') || el.classList.contains('skip-link')) continue
          const r = el.getBoundingClientRect()
          if (r.width === 0 && r.height === 0) continue // not displayed at this width
          if (r.width < 44 || r.height < 44) out.push(`${sel}: "${el.textContent.trim()}" ${Math.round(r.width)}x${Math.round(r.height)}`)
        }
      }
    }
    return out
  })
  expect(small).toEqual([])
})

test('FE-RSP-03: the landing and consultation pages have no inputs (the 16 px rule applies from F3)', async ({ page }) => {
  for (const path of PAGES) {
    await openLanding(page, path)
    await expect(page.locator('input, textarea, select')).toHaveCount(0)
  }
})

test('FE-RSP-04: the header pads for safe areas and never covers a focused menu link', async ({ page }) => {
  await openLanding(page)
  const viewport = await page.locator('meta[name="viewport"]').getAttribute('content')
  expect(viewport).toContain('viewport-fit=cover')
  // Computed values resolve env() to px, and a shorthand holding env() leaves its longhands empty in the
  // CSSOM, so read each header rule's own text: every rule that sets padding must pad for both side insets.
  const rules = await page.evaluate(() => {
    const found = []
    const walk = (list) => {
      for (const rule of list) {
        if (rule.cssRules) walk(rule.cssRules)
        if (rule.selectorText?.split(',').some((s) => s.trim() === '.navbar') && /padding/.test(rule.style.cssText)) {
          found.push(rule.style.cssText.match(/padding[^;]*;/g).join(' '))
        }
      }
    }
    for (const sheet of document.styleSheets) {
      try { walk(sheet.cssRules) } catch { /* cross-origin sheet */ }
    }
    return found
  })
  expect(rules.length).toBeGreaterThan(0)
  expect(rules.filter((t) => !(t.includes('safe-area-inset-left') && t.includes('safe-area-inset-right')))).toEqual([])

  if ((page.viewportSize()?.width ?? 0) < 1024) {
    await page.getByRole('button', { name: 'Menu' }).click()
    const links = page.getByRole('dialog', { name: 'Menu' }).getByRole('link')
    const n = await links.count()
    expect(n).toBeGreaterThan(5)
    for (let i = 0; i < n; i += 1) {
      await links.nth(i).focus()
      const onTop = await links.nth(i).evaluate((el) => {
        const r = el.getBoundingClientRect()
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        return hit === el || el.contains(hit)
      })
      expect(onTop).toBe(true)
    }
  }
})

for (const width of [390, 768, 1440]) {
  test(`FE-RSP-10: landing type, case and ink at ${width}`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'one project, widths set per test')
    await page.setViewportSize({ width, height: 900 })
    await openLanding(page)
    const report = await page.evaluate(() => {
      const TOKENS = ['--d1', '--d-tag', '--d2', '--d3', '--t-lead', '--t-body', '--t-ui', '--t-small']
      // a fresh probe per token: under reduced motion (Ruling O) base.css gives every element a 0.01 ms
      // transition, so a reused probe would still read the previous token's size
      const sizes = TOKENS.map((t) => {
        const probe = document.createElement('span')
        probe.style.fontSize = `var(${t})`
        document.body.appendChild(probe)
        const size = parseFloat(getComputedStyle(probe).fontSize)
        probe.remove()
        return size
      })
      const inkOf = (el) => {
        const p = document.createElement('span')
        p.style.color = 'var(--ink)'
        el.closest('[data-field]').appendChild(p)
        const c = getComputedStyle(p).color
        p.remove()
        return c
      }
      const visible = (el) => {
        const r = el.getBoundingClientRect()
        return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== 'hidden'
      }
      const name = (el) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} "${el.textContent.trim().slice(0, 30)}"`
      const skip = 'script, style, noscript, dialog:not([open]), .visually-hidden, .skip-link'
      const out = { size: [], spacing: [], upper: [], weight: [], ink: [], h2: [], target: [] }
      const parents = new Set()
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const el = n.parentElement
        if (!n.textContent.trim() || el.closest(skip) || !visible(el)) continue
        parents.add(el)
      }
      for (const el of parents) {
        const cs = getComputedStyle(el)
        const fs = parseFloat(cs.fontSize)
        if (!sizes.some((s) => Math.abs(s - fs) < 0.2)) out.size.push(`${name(el)} ${fs}px`)
        const ls = cs.letterSpacing === 'normal' ? 0 : parseFloat(cs.letterSpacing)
        if (ls / fs > 0.01) out.spacing.push(`${name(el)} ${cs.letterSpacing}`)
        // capitals only in the condensed headings (h1–h3, the tagline and the 01–04 numerals use .cond)
        if (cs.textTransform === 'uppercase' && !el.closest('h1, h2, h3, .cond')) out.upper.push(name(el))
      }
      for (const el of document.querySelectorAll('main p, main li, footer p, footer li')) {
        if (!visible(el) || el.closest('.cond') || el.classList.contains('cond')) continue
        const cs = getComputedStyle(el)
        if (parseInt(cs.fontWeight, 10) < 400) out.weight.push(name(el))
        if (cs.color !== inkOf(el)) out.ink.push(`${name(el)} ${cs.color}`)
      }
      for (const el of document.querySelectorAll('h2')) {
        if (!visible(el)) continue
        const cs = getComputedStyle(el)
        const lh = cs.lineHeight === 'normal' ? parseFloat(cs.fontSize) * 1.2 : parseFloat(cs.lineHeight)
        if (el.getBoundingClientRect().height / lh >= 2.5) out.h2.push(name(el))
      }
      // Every link and button is at least 44 px tall; inline links inside running text are exempt.
      for (const el of document.querySelectorAll('a, button')) {
        if (!visible(el) || el.closest(skip) || el.classList.contains('skip-link')) continue
        if (el.matches('.how-tel')) continue // inline phone link in a sentence (WCAG 2.5.8 inline exception)
        const h = el.getBoundingClientRect().height
        if (h < 44) out.target.push(`${name(el)} ${Math.round(h)}px`)
      }
      return out
    })
    expect(report).toEqual({ size: [], spacing: [], upper: [], weight: [], ink: [], h2: [], target: [] })
  })
}

test('FE-SEO-07: images have alt, width and height; below-the-fold images are lazy', async ({ page }) => {
  await openLanding(page)
  await page.evaluate(() => window.scrollTo(0, 0))
  const bad = await page.evaluate(() => {
    const out = []
    for (const img of document.querySelectorAll('img')) {
      const id = img.getAttribute('src')?.split('/').pop()
      const alt = img.getAttribute('alt')
      const decorative = img.getAttribute('aria-hidden') === 'true' || ['presentation', 'none'].includes(img.getAttribute('role'))
      if (alt === null || (alt === '' && !decorative)) out.push(`${id}: alt`)
      if (!img.getAttribute('width') || !img.getAttribute('height')) out.push(`${id}: size`)
      const top = img.getBoundingClientRect().top + window.scrollY
      if (top > window.innerHeight && img.getAttribute('loading') !== 'lazy') out.push(`${id}: lazy`)
    }
    return out
  })
  expect(bad).toEqual([])
})

test('FE-HOME-14b: the hero shows the scissors photo at every width (16 Dec pick)', async ({ page }) => {
  await openLanding(page)
  // the photo is the hero's own layer since Task 11 (Ruling P)
  const bg = await page.locator('#top .hero-photo').evaluate((el) => getComputedStyle(el).backgroundImage)
  expect(bg).toMatch(/hero-1/)
  expect(bg).not.toMatch(/hero-2/)
})

for (const fonts of ['web font', 'fallback font']) {
  test(`FE-HOME-14d: at 768 Meet Teion's row stays inside the page margins (${fonts})`, async ({ page }, info) => {
    test.skip(info.project.name !== 'tablet-chromium', 'tablet width only')
    // before the web font arrives, the fallback face is wider; the row must still fit
    if (fonts === 'fallback font') await page.route('**/*.woff2', (route) => route.abort())
    await openLanding(page)
    await page.evaluate(() => document.fonts.ready)
    const box = await page.locator('#owner').evaluate((owner) => {
      const r = (s) => owner.querySelector(s).getBoundingClientRect()
      return { inner: r('.owner-inner'), pic: r('.owner-pic'), text: r('.owner-text'), sw: document.documentElement.scrollWidth }
    })
    expect(box.pic.left).toBeGreaterThanOrEqual(box.inner.left - 1)
    expect(box.text.right).toBeLessThanOrEqual(box.inner.right + 1)
    expect(box.pic.right).toBeLessThan(box.text.left) // still a row, portrait first (as today)
    expect(box.sw).toBeLessThanOrEqual(768)
  })
}

test('FE-A11Y-02b: a menu or nav link moves focus to its section, and Tab continues inside it', async ({ page }, info) => {
  await page.goto('/')
  await expect(page.locator('#services .service-card')).toHaveCount(7)
  if ((page.viewportSize()?.width ?? 0) < 1024) {
    await page.getByRole('button', { name: 'Menu' }).click()
    await page.getByRole('dialog', { name: 'Menu' }).getByRole('link', { name: 'Services' }).click()
  } else {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Services' }).click()
  }
  await expect(page).toHaveURL(/\/#services$/)
  await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('services')
  test.skip(info.project.name === 'phone-webkit', 'mobile WebKit emulation does not move focus on Tab')
  await page.keyboard.press('Tab')
  expect(await page.evaluate(() => !!document.activeElement?.closest('#services'))).toBe(true)
})

test('FE-SEO-01c: the raw HTML of /consultation, with or without a trailing slash, has its own head', async ({ request }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'server check, one project')
  for (const path of ['/consultation', '/consultation/']) {
    const html = await (await request.get(path)).text()
    expect(html, path).toContain('<title>Book a hair consultation')
    expect(html, path).toMatch(/<link rel="canonical" href="[^"]+\/consultation"/)
  }
})

// Teion's photos came from screenshots, and three carried a thin white strip at an edge that showed as a white line
// in its box (user, 2026-12-24). No photo on the landing page may have a near-white row or column along an edge.
test('FE-IMG-01: no landing-page photo has a white strip along an edge', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'the files are the same at every width')
  await mockApi(page, { services: teionServicesFixture() })
  await page.goto('/')
  await page.locator('#services article').first().waitFor()
  const urls = await page.evaluate(() => {
    const fromCss = [...document.querySelectorAll('.service-card-photo')].map((el) => getComputedStyle(el).backgroundImage.match(/url\("?([^")]+)"?\)/)?.[1])
    const fromImg = [...document.querySelectorAll('img')].map((i) => i.getAttribute('src'))
    return [...new Set([...fromCss, ...fromImg])].filter((u) => u && /\/teion-|\/assets\/[a-z-]+-[\w-]+\.webp$/.test(u) && !/logo/.test(u))
  })
  expect(urls.length).toBeGreaterThanOrEqual(18)
  const strips = await page.evaluate(async (urls) => {
    const out = []
    for (const url of urls) {
      const img = new Image()
      img.src = url
      await img.decode()
      const c = document.createElement('canvas')
      c.width = img.naturalWidth
      c.height = img.naturalHeight
      const g = c.getContext('2d')
      g.drawImage(img, 0, 0)
      const { data } = g.getImageData(0, 0, c.width, c.height)
      const light = (x, y) => { const i = (y * c.width + x) * 4; return data[i] > 225 && data[i + 1] > 225 && data[i + 2] > 225 }
      const row = (y) => { let n = 0; for (let x = 0; x < c.width; x++) n += light(x, y); return n / c.width > 0.9 }
      const col = (x) => { let n = 0; for (let y = 0; y < c.height; y++) n += light(x, y); return n / c.height > 0.9 }
      const edges = { top: row(0), bottom: row(c.height - 1), left: col(0), right: col(c.width - 1) }
      const bad = Object.keys(edges).filter((k) => edges[k])
      if (bad.length) out.push(`${url.split('/').pop()}: ${bad.join(', ')}`)
    }
    return out
  }, urls)
  expect(strips).toEqual([])
})
