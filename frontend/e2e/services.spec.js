import { test, expect } from '@playwright/test'
import { mockApi } from './support/mockApi.js'
import { servicesOfKind, teionServicesFixture } from '../test/support/fixtures/services.js'

test('skeleton cards match the real card height (no jump on load)', async ({ page }) => {
  await mockApi(page, { services: teionServicesFixture() })
  let release
  const gate = new Promise((r) => { release = r })
  await page.route('http://api.test/api/v1/services**', async (route) => {
    await gate
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(servicesOfKind('service', teionServicesFixture())) })
  })
  await page.goto('/')
  const skeleton = page.locator('#services [aria-busy="true"] > *').first()
  await skeleton.waitFor()
  const before = (await skeleton.boundingBox()).height
  release()
  const card = page.locator('#services article').first()
  await card.waitFor()
  const after = (await card.boundingBox()).height
  expect(Math.abs(before - after)).toBeLessThanOrEqual(12)
})

test('the focused Book link has a visible outline against its card', async ({ page }) => {
  await mockApi(page, { services: teionServicesFixture() })
  await page.goto('/')
  const link = page.locator('#services article').first().getByRole('link', { name: /^Book / })
  await link.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  // Poll: under reduced motion every property still transitions for 0.01 ms, so a single read
  // right after Tab can catch the card mid-change (black ground, ring not yet gold).
  await expect.poll(() => link.evaluate((el) => {
    const outline = getComputedStyle(el).outlineColor
    const bg = getComputedStyle(el.closest('article')).backgroundColor
    return outline !== bg
  })).toBe(true)
})
