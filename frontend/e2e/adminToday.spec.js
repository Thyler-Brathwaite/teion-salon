// FE-TODAY-CLS-01: Today keeps its layout while it fills in (the speed check measured a layout shift of 0.39
// on every load, 2026-12-08). The admin answers are held back 400 ms so the gap between first paint and the
// data is the same on every run; each order holds one group back longer, since under load the answers land in
// any order (the first fix passed alone and failed in the full run).
import { test, expect } from '@playwright/test'
import { meFixture } from '../test/support/fixtures/me.js'
import { ADMIN_NOW } from '../test/support/fixtures/admin.js'
import { mockApi, signInAs } from './support/mockApi.js'

const OWNER = { id: 'user_owner', firstName: 'Teion', lastName: 'Sealey' }
const ORDERS = {
  'all together': {},
  'hours last': { 'opening-hours': 1200 },
  'appointments last': { appointments: 1200 },
  'holds and closures last': { holds: 1200, closures: 1200 },
  'Needs you last': { clients: 1200, freed: 1200, summary: 1200 },
}

// The layout-shift recorder: the total, and each shift's source class names
function recordShifts() {
  window.__cls = 0
  window.__shifts = []
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      if (e.hadRecentInput) continue
      window.__cls += e.value
      window.__shifts.push({ value: e.value, nodes: e.sources.map((s) => s.node?.className ?? '') })
    }
  }).observe({ type: 'layout-shift', buffered: true })
}

// FE-TODAY-CLS-03: on a laptop nothing under the strip moves as it fills in (PR #37's owner's check, 2026-12-09:
// the strip's placeholder is 180 px, the real strip about 245 px on a booked day and 295 px on an empty one)
for (const day of ['booked day', 'empty day']) {
  test(`FE-TODAY-CLS-03: on a laptop nothing under the strip moves (${day})`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'the laptop layout')
    await page.clock.install({ time: ADMIN_NOW })
    await signInAs(page, OWNER)
    await mockApi(page, { me: meFixture({ isOwner: true }) })
    await page.route('**/api/v1/admin/**', async (route) => {
      await new Promise((ok) => setTimeout(ok, 400))
      return route.fallback()
    })
    if (day === 'empty day') {
      // Registered last, so it answers first
      await page.route('**/api/v1/admin/appointments?*', async (route) => {
        if (route.request().method() !== 'GET') return route.fallback()
        await new Promise((ok) => setTimeout(ok, 400))
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [], nextCursor: null }) })
      })
    }
    await page.addInitScript(recordShifts)
    await page.goto('/admin')
    await expect(page.getByRole('region', { name: 'Needs you' })).toBeVisible()
    await page.waitForTimeout(1500)
    const { cls, shifts } = await page.evaluate(() => ({ cls: window.__cls, shifts: window.__shifts }))
    expect(shifts.filter((s) => s.nodes.some((n) => String(n).includes('today-grid'))), JSON.stringify(shifts)).toEqual([])
    expect(cls, JSON.stringify(shifts)).toBeLessThan(0.01)
  })
}

for (const [order, late] of Object.entries(ORDERS)) {
  test(`FE-TODAY-CLS-01: Today shifts less than 0.1 while its data arrives (${order})`, async ({ page }, info) => {
    test.skip(!info.project.name.endsWith('chromium'), 'layout-shift entries are Chromium only')
    await page.clock.install({ time: ADMIN_NOW })
    await signInAs(page, OWNER)
    await mockApi(page, { me: meFixture({ isOwner: true }) })
    // Registered after mockApi, so it runs first: wait, then hand the request on to mockApi's answer
    await page.route('**/api/v1/admin/**', async (route) => {
      const path = new URL(route.request().url()).pathname
      const key = Object.keys(late).find((k) => path.includes(k))
      await new Promise((ok) => setTimeout(ok, key ? late[key] : 400))
      return route.fallback()
    })
    await page.addInitScript(recordShifts)
    await page.goto('/admin')
    await expect(page.getByRole('link', { name: 'Call 868-555-0123' })).toBeVisible()
    await page.waitForTimeout(1500)
    const { cls, shifts } = await page.evaluate(() => ({ cls: window.__cls, shifts: window.__shifts }))
    expect(cls, JSON.stringify(shifts)).toBeLessThan(0.1)
  })
}
