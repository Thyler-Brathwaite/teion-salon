// F5 account screens in the browser: cancel and standby journeys, the unknown-outcome check, keyboard,
// axe, layout, type, targets and reduced motion.
import { test, expect } from '@playwright/test'
import { appointmentFixture, pastPage, wigFixture } from '../test/support/fixtures/appointments.js'
import { salonInstant } from '../test/support/fixtures/availability.js'
import { meAs } from '../test/support/fixtures/me.js'
import { removeAtFor, standbyFixture } from '../test/support/fixtures/standby.js'
import { appTypography, axeSerious, findOverflow } from './support/layoutChecks.js'
import { mockApi, signInAs } from './support/mockApi.js'

const SHANI = { id: 'user_new', firstName: 'Shani', lastName: 'Persad' }
const T0 = new Date('2026-11-02T12:00:00Z')
const T1100 = salonInstant('2026-11-12', '11:00')
const T1230 = salonInstant('2026-11-12', '12:30')
const EVERY_SCREEN_MS = 90_000
const isPhone = (info) => info.project.name.startsWith('phone')
const LONG = 'Silk press with trim, deep conditioning treatment and style'

// A small in-memory server: the client's appointments and standby entries, changed by the writes.
function salonState() {
  const state = {
    appts: { 'appt-1': appointmentFixture(), 'appt-2': wigFixture() },
    standby: [],
    cancels: [],
  }
  const upcoming = () => Object.values(state.appts).filter((a) => Date.parse(a.endAt) > T0.getTime())
  state.options = {
    me: meAs('returning', { eligibility: { upcomingCount: 2 } }),
    appointment: (id) => state.appts[id] ?? null,
    appointments: (q) => (q.get('scope') === 'past' ? pastPage(3) : { data: upcoming(), nextCursor: null }),
    standby: () => ({ data: state.standby }),
    extra: {
      'POST /api/v1/me/appointments/appt-1/cancel': (route) => {
        state.cancels.push(route.request().postDataJSON())
        state.appts['appt-1'] = appointmentFixture({ status: 'cancelled', canCancel: false, cancellation: { at: T0.toISOString(), by: 'client' } })
        return { status: 200, body: state.appts['appt-1'] }
      },
      'POST /api/v1/me/standby': (route) => {
        const body = route.request().postDataJSON()
        const entry = standbyFixture({ id: `sby-${state.standby.length + 1}`, serviceId: body.serviceId, serviceName: 'Hair Color', preferredDate: body.preferredDate, removeAt: removeAtFor(body.preferredDate) })
        state.standby = [...state.standby, entry]
        return { status: 201, body: entry }
      },
      'DELETE /api/v1/me/standby/sby-1': () => {
        state.standby = state.standby.filter((e) => e.id !== 'sby-1')
        return { status: 204, body: null }
      },
    },
  }
  return state
}

async function start(page, state = salonState(), more = {}) {
  await page.clock.install({ time: T0 })
  await signInAs(page, SHANI)
  await mockApi(page, { ...state.options, ...more })
  return state
}

async function open(page, path, h1) {
  await page.goto(path)
  await expect(page.getByRole('heading', { level: 1, name: h1 })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForLoadState('networkidle')
}

// Every account screen, with the worst-case service name in the list
function worstState() {
  const state = salonState()
  state.appts['appt-1'] = appointmentFixture({ service: { name: LONG } })
  state.standby = [standbyFixture()]
  return state
}
const SCREENS = [
  { name: 'upcoming', path: '/account/appointments', h1: 'My appointments' },
  { name: 'past', path: '/account/appointments?tab=past&from=2026-10-01&to=2026-11-01', h1: 'My appointments' },
  { name: 'detail (cancellable)', path: '/account/appointments/appt-1', h1: 'Appointment' },
  { name: 'detail (call)', path: '/account/appointments/appt-2', h1: 'Appointment' },
  { name: 'standby', path: '/account/standby', h1: 'Standby list' },
]

const openCancel = async (page) => {
  await page.getByRole('button', { name: 'Cancel appointment' }).click()
  const dialog = page.getByRole('dialog', { name: 'Cancel this appointment?' })
  await expect(dialog).toBeVisible()
  return dialog
}

test('E2E-05: cancel within the window; outside it, the call message', async ({ page }, info) => {
  test.skip(info.project.name === 'tablet-chromium' || info.project.name === 'phone-webkit', 'phone and desktop')
  const state = await start(page)
  await open(page, '/account/appointments', 'My appointments')
  await page.getByRole('link', { name: 'Thu 12 Nov · 11:00 AM' }).click()
  await expect(page.getByText('You can cancel online until Wed 4 Nov, 8:00 AM.')).toBeVisible()
  const dialog = await openCancel(page)
  await dialog.getByLabel('Reason (optional)').fill('Something came up at work')
  await dialog.getByRole('button', { name: 'Cancel appointment' }).click()
  await expect(page.getByText('Cancelled on Mon 2 Nov, 8:00 AM.')).toBeVisible()
  expect(state.cancels).toEqual([{ reason: 'Something came up at work' }])
  await page.getByRole('navigation', { name: 'Appointment' }).getByRole('link', { name: 'My appointments' }).click()
  await expect(page.getByRole('listitem').filter({ hasText: 'Thu 12 Nov' }).getByText('Cancelled')).toBeVisible()
  await page.getByRole('link', { name: 'Sat 21 Nov · 9:00 AM' }).click()
  await expect(page.getByText(/This appointment can no longer be cancelled online\. Please call/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Cancel appointment' })).toHaveCount(0)
})

test('E2E-06: join the standby list, see the removal day, leave', async ({ page }, info) => {
  test.skip(!isPhone(info), 'phone')
  await start(page)
  await open(page, '/account/standby', 'Standby list')
  const form = page.getByRole('form', { name: 'Join the list' })
  await form.getByLabel('Service').selectOption('svc-hair-color')
  await form.getByLabel("Day you'd like").fill('2026-11-16')
  await form.getByRole('button', { name: 'Join standby' }).click()
  await expect(page.getByText('Hair Color · Mon 16 Nov')).toBeVisible()
  await expect(page.getByText('On the list until the end of Fri 13 Nov')).toBeVisible()
  await page.getByRole('button', { name: 'Leave list' }).click()
  await page.getByRole('button', { name: 'Leave', exact: true }).click()
  await expect(page.getByText("You're not on the standby list.")).toBeVisible()
})

test('FE-BKG-12a (browser): the earlier booking went through; another time books nothing', async ({ page }, info) => {
  test.skip(info.project.name === 'tablet-chromium' || info.project.name === 'phone-webkit', 'phone and desktop')
  const state = salonState()
  const seen = []
  await start(page, state, {
    appointments: () => ({ data: seen.length ? [appointmentFixture()] : [], nextCursor: null }),
    extra: {
      'POST /api/v1/me/appointments': async (route) => {
        // The server saves the 11:00 booking, but neither answer reaches the client
        seen.push(route.request().postDataJSON())
        await route.abort('failed')
        return null
      },
    },
  })
  const check = (t) => `/book?service=svc-hair-styling&date=2026-11-12&time=${encodeURIComponent(t)}&step=check`
  const bookButton = () =>
    page.getByRole('region', { name: page.viewportSize().width >= 768 ? 'Your appointment' : 'Your choice' }).getByRole('button', { name: 'Book appointment' })
  await page.goto(check(T1100))
  await bookButton().click()
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible({ timeout: 15_000 })
  await page.goto(check(T1230))
  await bookButton().click()
  await expect(page.getByText('It looks like your Thu 12 Nov, 11:00 AM booking went through.')).toBeVisible()
  expect(seen).toHaveLength(2)
  // Readable in the black summary card too (axe colour contrast)
  expect(await axeSerious(page)).toEqual([])
  await page.getByRole('link', { name: 'See the booking' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Appointment' })).toBeVisible()
})

test('keyboard only: open a row, open the dialog, Esc returns focus, Enter cancels', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'desktop')
  await start(page)
  await open(page, '/account/appointments', 'My appointments')
  await page.getByRole('link', { name: 'Thu 12 Nov · 11:00 AM' }).focus()
  await page.keyboard.press('Enter')
  const cancel = page.getByRole('button', { name: 'Cancel appointment' })
  await expect(cancel).toBeVisible()
  await cancel.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Cancel this appointment?' })
  await expect(dialog.getByRole('button', { name: 'Keep appointment' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(cancel).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(dialog.getByRole('button', { name: 'Keep appointment' })).toBeFocused()
  // Keep comes before Cancel, so one Tab reaches it
  await page.keyboard.press('Tab')
  await expect(dialog.getByRole('button', { name: 'Cancel appointment' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByText('Cancelled on Mon 2 Nov, 8:00 AM.')).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'Status' })).toBeFocused()
})

test('FE-A11Y-05: axe finds no serious or critical issues on the account screens and dialogs', async ({ page }) => {
  test.setTimeout(EVERY_SCREEN_MS)
  await start(page, worstState(), {
    extra: {
      'POST /api/v1/me/appointments/appt-1/cancel': {
        status: 422,
        body: { error: { code: 'CANCELLATION_WINDOW_CLOSED', message: 'Closed.', details: { phone: '+18687523174' } } },
      },
    },
  })
  for (const s of SCREENS) {
    await open(page, s.path, s.h1)
    if (s.name === 'past') await page.getByText('Filter by date').click()
    expect({ screen: s.name, axe: await axeSerious(page) }).toEqual({ screen: s.name, axe: [] })
  }
  await open(page, '/account/appointments/appt-1', 'Appointment')
  const dialog = await openCancel(page)
  expect({ screen: 'cancel dialog', axe: await axeSerious(page) }).toEqual({ screen: 'cancel dialog', axe: [] })
  await dialog.getByRole('button', { name: 'Cancel appointment' }).click()
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeVisible()
  expect({ screen: 'window closed', axe: await axeSerious(page) }).toEqual({ screen: 'window closed', axe: [] })
})

test('FE-RSP-01: no horizontal overflow on the account screens and the dialog at 320, 390, 768, 1024 and 1440', async ({ page }, info) => {
  test.setTimeout(EVERY_SCREEN_MS)
  const widths = info.project.name === 'desktop-chromium' ? [320, 390, 768, 1024, 1440] : [page.viewportSize().width]
  await start(page, worstState())
  for (const width of widths) {
    if (info.project.name === 'desktop-chromium') await page.setViewportSize({ width, height: 900 })
    for (const s of SCREENS) {
      await open(page, s.path, s.h1)
      const r = await findOverflow(page)
      expect({ screen: s.name, width, ...r }).toEqual({ screen: s.name, width, fits: true, html: 'visible', body: 'visible', outside: [] })
    }
    await open(page, '/account/appointments/appt-1', 'Appointment')
    await openCancel(page)
    const r = await findOverflow(page)
    expect({ screen: 'dialog', width, ...r }).toEqual({ screen: 'dialog', width, fits: true, html: 'visible', body: 'visible', outside: [] })
  }
})

test('FE-RSP-03: inputs are at least 16 px on phones', async ({ page }, info) => {
  test.skip(!isPhone(info), 'phone projects only')
  await start(page)
  await open(page, '/account/standby', 'Standby list')
  const sizes = await page.locator('main select, main input').evaluateAll((els) => els.map((el) => parseFloat(getComputedStyle(el).fontSize)))
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(16)
  await open(page, '/account/appointments/appt-1', 'Appointment')
  const dialog = await openCancel(page)
  const px = await dialog.getByLabel('Reason (optional)').evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
  expect(px).toBeGreaterThanOrEqual(16)
})

for (const width of [390, 1440]) {
  test(`FE-RSP-02/09: app-screen type and 44 px targets on the account screens at ${width}`, async ({ page }, info) => {
    test.setTimeout(EVERY_SCREEN_MS)
    test.skip(info.project.name !== 'desktop-chromium', 'one project, widths set per test')
    await page.setViewportSize({ width, height: 900 })
    await start(page, worstState())
    const check = async (name) => {
      const t = await appTypography(page)
      expect({ screen: name, condensed: t.condensed, small: t.small, spacedCaps: t.spacedCaps, targets: t.targets }).toEqual({
        screen: name,
        condensed: 1,
        small: [],
        spacedCaps: [],
        targets: [],
      })
      expect(t.sizes.length, `${name} sizes ${t.sizes.join(', ')}`).toBeLessThanOrEqual(6)
    }
    for (const s of SCREENS) {
      await open(page, s.path, s.h1)
      if (s.name === 'past') await page.getByText('Filter by date').click()
      await check(s.name)
    }
    await open(page, '/account/appointments/appt-1', 'Appointment')
    await openCancel(page)
    await check('dialog')
  })
}

test('with reduced motion the dialog does not animate', async ({ page }) => {
  await start(page)
  await open(page, '/account/appointments/appt-1', 'Appointment')
  await openCancel(page)
  const running = await page.evaluate(() =>
    document.getAnimations().filter((a) => a.playState === 'running' && (a.effect?.getComputedTiming().duration ?? 0) > 1).length)
  expect(running).toBe(0)
})

test('focus stays on the button while a cancel or a join is pending (final review)', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'desktop')
  const slow = (body, status = 200) => async (route) => {
    await new Promise((r) => setTimeout(r, 1500))
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
    return null
  }
  await start(page, salonState(), {
    extra: {
      'POST /api/v1/me/appointments/appt-1/cancel': slow(appointmentFixture({ status: 'cancelled', canCancel: false })),
      'POST /api/v1/me/standby': slow(standbyFixture({ preferredDate: '2026-11-28', removeAt: removeAtFor('2026-11-28') }), 201),
    },
  })
  await open(page, '/account/appointments/appt-1', 'Appointment')
  const dialog = await openCancel(page)
  await dialog.getByRole('button', { name: 'Cancel appointment' }).focus()
  await page.keyboard.press('Enter')
  await expect(dialog.getByRole('button', { name: 'Cancelling…' })).toBeFocused()
  await open(page, '/account/standby', 'Standby list')
  const form = page.getByRole('form', { name: 'Join the list' })
  await form.getByLabel('Service').selectOption('svc-hair-color')
  await form.getByLabel("Day you'd like").fill('2026-11-28')
  await form.getByRole('button', { name: 'Join standby' }).focus()
  await page.keyboard.press('Enter')
  await expect(form.getByRole('button', { name: 'Joining…' })).toBeFocused()
})
