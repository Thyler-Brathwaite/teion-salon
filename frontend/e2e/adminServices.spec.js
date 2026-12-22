// Pricing part 2, E2E-15: Admin → Services. Teion adds a service, moves it, edits it, archives and restores
// it; axe on the list and the form; no sideways overflow from 320 to 1440 px. All four projects, reduced motion.
import { test, expect } from '@playwright/test'
import { ADMIN_NOW, teionAdminServicesFixture } from '../test/support/fixtures/admin.js'
import { meFixture } from '../test/support/fixtures/me.js'
import { axeSerious, findOverflow } from './support/layoutChecks.js'
import { mockApi, signInAs } from './support/mockApi.js'

const OWNER = { id: 'user_owner', firstName: 'Teion', lastName: 'Sealey' }
const SILK = 'svc-silk-press'
const S = '/api/v1/admin/services'

// The server's service editor, in memory: what it was sent, and the list it now serves
function serviceServer() {
  let list = teionAdminServicesFixture().data
  const sent = []
  const find = (id) => list.find((s) => s.id === id)
  const json = (body, status = 200) => ({ status, body })
  const record = (route) => {
    const body = route.request().postDataJSON?.() ?? null
    sent.push({ method: route.request().method(), path: new URL(route.request().url()).pathname, body })
    return body
  }
  const swap = (id, direction) => {
    const me = find(id)
    const peers = list.filter((s) => s.group === me.group && s.kind === me.kind && !s.archivedAt).sort((a, b) => a.displayOrder - b.displayOrder)
    const other = peers[peers.indexOf(me) + (direction === 'up' ? -1 : 1)]
    ;[me.displayOrder, other.displayOrder] = [other.displayOrder, me.displayOrder]
    me.version += 1
    other.version += 1
    return me
  }
  const extra = {
    [`GET ${S}`]: () => json({ data: [...list].sort((a, b) => a.displayOrder - b.displayOrder) }),
    [`POST ${S}`]: (route) => {
      const body = record(route)
      const last = Math.max(0, ...list.filter((s) => s.group === body.group && s.kind === 'service' && !s.archivedAt).map((s) => s.displayOrder))
      const made = { id: SILK, slug: 'silk-press', currency: 'TTD', archivedAt: null, displayOrder: last + 10, version: 1, ...body }
      list = [...list, made]
      return json(made, 201)
    },
    [`PATCH ${S}/${SILK}`]: (route) => {
      const { version, ...fields } = record(route)
      Object.assign(find(SILK), fields, { version: version + 1 })
      return json(find(SILK))
    },
    [`POST ${S}/${SILK}/move`]: (route) => json(swap(SILK, record(route).direction)),
    [`POST ${S}/${SILK}/archive`]: (route) => {
      record(route)
      Object.assign(find(SILK), { active: false, archivedAt: ADMIN_NOW.toISOString(), version: find(SILK).version + 1 })
      return json(find(SILK))
    },
    [`POST ${S}/${SILK}/restore`]: (route) => {
      record(route)
      Object.assign(find(SILK), { active: true, archivedAt: null, version: find(SILK).version + 1 })
      return json(find(SILK))
    },
  }
  return { extra, sent }
}

async function openServices(page, extra) {
  await page.clock.install({ time: ADMIN_NOW })
  await signInAs(page, OWNER)
  await mockApi(page, { me: meFixture({ isOwner: true }), extra })
  await page.goto('/admin/services')
  await expect(page.getByRole('heading', { level: 1, name: 'Services' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'Cutting' })).toBeVisible()
}
const cutting = (page) => page.getByRole('region', { name: 'Cutting' })

test('★E2E-15: add, move, edit, archive and restore a service', async ({ page }) => {
  const api = serviceServer()
  await openServices(page, api.extra)

  // New service: Silk press, Cutting, From TTD 300, 1–2 hours
  await page.getByRole('link', { name: 'New service' }).click()
  const form = page.getByRole('dialog', { name: 'New service' })
  await form.getByRole('textbox', { name: 'Name' }).fill('Silk press')
  await form.getByRole('combobox', { name: 'Group' }).selectOption({ label: 'Cutting' })
  await form.getByRole('textbox', { name: 'Amount (TTD)' }).fill('300')
  await form.getByRole('combobox', { name: 'Time held' }).selectOption({ label: '2 hours' })
  await form.getByRole('combobox', { name: 'Shortest time' }).selectOption({ label: '1 hour' })
  expect(await axeSerious(page)).toEqual([])
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('Added Silk press.')).toBeVisible()
  expect(api.sent[0]).toMatchObject({ method: 'POST', body: { kind: 'service', name: 'Silk press', group: 'cutting', priceType: 'from', priceCents: 30000, durationMinutes: 120, shortestMinutes: 60 } })
  await expect(cutting(page).getByRole('link').last()).toContainText('Silk press')
  await expect(cutting(page).getByRole('link').last()).toContainText('1–2 hours · From TTD 300')

  // Move it up a place
  await page.getByRole('button', { name: 'Move Silk press up' }).click()
  await expect(cutting(page).getByRole('link').nth(1)).toContainText('Silk press')
  expect(api.sent[1]).toMatchObject({ body: { direction: 'up', version: 1 } })

  // Edit: priced at consultation
  await cutting(page).getByRole('link', { name: /^Silk press/ }).click()
  const edit = page.getByRole('dialog', { name: 'Edit Silk press' })
  await edit.getByRole('radio', { name: 'At consultation' }).check()
  await edit.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Saved Silk press.')).toBeVisible()
  expect(api.sent[2]).toMatchObject({ method: 'PATCH', body: { priceType: 'consultation', priceCents: null, version: 2 } })
  await expect(cutting(page).getByRole('link', { name: /^Silk press/ })).toContainText('Price at consultation')

  // Archive, then restore from the Archived section
  await cutting(page).getByRole('link', { name: /^Silk press/ }).click()
  await page.getByRole('dialog', { name: 'Edit Silk press' }).getByRole('button', { name: 'Archive' }).click()
  await page.getByRole('dialog', { name: 'Edit Silk press' }).getByRole('button', { name: 'Yes, archive' }).click()
  await expect(page.getByText('Silk press archived. It no longer shows to clients.')).toBeVisible()
  await expect(cutting(page).getByRole('link', { name: /^Silk press/ })).toHaveCount(0)
  await page.getByText('Archived (3)').click()
  await page.getByRole('button', { name: 'Restore Silk press' }).click()
  await expect(page.getByText('Silk press restored.')).toBeVisible()
  await expect(cutting(page).getByRole('link', { name: /^Silk press/ })).toBeVisible()
})

test('E2E-15: axe on the list; no sideways overflow from 320 to 1440 px on the list and the form', async ({ page }) => {
  test.setTimeout(90_000)
  await openServices(page, serviceServer().extra)
  expect(await axeSerious(page)).toEqual([])
  for (const path of ['/admin/services', '/admin/services?edit=svc-roots-touch-up']) {
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto(path)
      await page.waitForLoadState('networkidle')
      const o = await findOverflow(page)
      expect({ fits: o.fits, outside: o.outside }, `${path} at ${width}`).toEqual({ fits: true, outside: [] })
    }
  }
})
