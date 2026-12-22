// F8 (FE-ADM-DEV-01..05): every admin screen on every project (phone Chromium, phone WebKit, tablet,
// desktop): no serious axe findings, nothing past the edge, nothing hidden under the phone's bottom bar,
// inputs at 16 px or more (no iOS zoom), and 44 px targets. Plus the book sheet's Book button on screen.
import { test, expect } from '@playwright/test'
import { meFixture } from '../test/support/fixtures/me.js'
import { ADMIN_NOW, APPTS } from '../test/support/fixtures/admin.js'
import { axeSerious, findOverflow } from './support/layoutChecks.js'
import { mockApi, signInAs } from './support/mockApi.js'

const OWNER = { id: 'user_owner', firstName: 'Teion', lastName: 'Sealey' }

const SCREENS = [
  '/admin',
  '/admin/appointments',
  '/admin/appointments/appt-ria',
  '/admin/clients?tab=all',
  '/admin/clients/client-ria',
  '/admin/standby',
  '/admin/schedule',
  '/admin/schedule?tab=closures',
  '/admin/schedule?tab=windows',
  '/admin/schedule?tab=settings',
  '/admin/services',
  '/admin/activity',
  '/admin/problems',
]

async function openAs(page, path) {
  await page.clock.install({ time: ADMIN_NOW })
  await signInAs(page, OWNER)
  await mockApi(page, { me: meFixture({ isOwner: true }) })
  await page.goto(path)
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
  await page.waitForLoadState('networkidle')
}

// FE-ADM-DEV-03..05, measured in the page: inputs under 16 px; buttons and links under 44 px tall
// (inline links in running text are exempt); and, scrolled to the bottom, controls under the bottom bar.
function layoutFaults(page) {
  return page.evaluate(() => {
    // Rendered and visible: checkVisibility also leaves out the content of a closed <details>, which
    // Chromium still lays out (offsetParent is not enough there, and is always null for fixed elements)
    const seen = (el) => el.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true })
    const name = (el) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)}"`
    const smallInputs = [...document.querySelectorAll('input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]), select, textarea')]
      .filter(seen)
      .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16)
      .map(name)
    const smallTargets = [...document.querySelectorAll('main button, main a[href], main [role="tab"], main [role="switch"], nav a[href], nav button')]
      .filter(seen)
      // A switch is tapped through its label, so the label is its target
      .map((el) => (el.matches('input[role="switch"]') && el.closest('label')) || el)
      .filter((el) => getComputedStyle(el).display !== 'inline')
      .filter((el) => el.getBoundingClientRect().height < 44 - 0.5)
      .map((el) => `${name(el)} ${Math.round(el.getBoundingClientRect().height)}px`)
    window.scrollTo(0, document.documentElement.scrollHeight)
    const bar = document.querySelector('.adm-bottombar')
    let underBar = []
    // The bar is position: fixed, so its offsetParent is always null: test its own display instead
    if (bar && getComputedStyle(bar).display !== 'none' && bar.getClientRects().length) {
      const top = bar.getBoundingClientRect().top
      underBar = [...document.querySelectorAll('main button, main a[href], main input, main select, main textarea')]
        .filter(seen)
        .filter((el) => {
          const r = el.getBoundingClientRect()
          return r.bottom > top + 0.5 && r.top < window.innerHeight
        })
        .map(name)
    }
    window.scrollTo(0, 0)
    return { smallInputs, smallTargets, underBar }
  })
}

for (const path of SCREENS) {
  test(`FE-ADM-DEV-01..05: ${path}`, async ({ page }) => {
    await openAs(page, path)
    expect({ path, axe: await axeSerious(page) }).toEqual({ path, axe: [] })
    const overflow = await findOverflow(page)
    expect({ path, fits: overflow.fits, outside: overflow.outside }).toEqual({ path, fits: true, outside: [] })
    expect({ path, ...(await layoutFaults(page)) }).toEqual({ path, smallInputs: [], smallTargets: [], underBar: [] })
  })
}

// The link for regulars (01 §3.58): each state of the dialog, at the project's own width and at 320 px
const LINK = { code: '0123456789abcdef0123456789abcdef', works: true, expiresAt: '2026-12-04T14:30:00.000Z' }
for (const [state, link] of [['none yet', null], ['on', LINK], ['off', { ...LINK, works: false }], ['asking first', LINK]]) {
  test(`FE-ADM-DEV-06: Link for regulars, ${state}`, async ({ page }) => {
    await page.clock.install({ time: ADMIN_NOW })
    await signInAs(page, OWNER)
    await mockApi(page, { me: meFixture({ isOwner: true }), extra: { 'GET /api/v1/admin/regulars-link': { status: 200, body: { link } } } })
    for (const width of [page.viewportSize().width, 320]) {
      await page.setViewportSize({ width, height: page.viewportSize().height })
      await page.goto('/admin/clients')
      await page.getByRole('button', { name: 'Link for regulars' }).click()
      const dialog = page.getByRole('dialog', { name: 'Link for regulars' })
      await expect(dialog.getByRole('button', { name: link ? 'Make a new link' : 'Make the link' })).toBeVisible()
      if (state === 'asking first') await dialog.getByRole('button', { name: 'Make a new link' }).click()
      expect(await axeSerious(page)).toEqual([])
      const { fits, outside } = await findOverflow(page)
      expect({ width, fits, outside }).toEqual({ width, fits: true, outside: [] })
      const small = await dialog.locator('button, a, input').evaluateAll((all) => all.filter((el) => el.getBoundingClientRect().height < 43.5 || parseFloat(getComputedStyle(el).fontSize) < 15).map((el) => el.outerHTML.slice(0, 80)))
      expect(small).toEqual([])
    }
  })
}

// FE-ADM-73: a completed visit switched to No-show, the "still a returning client" line showing; at the project's
// width and at 320 px
test('FE-ADM-DEV-07: changing an outcome, with the still-returning line', async ({ page }) => {
  let visit = { ...APPTS.shani(), status: 'completed', client: { ...APPTS.shani().client, tier: 'returning' } }
  await page.clock.install({ time: ADMIN_NOW })
  await signInAs(page, OWNER)
  await mockApi(page, {
    me: meFixture({ isOwner: true }),
    extra: {
      'GET /api/v1/admin/appointments/appt-shani': () => ({ status: 200, body: visit }),
      'POST /api/v1/admin/appointments/appt-shani/no-show': () => {
        visit = { ...visit, status: 'no_show' }
        return { status: 200, body: visit }
      },
    },
  })
  await page.goto('/admin/appointments/appt-shani')
  await page.getByRole('button', { name: 'Change to No-show' }).click()
  await expect(page.getByText('Shani is still a returning client.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Change to Completed' })).toBeVisible()
  for (const width of [page.viewportSize().width, 320]) {
    await page.setViewportSize({ width, height: page.viewportSize().height })
    expect(await axeSerious(page)).toEqual([])
    const { fits, outside } = await findOverflow(page)
    expect({ width, fits, outside }).toEqual({ width, fits: true, outside: [] })
    expect({ width, ...(await layoutFaults(page)) }).toEqual({ width, smallInputs: [], smallTargets: [], underBar: [] })
  }
  if (test.info().project.name === 'phone-chromium') await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: test.info().outputPath('outcome-change.png'), fullPage: true })
})

test('FE-ADM-DEV-02: on a 320 px Safari the admin screens fit', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-webkit', 'WebKit at 320 px; Chromium widths are in admin.spec.js')
  await page.setViewportSize({ width: 320, height: 640 })
  for (const path of SCREENS) {
    await openAs(page, path)
    const overflow = await findOverflow(page)
    expect({ path, fits: overflow.fits, outside: overflow.outside }).toEqual({ path, fits: true, outside: [] })
  }
})

test("FE-ADM-DEV-05: at Check the book sheet's Book button is on screen, whole once scrolled", async ({ page }) => {
  await openAs(page, '/admin')
  await page.getByRole('button', { name: 'Book', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: 'Book an appointment' })
  await sheet.getByRole('combobox', { name: "Who's calling?" }).fill('Ria')
  await sheet.getByRole('option', { name: /^Ria Baptiste/ }).click()
  await sheet.getByRole('checkbox', { name: /^Hair Styling/ }).click()
  await sheet.getByRole('button', { name: 'Continue' }).click()
  await sheet.getByRole('button', { name: 'Thu 5 Nov, 11:00 AM' }).click()
  const book = sheet.getByRole('button', { name: 'Book', exact: true })
  // On a 664 px Safari the sheet is taller than the screen: Book shows at least half without scrolling
  // (a 44 px target still), and whole once the sheet scrolls (F8 ruling; pinning it is the owner's call)
  await expect(book).toBeInViewport({ ratio: 0.5 })
  await book.scrollIntoViewIfNeeded()
  await expect(book).toBeInViewport({ ratio: 1 })
  expect(await layoutFaults(page).then((f) => f.smallInputs)).toEqual([])
  // Nothing (the tablet's sticky top bar, the phone's bars) lies over the sheet's controls
  for (const control of [sheet.getByRole('button', { name: 'Close' }), book]) {
    await control.scrollIntoViewIfNeeded()
    expect(await control.evaluate((el) => {
      const r = el.getBoundingClientRect()
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      return el.contains(hit)
    })).toBe(true)
  }
})

test('FE-ADM-DEV-04 can fail: without the bottom padding the last controls sit under the phone bar', async ({ page }, info) => {
  test.skip(!info.project.name.startsWith('phone'), 'the bottom bar shows on phones only')
  const found = []
  for (const path of SCREENS) {
    await openAs(page, path)
    await page.addStyleTag({ content: '.admin-shell--phone .admin-main { padding-bottom: 0 !important }' })
    found.push(...(await layoutFaults(page)).underBar.map((c) => `${path}: ${c}`))
  }
  // Screens that end with a control put it under the bar once the padding is gone
  expect(found).not.toEqual([])
})
