// Pricing part 1, E2E-14: the front page's group card, the group list, a sew-in with its bundles, a
// colour consultation for two groups in one visit, and Teion booking two services with a length.
// All four projects, reduced motion (the default), Teion's list.
import { test, expect } from '@playwright/test'
import { appointmentFixture } from '../test/support/fixtures/appointments.js'
import { ADMIN_NOW } from '../test/support/fixtures/admin.js'
import { meAs, meFixture } from '../test/support/fixtures/me.js'
import { teionServicesFixture } from '../test/support/fixtures/services.js'
import { axeSerious, findOverflow } from './support/layoutChecks.js'
import { mockApi, signInAs } from './support/mockApi.js'

const SHANI = { id: 'user_new', firstName: 'Shani', lastName: 'Persad' }
const OWNER = { id: 'user_owner', firstName: 'Teion', lastName: 'Sealey' }
const T0 = new Date('2026-11-02T12:00:00Z')
const DAY_12 = /(^|\W)12 November 2026\b/
const isWide = (page) => page.viewportSize().width >= 768
const pickTime = (page, time) => page.locator('label.time-chip', { hasText: new RegExp(`^${time}$`) }).click()
const choice = (page, text) => page.locator('label.choice', { hasText: new RegExp(`^${text}$`) }).click()
const adminTeion = () => ({
  data: teionServicesFixture().data.map((s, i) => ({ ...s, slug: s.id.slice(4), bufferAfterMinutes: s.kind === 'consultation' ? 10 : 15, active: true, archivedAt: null, displayOrder: i + 1, version: 1 })),
})

function recordPosts(path) {
  const seen = []
  return {
    seen,
    extra: {
      [`POST ${path}`]: (route) => {
        seen.push(route.request().postDataJSON())
        return { status: 201, body: appointmentFixture({ id: `appt-${seen.length}` }) }
      },
    },
  }
}

// Phones go on to Check for the questions; wide screens show them under the times already
async function bookFromHere(page) {
  if (!isWide(page)) {
    await page.getByRole('region', { name: 'Your choice' }).getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Check and book' })).toBeVisible()
  }
}
// On a phone the questions are on Check, so Book comes after them
async function bookOnPhone(page) {
  if (!isWide(page)) await page.getByRole('region', { name: 'Your choice' }).getByRole('button', { name: 'Book appointment' }).click()
}

test('★E2E-14a: the Hair extensions card, a sew-in with 4 bundles', async ({ page }) => {
  const p = recordPosts('/api/v1/me/appointments')
  await page.clock.install({ time: T0 })
  await signInAs(page, SHANI)
  await mockApi(page, { me: meAs('returning'), services: teionServicesFixture(), extra: p.extra })
  await page.goto('/')
  await page.getByRole('link', { name: 'Book Hair extensions' }).click()
  await expect(page).toHaveURL(/\/book\?group=extensions$/)
  await expect(page.getByRole('button', { name: /^Hair extensions,/ })).toHaveAttribute('aria-expanded', 'true')
  await page.getByRole('link', { name: /^Sew-in with leave-out, 2 hours, From TTD 700/ }).click()
  await page.getByRole('button', { name: DAY_12 }).click()
  await pickTime(page, '11:00 AM')
  await bookFromHere(page)
  await choice(page, '4')
  if (isWide(page)) await page.getByRole('region', { name: 'Your appointment' }).getByRole('button', { name: 'Book appointment' }).click()
  else await bookOnPhone(page)
  await expect(page.getByRole('heading', { level: 1, name: "You're booked" })).toBeVisible()
  expect(p.seen).toHaveLength(1)
  expect(p.seen[0]).toMatchObject({ serviceId: 'svc-sew-in-leave-out', hair: { bundles: 4 } })
})

test('★E2E-14b: Colour leads to a colour consultation for two groups in one visit', async ({ page }) => {
  const p = recordPosts('/api/v1/me/appointments')
  await page.clock.install({ time: T0 })
  await signInAs(page, SHANI)
  await mockApi(page, { me: meAs('returning'), services: teionServicesFixture(), extra: p.extra })
  await page.goto('/book')
  await page.getByRole('link', { name: /^Colour,/ }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Colour' })).toBeVisible()
  expect(await axeSerious(page)).toEqual([])
  // FE-CNS-13: the tile sits just under the words (the public page's .consult-body once put half a screen between them)
  const words = await page.getByText(/^Teion looks at your hair/).boundingBox()
  const tile = await page.locator('.consult-tile').boundingBox()
  expect(words.height).toBeLessThan(160)
  expect(tile.y - (words.y + words.height)).toBeLessThan(48)
  await page.getByRole('link', { name: 'Book a colour consultation' }).click()
  await page.getByRole('button', { name: DAY_12 }).click()
  await pickTime(page, '11:00 AM')
  await bookFromHere(page)
  const forGroup = page.getByRole('group', { name: "What's it for?" })
  await expect(forGroup.getByRole('checkbox', { name: 'Colour' })).toBeChecked()
  await choice(page, 'Hair extensions')
  await choice(page, 'Yes, one visit')
  if (!isWide(page)) expect(await axeSerious(page)).toEqual([])
  if (isWide(page)) await page.getByRole('region', { name: 'Your appointment' }).getByRole('button', { name: 'Book appointment' }).click()
  else await bookOnPhone(page)
  await expect(page.getByRole('heading', { level: 1, name: "You're booked" })).toBeVisible()
  expect(p.seen[0]).toMatchObject({ serviceId: 'svc-consultation', consultFor: { groups: ['extensions', 'colour'], oneVisit: 'yes' } })
})

test('★E2E-14c: Teion books a sew-in and short colour for 6 hours', async ({ page }) => {
  const p = recordPosts('/api/v1/admin/appointments')
  await page.clock.install({ time: ADMIN_NOW })
  await signInAs(page, OWNER)
  await mockApi(page, { me: meFixture({ isOwner: true }), extra: { ...p.extra, 'GET /api/v1/admin/services': { status: 200, body: adminTeion() } } })
  await page.goto('/admin')
  await expect(page.getByRole('list', { name: 'The chair, in time order' })).toBeVisible()
  await page.getByRole('button', { name: 'Book', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: 'Book an appointment' })
  await sheet.getByRole('combobox', { name: "Who's calling?" }).fill('Ria')
  await sheet.getByRole('option', { name: /^Ria Baptiste/ }).click()
  await sheet.getByRole('checkbox', { name: /^Sew-in with leave-out ·/ }).click()
  await sheet.getByRole('checkbox', { name: /^Short hair colour ·/ }).click()
  await expect(sheet.getByText('From TTD 1,120')).toBeVisible()
  expect(await axeSerious(page)).toEqual([])
  await sheet.getByRole('button', { name: 'Continue' }).click()
  const length = sheet.getByRole('group', { name: 'Length' })
  for (let i = 0; i < 4; i += 1) await length.getByRole('button', { name: 'Longer by 15 minutes' }).click()
  await expect(length).toContainText('6 hours')
  await sheet.getByRole('list', { name: 'Next openings' }).getByRole('button').first().click()
  await sheet.getByRole('button', { name: 'Book', exact: true }).click()
  await expect.poll(() => p.seen.length).toBe(1)
  expect(p.seen[0]).toMatchObject({ clientId: 'client-ria', serviceIds: ['svc-sew-in-leave-out', 'svc-colour-short'], lengthMinutes: 360 })
})

test('E2E-14: axe on the list and a check, and no sideways overflow from 320 to 1440 px', async ({ page }) => {
  test.setTimeout(90_000)
  await page.clock.install({ time: T0 })
  await signInAs(page, SHANI)
  await mockApi(page, { me: meAs('returning'), services: teionServicesFixture() })
  const T1100 = '2026-11-12T15:00:00.000Z'
  // The front page's widths are FE-RSP-01's (landing.spec); each width loads afresh, as a device would
  for (const path of ['/book?group=relaxer', '/book?group=weddings', `/book?service=svc-keratin-medium&date=2026-11-12&time=${encodeURIComponent(T1100)}&step=check`]) {
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    expect(await axeSerious(page), path).toEqual([])
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto(path)
      await page.waitForLoadState('networkidle')
      const o = await findOverflow(page)
      expect({ fits: o.fits, outside: o.outside }, `${path} at ${width}`).toEqual({ fits: true, outside: [] })
    }
  }
})
