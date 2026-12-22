// F3 screens in the browser: the apply journey, axe, overflow, input size, app-screen type and targets.
import { test, expect } from '@playwright/test'
import { meAs } from '../test/support/fixtures/me.js'
import { appTypography, axeSerious, findOverflow } from './support/layoutChecks.js'
import { mockApi, signInAs } from './support/mockApi.js'

const SHANI = { id: 'user_new', firstName: 'Shani', lastName: 'Persad' }

// Each F3 screen: the path, the /me state, and the h1 it must show.
const SCREENS = [
  { path: '/apply', state: 'none', h1: 'Tell us about you' },
  { path: '/book', state: 'pending', h1: 'Thanks, Shani' },
  { path: '/book', state: 'windowClosed', h1: 'Book an appointment' },
  { path: '/account/profile', state: 'returning', h1: 'My details' },
  { path: '/privacy', state: null, h1: 'Privacy' },
]
const label = (s) => `${s.path} (${s.state ?? 'signed out'})`

async function open(page, s) {
  if (s.state) await signInAs(page, SHANI)
  await mockApi(page, { me: s.state ? meAs(s.state) : undefined })
  await page.goto(s.path)
  await expect(page.getByRole('heading', { level: 1, name: s.h1 })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
}

// E2E-01 (F6): a visitor taps Book on the home page, is sent to sign in, takes Clerk's link to sign up, comes
// back to /book, is sent on to /apply, sends the form and sees the pending screen (the fake session stands in
// for Clerk's forms; the real one renders in their place)
test('E2E-01: visitor → Book → sign-up → application → pending', async ({ page }, info) => {
  test.skip(info.project.name === 'tablet-chromium' || info.project.name === 'phone-webkit', 'phone and desktop')
  let applied = false
  await mockApi(page, {
    me: () => meAs(applied ? 'pending' : 'none', applied ? undefined : { client: null }),
    extra: {
      'POST /api/v1/me/client-application': () => {
        applied = true
        return { status: 201, body: { client: meAs('pending').client } }
      },
    },
  })
  await page.goto('/')
  await page.locator('#top').getByRole('link', { name: 'Book an appointment' }).click()
  await expect(page).toHaveURL(/\/sign-in\?redirect_url=%2Fbook$/)
  // Clerk's own "Sign up" link keeps the way back, as a full address
  await page.goto(`/sign-up?redirect_url=${encodeURIComponent(new URL('/book', page.url()).href)}`)
  await page.getByRole('button', { name: 'Continue as test user' }).click()
  await expect(page).toHaveURL(/\/apply$/)
  await page.getByLabel('First name', { exact: true }).fill('Shani')
  await page.getByLabel('Last name', { exact: true }).fill('Persad')
  await page.getByLabel('Phone number', { exact: true }).fill('868-752-0000')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Send my details' }).click()
  await expect(page.getByRole('heading', { level: 1, name: /^Thanks/ })).toBeVisible()
})

test('F3 journey: /book sends a new client to /apply; sending the form shows the pending screen', async ({ page }) => {
  let applied = false
  await signInAs(page, SHANI)
  await mockApi(page, {
    me: () => meAs(applied ? 'pending' : 'none'),
    extra: {
      'POST /api/v1/me/client-application': () => {
        applied = true
        return { status: 201, body: { client: meAs('pending').client } }
      },
    },
  })
  await page.goto('/book')
  await expect(page).toHaveURL(/\/apply$/)
  await expect(page.getByLabel('First name', { exact: true })).toHaveValue('Shani')
  await page.getByLabel('Phone number', { exact: true }).fill('868-752-0000')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Send my details' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Thanks, Shani' })).toBeVisible()
  await expect(page.getByText(/Sent Friday 30 October\./)).toBeVisible()
})

for (const s of SCREENS) {
  test(`FE-A11Y-05: axe finds no serious or critical issues on ${label(s)}`, async ({ page }, info) => {
    test.skip(info.project.name === 'tablet-chromium', 'phone and desktop sizes')
    await open(page, s)
    expect(await axeSerious(page)).toEqual([])
  })
}

test('FE-RSP-01 (F3): no horizontal overflow on the F3 screens at 320, 390, 768, 1024 and 1440', async ({ page }, info) => {
  const widths = info.project.name === 'desktop-chromium' ? [320, 390, 768, 1024, 1440] : [page.viewportSize().width]
  for (const s of SCREENS) {
    for (const width of widths) {
      if (info.project.name === 'desktop-chromium') await page.setViewportSize({ width, height: 900 })
      await page.unrouteAll({ behavior: 'ignoreErrors' })
      await open(page, s)
      const r = await findOverflow(page)
      expect({ screen: label(s), width, ...r }).toEqual({ screen: label(s), width, fits: true, html: 'visible', body: 'visible', outside: [] })
    }
  }
})

test('FE-RSP-03: every input on /apply and My details is at least 16 px on phones', async ({ page }, info) => {
  test.skip(!info.project.name.startsWith('phone'), 'phone projects only')
  for (const s of SCREENS.filter((x) => x.path === '/apply' || x.path === '/account/profile')) {
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await open(page, s)
    const sizes = await page.locator('main input:not([type="checkbox"]), main textarea').evaluateAll((els) =>
      els.map((el) => parseFloat(getComputedStyle(el).fontSize)))
    expect(sizes.length).toBeGreaterThan(0)
    expect(sizes.filter((px) => px < 16)).toEqual([])
  }
})

for (const width of [390, 1440]) {
  test(`FE-RSP-09: app-screen type and 44 px targets on the F3 screens at ${width}`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'one project, widths set per test')
    await page.setViewportSize({ width, height: 900 })
    for (const s of SCREENS) {
      await page.unrouteAll({ behavior: 'ignoreErrors' })
      await open(page, s)
      const t = await appTypography(page)
      expect({ screen: label(s), condensed: t.condensed, small: t.small, spacedCaps: t.spacedCaps, targets: t.targets }).toEqual({
        screen: label(s),
        condensed: 1,
        small: [],
        spacedCaps: [],
        targets: [],
      })
      expect(t.sizes.length, `${label(s)} sizes ${t.sizes.join(', ')}`).toBeLessThanOrEqual(6)
    }
  })
}

test('the gold band starts under the header and the bone area reaches the footer, both full width, with black-edged outline buttons', async ({ page }, info) => {
  test.skip(info.project.name === 'tablet-chromium', 'phone and desktop sizes')
  for (const s of SCREENS) {
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await open(page, s)
    const r = await page.evaluate(() => {
      const header = document.querySelector('header').getBoundingClientRect()
      const screen = document.querySelector('.app-screen').getBoundingClientRect()
      const band = document.querySelector('.app-band').getBoundingClientRect()
      const area = document.querySelector('.app-area').getBoundingClientRect()
      const ink = getComputedStyle(document.querySelector('.app-area')).getPropertyValue('--ink').trim()
      const probe = document.createElement('span')
      probe.style.color = ink
      document.body.appendChild(probe)
      const inkRgb = getComputedStyle(probe).color
      probe.remove()
      const outlines = [...document.querySelectorAll('.app-button-outline')].map((b) => getComputedStyle(b).borderTopColor)
      return {
        gapAbove: Math.round(band.top - header.bottom),
        gapBelow: Math.round(screen.bottom - area.bottom),
        // both fields run edge to edge
        narrow: [band, area].filter((b) => Math.round(b.width) !== Math.round(document.documentElement.clientWidth)).length,
        outlines: outlines.filter((c) => c !== inkRgb),
      }
    })
    expect({ screen: label(s), ...r }).toEqual({ screen: label(s), gapAbove: 0, gapBelow: 0, narrow: 0, outlines: [] })
  }
})
