import { test, expect } from '@playwright/test'
import { mockApi, signInAs } from './support/mockApi.js'
import { meFixture } from '../test/support/fixtures/me.js'

test.beforeEach(async ({ page }) => {
  await mockApi(page)
})

test('FE-AUTH-01: signed out, the landing page is public', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Our Featured Services')).toBeVisible()
  await expect(page.getByText("We're here when you need us")).toBeVisible()
  const isPhone = (page.viewportSize()?.width ?? 0) < 1024
  if (!isPhone) await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible()
})

test('FE-A11Y-01: landmarks and the skip link', async ({ page }, info) => {
  await page.goto('/')
  await expect(page.locator('header')).toHaveCount(1)
  await expect(page.locator('nav[aria-label="Main"]')).toHaveCount(1)
  await expect(page.locator('main')).toHaveCount(1)
  await expect(page.locator('footer')).toHaveCount(1)
  if (info.project.name === 'phone-webkit') {
    // Mobile WebKit emulation does not move focus on Tab, so focus the first link directly.
    await page.getByRole('link', { name: 'Skip to content' }).focus()
  } else {
    await page.keyboard.press('Tab')
  }
  await expect(page.locator(':focus')).toHaveText('Skip to content')
  await page.keyboard.press('Enter')
  expect(await page.evaluate(() => document.activeElement.id)).toBe('main')
})

test('FE-SHELL-03: focus and title follow navigation', async ({ page }) => {
  const isPhone = (page.viewportSize()?.width ?? 0) < 1024
  await page.goto('/')
  if (isPhone) {
    await page.getByRole('button', { name: 'Menu' }).click()
    await page.getByRole('dialog', { name: 'Menu' }).getByRole('link', { name: 'Sign in' }).click()
  } else {
    await page.getByRole('link', { name: 'Sign in' }).click()
  }
  await expect(page).toHaveURL(/\/sign-in$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeFocused()
  expect(await page.title()).toBe("Sign in · Teion's Salon")
})

test('FE-SHELL-03: the first load does not move focus', async ({ page }) => {
  await page.goto('/nope')
  await expect(page.getByRole('main')).toBeVisible()
  expect(await page.evaluate(() => document.activeElement.tagName)).toBe('BODY')
})

// The links show inline only where they can sit exactly centred; narrower, the header uses Menu.
const INLINE_FROM = { 'signed out': 1088, 'signed in': 1120, owner: 1120 }

for (const who of ['signed out', 'signed in', 'owner']) {
  test(`FE-SHELL-04: the header's nav links are centred whenever they show (${who})`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'desktop widths')
    if (who !== 'signed out') {
      await mockApi(page, { me: meFixture({ isOwner: who === 'owner' }) })
      await signInAs(page, { id: 'user_ret' })
    }
    await page.goto('/')
    const nav = page.getByRole('navigation', { name: 'Main' })
    const header = page.locator('header.navbar')
    for (const width of [1024, 1087, 1088, 1119, 1120, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 800 })
      const inline = width >= INLINE_FROM[who]
      if (!inline) {
        await expect(nav, `${who} at ${width}`).toBeHidden()
        await expect(header.getByRole('button', { name: 'Menu' })).toBeVisible()
        continue
      }
      await expect(nav.getByRole('link', { name: 'About us' }), `${who} at ${width}`).toBeVisible()
      await expect(header.getByRole('button', { name: 'Menu' })).toBeHidden()
      if (who === 'signed out') await expect(header.getByRole('link', { name: 'Sign in' })).toBeVisible()
      else await expect(header.getByRole('button', { name: 'Account' })).toBeVisible()
      const box = await nav.evaluate((el) => {
        const links = [...el.querySelectorAll('a')].map((a) => a.getBoundingClientRect())
        const actions = el.closest('header').querySelector('.navbar-actions').getBoundingClientRect()
        const wrapped = [...el.closest('header').querySelectorAll('.navbar-account .account-link, .navbar-book')]
          .filter((a) => a.getClientRects().length && a.getBoundingClientRect().height > parseFloat(getComputedStyle(a).lineHeight || '0') * 1.5 + 24)
          .map((a) => a.textContent)
        const lines = [...el.closest('header').querySelectorAll('.navbar-account .account-link, .navbar-book, .navbar-link')]
          .filter((a) => { const r = document.createRange(); r.selectNodeContents(a); return r.getClientRects().length > 1 })
          .map((a) => a.textContent)
        return { left: links[0].left, right: links.at(-1).right, actionsLeft: actions.left, wrapped: [...new Set([...wrapped, ...lines])] }
      })
      expect(box.wrapped, `${who} at ${width}: header labels on one line`).toEqual([])
      expect(Math.abs((box.left + box.right) / 2 - width / 2), `${who} at ${width}`).toBeLessThanOrEqual(2)
      expect(box.right, `${who} at ${width}: links clear the buttons`).toBeLessThan(box.actionsLeft)
    }
  })
}

// The sign-in and sign-up pages (2026-12-23, 01 §3.64): Clerk's box is 400 px wide, so the page's heading, its line and
// the box stand in one 400 px column, centred on the page; on a phone the column is the page's own width. The fake
// session has no Clerk box, so the test puts a 400 px block where the real form slot goes.
for (const [path, heading] of [['/sign-in', 'Sign in'], ['/sign-up', 'Create your account']]) {
  test(`FE-AUTH-09: ${path} stands in one column, centred, with Clerk's box`, async ({ page }) => {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible()
    const r = await page.evaluate(() => {
      const section = document.querySelector('main section')
      const slot = document.createElement('div')
      slot.className = 'auth-form-slot'
      slot.innerHTML = '<div style="width:400px;max-width:100%;height:300px"></div>'
      section.append(slot)
      const box = (el) => { const b = el.getBoundingClientRect(); return { left: b.left, right: b.right, width: b.width } }
      return { vw: document.documentElement.clientWidth, title: box(section.querySelector('h1')), text: box(section.querySelector('.app-text')), slot: box(slot), card: box(slot.firstElementChild) }
    })
    const centre = (b) => (b.left + b.right) / 2
    for (const part of [r.title, r.text, r.slot]) {
      expect(part.width).toBeLessThanOrEqual(400.5)
      expect(Math.abs(part.left - r.title.left)).toBeLessThanOrEqual(1)
      expect(Math.abs(centre(part) - r.vw / 2)).toBeLessThanOrEqual(1)
    }
    expect(Math.abs(r.card.left - r.slot.left)).toBeLessThanOrEqual(1)
    expect(r.card.right).toBeLessThanOrEqual(r.vw)
  })
}
