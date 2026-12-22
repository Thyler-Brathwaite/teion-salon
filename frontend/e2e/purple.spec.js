// Polished purple, admin data only (01 §3.49; plan docs/superpowers/plans/2026-11-30-polished-purple.md): FE-PURPLE-02, -03.
import { test, expect } from '@playwright/test'
import { ADMIN_NOW } from '../test/support/fixtures/admin.js'
import { meFixture } from '../test/support/fixtures/me.js'
import { axeSerious } from './support/layoutChecks.js'
import { mockApi, signInAs } from './support/mockApi.js'

// As admin.spec.js's openAdmin (importing that spec would register its tests here too)
async function openAdmin(page, path) {
  await page.clock.install({ time: ADMIN_NOW })
  await signInAs(page, { id: 'user_owner', firstName: 'Teion', lastName: 'Sealey' })
  await mockApi(page, { me: meFixture({ isOwner: true }) })
  await page.goto(path)
}

const PURPLE = 'rgb(91, 42, 134)'
const BONE = 'rgb(233, 234, 232)'
const TINT = 'rgb(237, 229, 243)'
const measured = (info) => ['phone-chromium', 'desktop-chromium'].includes(info.project.name)

// The computed paint of every visible element matching each selector
async function paint(page, selectors) {
  return page.evaluate((sels) => {
    const out = {}
    for (const sel of sels) {
      out[sel] = [...document.querySelectorAll(sel)]
        .filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden')
        .map((el) => {
          const s = getComputedStyle(el)
          return { image: s.backgroundImage, bg: s.backgroundColor, shadow: s.boxShadow, color: s.color, transform: s.transform }
        })
    }
    return out
  }, selectors)
}

const BLOCK = '.chair-mark--appointment'
const COUNT = '.adm-count'
const BAR = '.window-fill > span'

async function todayPaint(page) {
  await openAdmin(page, '/admin')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.locator(BLOCK).first().waitFor()
  await page.locator(COUNT).first().waitFor()
  return paint(page, [BLOCK, COUNT])
}

async function windowsPaint(page) {
  await openAdmin(page, '/admin/schedule?tab=windows')
  await page.locator(BAR).first().waitFor({ state: 'attached' })
  return paint(page, [BAR])
}

test.describe('FE-PURPLE-02: the purple data is polished', () => {
  test('Today: booked blocks and count pills carry the polish over the flat purple', async ({ page }, info) => {
    test.skip(!measured(info), 'measured at 390 and 1440')
    const got = await todayPaint(page)
    expect(got[BLOCK].length).toBeGreaterThan(0)
    for (const b of got[BLOCK]) {
      expect(b.image).toContain('linear-gradient')
      expect(b.bg).toBe(PURPLE)
      expect(b.shadow).toContain('inset')
      expect(b.color).toBe(BONE)
    }
    expect(got[COUNT].length).toBeGreaterThan(0)
    for (const c of got[COUNT]) {
      expect(c.image).toContain('linear-gradient')
      expect(c.bg).toBe(TINT)
      expect(c.color).toBe(PURPLE)
    }
  })

  test('Schedule › New-client windows: the fill bars carry the polish and still scale', async ({ page }, info) => {
    test.skip(!measured(info), 'measured at 390 and 1440')
    const got = await windowsPaint(page)
    expect(got[BAR].length).toBeGreaterThan(0)
    for (const b of got[BAR]) {
      expect(b.image).toContain('linear-gradient')
      expect(b.bg).toBe(PURPLE)
      expect(b.transform).not.toBe('none')
    }
  })

  test('axe finds no serious issues on Today and on the windows tab', async ({ page }, info) => {
    test.skip(!measured(info), 'measured at 390 and 1440')
    await todayPaint(page)
    expect(await axeSerious(page)).toEqual([])
    await windowsPaint(page)
    expect(await axeSerious(page)).toEqual([])
  })
})

// FE-PURPLE-03: where background images are dropped or overridden, the data shows flat (as FE-GOLD-03b)
test.describe('FE-PURPLE-03: flat purple in print and forced colours', () => {
  for (const [name, media] of [['printed', { media: 'print' }], ['forced colours', { forcedColors: 'active' }]]) {
    test(`${name}: booked blocks, counts and fill bars drop the polish`, async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop-chromium', 'media is emulated the same way everywhere; once is enough')
      await page.emulateMedia(media)
      const today = await todayPaint(page)
      const windows = await windowsPaint(page)
      const all = [...today[BLOCK], ...today[COUNT], ...windows[BAR]]
      expect(all.length).toBeGreaterThan(2)
      for (const e of all) expect(e.image).toBe('none')
    })
  }
})
