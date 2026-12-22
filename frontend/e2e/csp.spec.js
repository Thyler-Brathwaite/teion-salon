// FE-CSP-03: every screen runs under the content security policy the build puts in the page.
import { test, expect } from '@playwright/test'
import { mockApi, signInAs } from './support/mockApi.js'
import { meFixture } from '../test/support/fixtures/me.js'

// Records what the browser refuses, from the first byte of every page opened
async function recordViolations(page) {
  await page.addInitScript(() => {
    window.__csp = []
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.effectiveDirective} ${e.blockedURI}`))
  })
}

const SCREENS = [
  ['/', null],
  ['/consultation', null],
  ['/privacy', null],
  ['/book', { me: meFixture() }],
  ['/account', { me: meFixture() }],
  ['/admin', { me: meFixture({ isOwner: true }) }],
]

for (const [path, signedIn] of SCREENS) {
  test(`FE-CSP-03: ${path} runs with nothing refused`, async ({ page }) => {
    await mockApi(page, signedIn ?? {})
    if (signedIn) await signInAs(page, { id: 'user_1', firstName: 'Ria', lastName: 'Mohammed' })
    await recordViolations(page)
    await page.goto(path)
    await expect(page.locator('h1').first()).toBeVisible()
    await page.waitForLoadState('networkidle')
    await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveCount(1)
    expect(await page.evaluate(() => window.__csp)).toEqual([])
    // the hero's inline script is the one inline script allowed: its preloads prove that it ran
    if (path === '/') await expect(page.locator('head link[rel="preload"][as="image"]').first()).toBeAttached()
  })
}

test('FE-CSP-03: a script slipped into the page does not run', async ({ page }) => {
  await mockApi(page)
  await recordViolations(page)
  await page.goto('/')
  await expect(page.locator('h1').first()).toBeVisible()
  await page.evaluate(() => {
    const s = document.createElement('script')
    s.textContent = 'window.__slippedIn = true'
    document.body.append(s)
  })
  await expect.poll(() => page.evaluate(() => window.__csp.length)).toBeGreaterThan(0)
  expect(await page.evaluate(() => window.__slippedIn)).toBeUndefined()
})
