// Navigation in the browser: in-page links from other pages, the section underline, the calmer bar (step A/B).
import { test, expect } from '@playwright/test'
import { mockApi } from './support/mockApi.js'

const isDesktop = (info) => info.project.name === 'desktop-chromium'

// The section's top sits just under the sticky header (within a few px), and the page isn't at the hero
async function expectAtSection(page, id) {
  await expect
    .poll(async () =>
      page.evaluate((sid) => {
        const el = document.getElementById(sid)
        if (!el) return false
        const header = document.querySelector('.navbar').getBoundingClientRect().bottom
        return Math.abs(el.getBoundingClientRect().top - header) < 80 && window.scrollY > 300
      }, id),
    { timeout: 8000 })
    .toBe(true)
}

for (const [motion, start] of [['reduce', '/'], ['no-preference', '/'], ['reduce', '/consultation'], ['no-preference', '/consultation']]) {
  test(`bug 1: Consultation, then Services, lands on Services (motion: ${motion}, from ${start})`, async ({ page }, info) => {
    test.skip(!isDesktop(info), 'the bar shows its links on desktop')
    await page.emulateMedia({ reducedMotion: motion })
    await mockApi(page)
    await page.goto(start)
    if (start === '/') await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Consultation' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/consultation/i)
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Services' }).click()
    await expectAtSection(page, 'services')
  })
}

test('B4: the Account panel opens under its button, inside the screen, with no axe issues', async ({ page }, info) => {
  test.skip(!isDesktop(info), 'the bar shows Account on desktop')
  const { meFixture } = await import('../test/support/fixtures/me.js')
  const { signInAs } = await import('./support/mockApi.js')
  const { axeSerious } = await import('./support/layoutChecks.js')
  await mockApi(page, { me: meFixture({ isOwner: true }) })
  await signInAs(page, { id: 'user_ret' })
  await page.goto('/')
  const button = page.locator('header.navbar').getByRole('button', { name: 'Account' })
  await button.click()
  const panel = page.locator('.account-panel')
  await expect(panel.getByRole('link', { name: 'Dashboard' })).toBeVisible()
  const r = await panel.evaluate((el) => {
    const b = el.getBoundingClientRect()
    return { right: b.right, left: b.left, top: b.top, vw: innerWidth, buttonBottom: el.parentElement.querySelector('button').getBoundingClientRect().bottom }
  })
  expect(r.left).toBeGreaterThanOrEqual(0)
  expect(r.right).toBeLessThanOrEqual(r.vw)
  expect(r.top).toBeGreaterThanOrEqual(r.buttonBottom)
  expect(await axeSerious(page)).toEqual([])
  await page.keyboard.press('Escape')
  await expect(button).toBeFocused()
  await expect(panel).toHaveCount(0)
})

// B3: the gold bar sits under the link of the section on screen, and travels to the next one
test('B3: the underline sits under Services, then travels under Our work', async ({ page }, info) => {
  test.skip(!isDesktop(info), 'the bar shows its links on desktop')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await mockApi(page)
  await page.goto('/')
  const under = async (name) =>
    page.evaluate((label) => {
      const bar = document.querySelector('.navbar-indicator').getBoundingClientRect()
      const link = [...document.querySelectorAll('.navbar-links a')].find((a) => a.textContent === label).getBoundingClientRect()
      return { centre: Math.abs(bar.left + bar.width / 2 - (link.left + link.width / 2)), width: Math.abs(bar.width - link.width), shown: getComputedStyle(document.querySelector('.navbar-indicator')).opacity }
    }, name)
  await page.evaluate(() => window.scrollTo(0, document.getElementById('services').offsetTop + 50))
  await expect.poll(async () => (await under('Services')).centre, { timeout: 4000 }).toBeLessThan(2)
  await expect.poll(async () => (await under('Services')).shown, { timeout: 4000 }).toBe('1')
  await page.evaluate(() => window.scrollTo(0, document.getElementById('gallery').offsetTop + 50))
  await expect.poll(async () => (await under('Our work')).centre, { timeout: 4000 }).toBeLessThan(2)
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect.poll(async () => (await under('Our work')).shown, { timeout: 4000 }).toBe('0')
})

// C10: links that change the page cross-fade (React Router's viewTransition); links within the page don't
const countTransitions = (page) =>
  page.addInitScript(() => {
    window.__vt = 0
    if (!document.startViewTransition) return
    const start = document.startViewTransition.bind(document)
    document.startViewTransition = (...args) => {
      window.__vt += 1
      return start(...args)
    }
  })

for (const motion of ['no-preference', 'reduce']) {
  test(`C10: page changes cross-fade only when motion is allowed (motion: ${motion})`, async ({ page, browserName }, info) => {
    test.skip(!isDesktop(info) || browserName !== 'chromium', 'the bar on desktop; view transitions in Chromium')
    await page.emulateMedia({ reducedMotion: motion })
    await countTransitions(page)
    await mockApi(page)
    await page.goto('/')
    const nav = page.getByRole('navigation', { name: 'Main' })
    await nav.getByRole('link', { name: 'Services' }).click()
    await page.waitForTimeout(300)
    expect(await page.evaluate(() => window.__vt)).toBe(0)
    await nav.getByRole('link', { name: 'Consultation' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/consultation/i)
    expect(await page.evaluate(() => window.__vt)).toBe(motion === 'reduce' ? 0 : 1)
  })
}

// Final review: the indicator follows its link when the link's size changes (a web font arriving late)
test('B3 review: the underline keeps the width of its link after the font changes', async ({ page }, info) => {
  test.skip(!isDesktop(info), 'the bar shows its links on desktop')
  await mockApi(page)
  await page.goto('/consultation')
  await page.waitForTimeout(500)
  await page.addStyleTag({ content: '.navbar-link { letter-spacing: 0.2em; }' })
  const gap = () =>
    page.evaluate(() => {
      const bar = document.querySelector('.navbar-indicator').getBoundingClientRect()
      const link = [...document.querySelectorAll('.navbar-links a')].find((a) => a.textContent === 'Consultation').getBoundingClientRect()
      return Math.abs(bar.width - link.width) + Math.abs(bar.left - link.left)
    })
  await expect.poll(gap, { timeout: 3000 }).toBeLessThan(2)
})
