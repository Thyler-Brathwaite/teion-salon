// F4 booking in the browser: journeys, keyboard, axe, layout, type, targets, reduced motion, time zones.
import { test, expect } from '@playwright/test'
import { appointmentFixture } from '../test/support/fixtures/appointments.js'
import { salonInstant } from '../test/support/fixtures/availability.js'
import { meAs } from '../test/support/fixtures/me.js'
import { servicesFixture } from '../test/support/fixtures/services.js'
import { appTypography, axeSerious, findOverflow } from './support/layoutChecks.js'
import { mockApi, signInAs } from './support/mockApi.js'

const SHANI = { id: 'user_new', firstName: 'Shani', lastName: 'Persad' }
const T0 = new Date('2026-11-02T12:00:00Z')
const T1100 = salonInstant('2026-11-12', '11:00')
const T1230 = salonInstant('2026-11-12', '12:30')
const SVC = 'svc-hair-styling'
const enc = encodeURIComponent

// Every booking screen reachable by URL, with the h1 a phone (or a wide screen) shows.
const PHONE_SCREENS = [
  { name: 'service', path: '/book', h1: 'Choose a service' },
  { name: 'day', path: `/book?service=${SVC}`, h1: 'Choose a day' },
  { name: 'time', path: `/book?service=${SVC}&date=2026-11-12&time=${enc(T1100)}`, h1: 'Choose a time' },
  { name: 'check', path: `/book?service=${SVC}&date=2026-11-12&time=${enc(T1100)}&step=check`, h1: 'Check and book' },
  {
    name: 'check (consultation)',
    path: `/book?service=svc-consultation&date=2026-11-12&time=${enc(T1100)}&step=check`,
    h1: 'Check and book',
  },
  { name: 'booked', path: '/book/booked/appt-1', h1: "You're booked" },
]
const WIDE_SCREENS = [
  { name: 'service', path: '/book', h1: 'Choose a service' },
  { name: 'day and time', path: `/book?service=${SVC}&date=2026-11-12&time=${enc(T1100)}`, h1: 'Choose a day and time' },
  { name: 'booked', path: '/book/booked/appt-1', h1: "You're booked" },
]
const isPhone = (info) => info.project.name.startsWith('phone')
// Tests that walk every screen (axe, overflow, type) need more than the default 30 s on WebKit
const EVERY_SCREEN_MS = 90_000
const isWide = (page) => page.viewportSize().width >= 768

// The worst-case service (11 §2.3) joins the list, so overflow checks see the longest name.
const WORST = {
  ...servicesFixture().data[0],
  id: 'svc-worst',
  name: 'Silk press with trim, deep conditioning treatment and style',
  description: 'A long description. '.repeat(25).trim(),
}
const SERVICES = { data: [...servicesFixture().data, WORST] }

async function start(page, options = {}) {
  await page.clock.install({ time: T0 })
  await signInAs(page, SHANI)
  await mockApi(page, { me: meAs('returning'), services: SERVICES, ...options })
}

async function open(page, s) {
  await page.goto(s.path)
  await expect(page.getByRole('heading', { level: 1, name: s.h1 })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  // Let the step's data land (marks, times) before measuring
  await page.waitForLoadState('networkidle')
}

// POST /me/appointments answers each reply in turn ('ok' = 201, 'abort' = a dropped connection).
function posts(replies) {
  const seen = []
  return {
    seen,
    handler: async (route) => {
      seen.push({ body: route.request().postDataJSON(), key: route.request().headers()['idempotency-key'] })
      const r = replies.length > 1 ? replies.shift() : replies[0]
      if (r === 'abort') {
        await route.abort('failed')
        return null
      }
      if (r === 'ok') return { status: 201, body: appointmentFixture() }
      return r
    },
  }
}

// A posts() handler as mockApi's `extra` route (null after an abort: the route is already handled).
const bookRoute = (p) => ({ 'POST /api/v1/me/appointments': p.handler })

// A day's name is 'Thursday, 12 November 2026' in some engines and 'Thursday 12 November 2026' in others
// (Linux WebKit's ICU drops the comma), so match the date itself
const DAY_12 = /(^|\W)12 November 2026\b/

// React Aria hides the real radio under its label, so pick a time by its chip, as a person does
const pickTime = (page, time) => page.locator('label.time-chip', { hasText: new RegExp(`^${time}$`) }).click()

async function chooseDayAndTime(page, time = '11:00 AM') {
  await page.getByRole('button', { name: DAY_12 }).click()
  await pickTime(page, time)
}

async function bookFromHere(page) {
  if (isWide(page)) {
    await page.getByRole('region', { name: 'Your appointment' }).getByRole('button', { name: 'Book appointment' }).click()
  } else {
    await page.getByRole('region', { name: 'Your choice' }).getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Check and book' })).toBeVisible()
    await page.getByRole('region', { name: 'Your choice' }).getByRole('button', { name: 'Book appointment' }).click()
  }
}

test('E2E-02: a returning client books a service, sees Booked, then finds it in My appointments', async ({ page }) => {
  const p = posts(['ok'])
  // The list holds the appointment only once it has been booked (F4-P, second half in F5)
  await start(page, { extra: bookRoute(p), appointments: () => ({ data: p.seen.length ? [appointmentFixture()] : [], nextCursor: null }) })
  await page.goto('/book')
  await page.getByRole('link', { name: /^Hair Styling, 1 hour, TTD 250/ }).click()
  await chooseDayAndTime(page)
  await bookFromHere(page)
  await expect(page.getByRole('heading', { level: 1, name: "You're booked" })).toBeVisible()
  await expect(page.getByText('See you on Thursday 12 November, Shani.')).toBeVisible()
  expect(p.seen).toHaveLength(1)
  expect(p.seen[0].body).toEqual({ serviceId: SVC, startAt: T1100 })
  await page.getByRole('link', { name: 'View my appointments' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'My appointments' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Thu 12 Nov · 11:00 AM' })).toBeVisible()
})

test('E2E-03: the server answers 409; the client picks another time and books it', async ({ page }, info) => {
  test.skip(info.project.name === 'tablet-chromium' || info.project.name === 'phone-webkit', 'phone and desktop')
  const p = posts([{ status: 409, body: { error: { code: 'SLOT_UNAVAILABLE', message: 'That time was just booked.' } } }, 'ok'])
  await start(page, { extra: bookRoute(p) })
  await page.goto(`/book?service=${SVC}`)
  await chooseDayAndTime(page)
  await bookFromHere(page)
  await expect(page.getByText(/That time was just booked by someone else/)).toBeVisible()
  await pickTime(page, '12:30 PM')
  await bookFromHere(page)
  await expect(page.getByRole('heading', { level: 1, name: "You're booked" })).toBeVisible()
  expect(p.seen.map((x) => x.body.startAt)).toEqual([T1100, T1230])
})

test('E2E-04: the network drops at Book; the retry uses the same key; one appointment', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-chromium', 'phone')
  const p = posts(['abort', 'ok'])
  await start(page, { extra: bookRoute(p) })
  await page.goto(`/book?service=${SVC}&date=2026-11-12&time=${enc(T1100)}&step=check`)
  await page.getByRole('region', { name: 'Your choice' }).getByRole('button', { name: 'Book appointment' }).click()
  await page.clock.runFor(1600)
  await expect(page.getByRole('heading', { level: 1, name: "You're booked" })).toBeVisible()
  expect(p.seen).toHaveLength(2)
  expect(p.seen[0].key).toBe(p.seen[1].key)
})

test('FE-CONF-06: two people book the same time; one is booked, the other recovers', async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'one project')
  let first = true
  const answer = () => {
    const reply = first
      ? { status: 201, body: appointmentFixture() }
      : { status: 409, body: { error: { code: 'SLOT_UNAVAILABLE', message: 'That time was just booked.' } } }
    first = false
    return reply
  }
  const pages = []
  for (let i = 0; i < 2; i += 1) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
    const page = await context.newPage()
    await start(page, { extra: { 'POST /api/v1/me/appointments': answer } })
    await page.goto(`/book?service=${SVC}&date=2026-11-12&time=${enc(T1100)}`)
    await expect(page.getByRole('region', { name: 'Your appointment' }).getByRole('button', { name: 'Book appointment' })).toBeVisible()
    pages.push(page)
  }
  await Promise.all(pages.map((p) => p.getByRole('region', { name: 'Your appointment' }).getByRole('button', { name: 'Book appointment' }).click()))
  await expect.poll(async () => (await Promise.all(pages.map((p) => p.getByRole('heading', { level: 1, name: "You're booked" }).count()))).reduce((a, b) => a + b)).toBe(1)
  const loser = (await pages[0].getByRole('heading', { level: 1, name: "You're booked" }).count()) ? pages[1] : pages[0]
  await expect(loser.getByText(/That time was just booked by someone else/)).toBeVisible()
  await loser.unrouteAll({ behavior: 'ignoreErrors' })
  await mockApi(loser, { me: meAs('returning'), extra: { 'POST /api/v1/me/appointments': { status: 201, body: appointmentFixture({ startAt: T1230 }) } } })
  await pickTime(loser, '12:30 PM')
  await loser.getByRole('region', { name: 'Your appointment' }).getByRole('button', { name: 'Book appointment' }).click()
  await expect(loser.getByRole('heading', { level: 1, name: "You're booked" })).toBeVisible()
  await Promise.all(pages.map((p) => p.context().close()))
})

test('E2E-07 / FE-A11Y-06: the whole booking with the keyboard only, axe clean on every step', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'desktop keyboard')
  const p = posts(['ok'])
  await start(page, { extra: bookRoute(p) })
  await page.goto('/book')
  await expect(page.getByRole('heading', { level: 1, name: 'Choose a service' })).toBeVisible()
  expect(await axeSerious(page)).toEqual([])
  // Service: Tab to the first row, Enter
  const firstRow = page.getByRole('link', { name: /^Hair Styling, 1 hour/ })
  for (let i = 0; i < 40 && !(await firstRow.evaluate((el) => el === document.activeElement)); i += 1) await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: 'Choose a day and time' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  expect(await axeSerious(page)).toEqual([])
  // Day: Tab into the grid, arrow to 12 November, Enter
  for (let i = 0; i < 40 && !(await page.evaluate(() => document.activeElement?.closest('[role="grid"]'))); i += 1) {
    await page.keyboard.press('Tab')
  }
  for (let i = 0; i < 31; i += 1) {
    const label = await page.evaluate(() => document.activeElement.getAttribute('aria-label'))
    if (DAY_12.test(label)) break
    await page.keyboard.press('ArrowRight')
  }
  await page.keyboard.press('Enter')
  await expect(page.getByRole('radiogroup')).toBeVisible()
  // Time: Tab into the group, then Space picks the focused time
  for (let i = 0; i < 20 && (await page.evaluate(() => document.activeElement?.getAttribute('type'))) !== 'radio'; i += 1) {
    await page.keyboard.press('Tab')
  }
  await page.keyboard.press('Space')
  await expect(page.getByRole('region', { name: 'Your appointment' }).getByRole('button', { name: 'Book appointment' })).toBeVisible()
  expect(await axeSerious(page)).toEqual([])
  // Book: Tab to the button, Enter
  const book = page.getByRole('region', { name: 'Your appointment' }).getByRole('button', { name: 'Book appointment' })
  for (let i = 0; i < 40 && !(await book.evaluate((el) => el === document.activeElement)); i += 1) await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: "You're booked" })).toBeVisible()
  expect(await axeSerious(page)).toEqual([])
  expect(p.seen).toHaveLength(1)
})

test('FE-A11Y-05: axe finds no serious or critical issues on every booking screen', async ({ page }, info) => {
  test.setTimeout(EVERY_SCREEN_MS)
  test.skip(info.project.name === 'tablet-chromium', 'phone and desktop sizes')
  await start(page)
  for (const s of isWide(page) ? WIDE_SCREENS : PHONE_SCREENS) {
    await open(page, s)
    expect({ screen: s.name, violations: await axeSerious(page) }).toEqual({ screen: s.name, violations: [] })
  }
})

test('FE-A11Y-05: axe on the conflict notice', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-chromium' && info.project.name !== 'desktop-chromium', 'phone and desktop')
  const p = posts([{ status: 409, body: { error: { code: 'SLOT_UNAVAILABLE', message: 'x' } } }])
  await start(page, { extra: bookRoute(p) })
  await page.goto(`/book?service=${SVC}`)
  await chooseDayAndTime(page)
  await bookFromHere(page)
  await expect(page.getByText(/That time was just booked by someone else/)).toBeVisible()
  expect(await axeSerious(page)).toEqual([])
})

test('FE-A11Y-05: the short-notice warning is readable on the phone Check step and in the black summary card', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-chromium' && info.project.name !== 'desktop-chromium', 'phone and desktop')
  await start(page)
  // 2:00 PM today: less than 2 days away, so the warning shows (owner report, 2026-11-06: bone text on white)
  const soon = enc(salonInstant('2026-11-02', '14:00'))
  const path = isWide(page)
    ? `/book?service=${SVC}&date=2026-11-02&time=${soon}`
    : `/book?service=${SVC}&date=2026-11-02&time=${soon}&step=check`
  await page.goto(path)
  const warning = page.getByText("Because this appointment is less than 2 days away, you won't be able to cancel it online.")
  await expect(warning).toBeVisible()
  const results = await axeSerious(page)
  expect(results.filter((v) => v.startsWith('color-contrast'))).toEqual([])
})

test('FE-A11Y-05: an error inside the black summary card is readable', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'the card is a wide-screen layout')
  await start(page, {
    extra: { 'POST /api/v1/me/appointments': { status: 500, body: { error: { code: 'INTERNAL' } }, headers: { 'X-Request-Id': 'req-1' } } },
  })
  await page.goto(`/book?service=${SVC}&date=2026-11-12&time=${enc(T1100)}`)
  const card = page.getByRole('region', { name: 'Your appointment' })
  await card.getByRole('button', { name: 'Book appointment' }).click()
  await expect(card.getByText('Something went wrong on our side. Please try again in a minute.')).toBeVisible()
  const results = await axeSerious(page)
  expect(results.filter((v) => v.startsWith('color-contrast'))).toEqual([])
})

test('FE-A11Y-07: with reduced motion nothing animates on the booking screens', async ({ page }) => {
  await start(page)
  await page.goto(`/book?service=${SVC}`)
  await chooseDayAndTime(page)
  await page.goto('/book/booked/appt-1')
  await expect(page.getByRole('heading', { level: 1, name: "You're booked" })).toBeVisible()
  const running = await page.evaluate(() => document.getAnimations().map((a) => a.animationName ?? a.constructor.name))
  expect(running).toEqual([])
})

test('FE-RSP-01: no horizontal overflow on any booking screen at 320, 390, 768, 1024 and 1440', async ({ page }, info) => {
  test.setTimeout(EVERY_SCREEN_MS)
  const widths = info.project.name === 'desktop-chromium' ? [320, 390, 768, 1024, 1440] : [page.viewportSize().width]
  await start(page)
  for (const width of widths) {
    if (info.project.name === 'desktop-chromium') await page.setViewportSize({ width, height: 900 })
    for (const s of width >= 768 ? WIDE_SCREENS : PHONE_SCREENS) {
      await open(page, s)
      const r = await findOverflow(page)
      expect({ screen: s.name, width, ...r }).toEqual({ screen: s.name, width, fits: true, html: 'visible', body: 'visible', outside: [] })
    }
  }
})

test('FE-RSP-02: chips and buttons are 44 px; calendar days are at least 40 px wide at 320', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'widths set per test')
  await start(page)
  await page.setViewportSize({ width: 320, height: 800 })
  await open(page, { path: `/book?service=${SVC}`, h1: 'Choose a day' })
  const days = await page.locator('.cal-day:not([data-outside-month])').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width))
  expect(Math.min(...days)).toBeGreaterThanOrEqual(40)
  await open(page, { path: `/book?service=${SVC}&date=2026-11-12&time=${enc(T1100)}`, h1: 'Choose a time' })
  const small = await page.locator('main .time-chip, main button, .action-bar button').evaluateAll((els) =>
    els.filter((el) => !el.classList.contains('link-button')).map((el) => el.getBoundingClientRect()).filter((r) => r.width && (r.height < 44 || r.width < 44)).length)
  expect(small).toBe(0)
})

test('FE-RSP-03: the consultation note is at least 16 px on phones', async ({ page }, info) => {
  test.skip(!isPhone(info), 'phone projects only')
  await start(page)
  await open(page, PHONE_SCREENS[4])
  const px = await page.getByRole('textbox').evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
  expect(px).toBeGreaterThanOrEqual(16)
})

test('FE-RSP-04: a focused note stays above the action bar, which pads for the home indicator', async ({ page }, info) => {
  test.skip(!isPhone(info), 'phone projects only')
  await start(page)
  await open(page, PHONE_SCREENS[4])
  const note = page.getByRole('textbox')
  await note.focus()
  await page.waitForTimeout(300)
  const r = await page.evaluate(() => {
    const field = document.querySelector('textarea').getBoundingClientRect()
    const bar = document.querySelector('.action-bar').getBoundingClientRect()
    const rules = [...document.styleSheets].flatMap((s) => [...s.cssRules].map((rule) => rule.cssText))
    return { gap: Math.round(bar.top - field.bottom), safeArea: rules.some((t) => t.includes('.action-bar') && t.includes('safe-area-inset-bottom')) }
  })
  expect(r.gap).toBeGreaterThanOrEqual(0)
  expect(r.safeArea).toBe(true)
})

// F7.0 (01 §3.31): with the longest bar text the button must stay whole and on screen (the owner's phone shot)
test('FE-RSP-12: the action bar\'s button stays whole and on screen with the longest text', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'widths set per test')
  test.setTimeout(EVERY_SCREEN_MS)
  await start(page)
  const t = enc(salonInstant('2026-11-21', '11:30'))
  const screens = [
    { path: `/book?service=svc-hair-makeover&date=2026-11-21&time=${t}&step=check`, h1: 'Check and book', summary: 'Sat 21 Nov · 11:30 AM' },
    { path: `/book?service=svc-hair-makeover&date=2026-11-21&time=${t}`, h1: 'Choose a time', summary: '11:30 AM – 2:30 PM' },
  ]
  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({ width, height: 800 })
    for (const s of screens) {
      await open(page, s)
      await expect(page.locator('.action-bar-summary')).toContainText(s.summary)
      await expect(page.locator('.action-bar-summary')).toContainText('Hair Makeovers · TTD 800')
      const m = await page.evaluate(() => {
        const button = document.querySelector('.action-bar-button')
        const b = button.getBoundingClientRect()
        const sum = document.querySelector('.action-bar-summary').getBoundingClientRect()
        return { vw: window.innerWidth, left: b.left, right: b.right, width: b.width, height: b.height, sumRight: sum.right, oneLine: button.scrollWidth <= button.clientWidth }
      })
      const where = `${width} px, ${s.h1}`
      expect(m.right, where).toBeLessThanOrEqual(m.vw - 8)
      expect(m.left, where).toBeGreaterThanOrEqual(0)
      expect(m.sumRight, where).toBeLessThanOrEqual(m.left)
      expect(m.height, where).toBeGreaterThanOrEqual(44)
      expect(m.width, where).toBeGreaterThanOrEqual(44)
      expect(m.oneLine, where).toBe(true)
      // FE-BAR-01: the summary breaks only between its parts ("11:30" / "AM" never splits)
      const lines = await page.locator('.action-bar-when').evaluate((el) => {
        const node = el.firstChild
        const tops = []
        let at = 0
        for (const piece of node.textContent.split(/( · | – )/)) {
          if (!/^( · | – )$/.test(piece)) {
            const r = document.createRange()
            r.setStart(node, at)
            r.setEnd(node, at + piece.length)
            tops.push(new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size)
          }
          at += piece.length
        }
        return tops
      })
      expect(lines.length, where).toBeGreaterThan(1)
      expect(lines.every((n) => n === 1), where).toBe(true)
      const o = await findOverflow(page)
      expect(o.fits, where).toBe(true)
      expect(o.outside, where).toEqual([])
    }
  }
})


test('FE-RSP-05: one step per screen on phones; day above times on tablets; side by side on desktops', async ({ page }, info) => {
  await start(page)
  await page.goto(`/book?service=${SVC}&date=2026-11-12&time=${enc(T1100)}`)
  if (isPhone(info)) {
    await expect(page.getByRole('heading', { level: 1, name: 'Choose a time' })).toBeVisible()
    await expect(page.locator('.cal')).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Your appointment' })).toHaveCount(0)
    return
  }
  await expect(page.getByRole('heading', { level: 1, name: 'Choose a day and time' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  const r = await page.evaluate(() => {
    const box = (sel) => document.querySelector(sel).getBoundingClientRect()
    return { cal: box('.cal'), times: box('.time-step'), card: box('.summary-card') }
  })
  if (page.viewportSize().width >= 1024) {
    expect(r.times.left).toBeGreaterThanOrEqual(r.cal.right - 1)
    expect(r.card.left).toBeGreaterThanOrEqual(r.times.right - 1)
  } else {
    expect(r.times.top).toBeGreaterThanOrEqual(r.cal.bottom - 1)
    expect(r.card.top).toBeGreaterThanOrEqual(r.times.bottom - 1)
  }
})

for (const width of [390, 1440]) {
  test(`FE-RSP-09: app-screen type and 44 px targets on every booking screen at ${width}`, async ({ page }, info) => {
  test.setTimeout(EVERY_SCREEN_MS)
    test.skip(info.project.name !== 'desktop-chromium', 'one project, widths set per test')
    await page.setViewportSize({ width, height: 900 })
    await start(page)
    for (const s of width >= 768 ? WIDE_SCREENS : PHONE_SCREENS) {
      await open(page, s)
      const t = await appTypography(page)
      expect({ screen: s.name, condensed: t.condensed, small: t.small, spacedCaps: t.spacedCaps, targets: t.targets }).toEqual({
        screen: s.name,
        condensed: 1,
        small: [],
        spacedCaps: [],
        targets: [],
      })
      expect(t.sizes.length, `${s.name} sizes ${t.sizes.join(', ')}`).toBeLessThanOrEqual(6)
    }
  })
}

for (const timezoneId of ['America/Port_of_Spain', 'Asia/Tokyo']) {
  test.describe(`FE-TZ-03 in ${timezoneId}`, () => {
    test.use({ timezoneId })
    test('the check details and Booked read the same Trinidad times', async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop-chromium' && info.project.name !== 'phone-chromium', 'two projects')
      await start(page)
      await open(page, isWide(page) ? WIDE_SCREENS[1] : PHONE_SCREENS[3])
      await expect(page.getByText('11:00 AM – 12:00 PM, Trinidad time').first()).toBeVisible()
      await expect(page.getByText('Thursday 12 November').first()).toBeVisible()
      await open(page, { path: '/book/booked/appt-1', h1: "You're booked" })
      await expect(page.getByText('Thu 12 November, 11:00 AM')).toBeVisible()
      await expect(page.getByText(/You can cancel online until Wed 4 Nov, 8:00 AM\./)).toBeVisible()
    })
  })
}
