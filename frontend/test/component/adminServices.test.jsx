// Pricing part 2: Admin → Services (FE-ADM-46..52; plan 2026-11-23, P2-I, P2-J).
import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_NOW, teionAdminServicesFixture } from '../support/fixtures/admin.js'
import { meFixture } from '../support/fixtures/me.js'
import { pinDate } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { renderApp } from '../support/renderApp.jsx'
import { API, apiCalls, server } from '../support/server.js'
import { setPhone, setWide } from '../support/viewport.js'

let list
beforeEach(() => {
  setTestSession({ user: { id: 'user_owner' } })
  list = teionAdminServicesFixture()
  server.use(
    http.get(`${API}/me`, () => HttpResponse.json(meFixture({ isOwner: true }))),
    http.get(`${API}/admin/services`, () => HttpResponse.json(list)),
  )
  setWide()
})
afterEach(() => vi.useRealTimers())

async function openServices(path = '/admin/services') {
  pinDate(ADMIN_NOW)
  const app = renderApp(path)
  await screen.findByRole('heading', { level: 1, name: 'Services' })
  await screen.findByRole('heading', { level: 2, name: 'Colour' })
  return app
}
const section = (name) => screen.getByRole('heading', { level: 2, name }).closest('section')
const rowOf = (name) => screen.getByRole('link', { name: new RegExp(`^${name}`) }).closest('li')

describe('FE-ADM-46: the list', () => {
  it('shows the groups in order, then the consultation and a closed Archived', async () => {
    setPhone()
    await openServices()
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(headings).toEqual(['Hair extensions', 'Colour', 'Relaxer', 'Keratin', 'Cutting', 'Pixie cut and relaxer', 'Weddings', 'Consultation'])
    expect(screen.queryByText('Other services')).toBeNull()
    expect(within(section('Colour')).getAllByRole('listitem')).toHaveLength(8)
    const archived = screen.getByText('Archived (2)').closest('details')
    expect(archived).not.toHaveAttribute('open')
  })

  it('each row reads its price, its time and at most one marker', async () => {
    await openServices()
    const roots = rowOf('Roots touch-up')
    expect(roots).toHaveTextContent('2–3 hours · From TTD 350')
    expect(roots).toHaveTextContent('Starts with a consultation')
    expect(rowOf('Keratin root touch-up')).toHaveTextContent('Hidden')
    expect(rowOf('Keratin root touch-up')).not.toHaveTextContent('Consultation recommended')
    expect(rowOf('Keratin, medium length')).toHaveTextContent('Consultation recommended')
    expect(rowOf('Balayage')).toHaveTextContent('4–6 hours · Price at consultation')
    expect(rowOf('Sew-in with leave-out').textContent).not.toMatch(/consultation|Hidden/)
    expect(within(section('Consultation')).getByRole('link', { name: /^Consultation/ }).closest('li')).toHaveTextContent('20 minutes · TTD 150')
  })

  it('says how many services there are; New service is the only primary', async () => {
    await openServices()
    expect(screen.getByText('24 services. Changes apply to new bookings.')).toBeInTheDocument()
    const primaries = document.querySelectorAll('.admin-main .adm-btn--primary')
    expect([...primaries].map((b) => b.textContent)).toEqual(['New service'])
    expect(screen.getByRole('link', { name: 'New service' })).toHaveAttribute('href', '/admin/services?new=1')
  })
})

describe('FE-ADM-47: a row opens its form', () => {
  it('links to its form in the URL', async () => {
    await openServices()
    expect(screen.getByRole('link', { name: /^Roots touch-up/ })).toHaveAttribute('href', '/admin/services?edit=svc-roots-touch-up')
  })
})

describe('FE-ADM-48: order, and the archive', () => {
  const moves = () => apiCalls.filter((c) => c.method === 'POST' && c.path.endsWith('/move'))

  it('Move up sends the direction and version, and the list reorders', async () => {
    server.use(
      http.post(`${API}/admin/services/:id/move`, () => {
        const rows = list.data
        const a = rows.findIndex((s) => s.id === 'svc-roots-touch-up')
        const b = rows.findIndex((s) => s.id === 'svc-colour-short')
        ;[rows[a].displayOrder, rows[b].displayOrder] = [rows[b].displayOrder, rows[a].displayOrder]
        list = { data: [...rows].sort((x, y) => x.displayOrder - y.displayOrder) }
        return HttpResponse.json(list.data.find((s) => s.id === 'svc-colour-short'))
      }),
    )
    const { user } = await openServices()
    await user.click(screen.getByRole('button', { name: 'Move Short hair colour up' }))
    await waitFor(() => expect(moves()).toHaveLength(1))
    expect(moves()[0].path).toBe('/api/v1/admin/services/svc-colour-short/move')
    expect(moves()[0].body).toEqual({ direction: 'up', version: 3 })
    await waitFor(() => {
      const names = within(section('Colour')).getAllByRole('link').map((a) => a.textContent)
      expect(names[0]).toMatch(/^Short hair colour/)
    })
  })

  it('the first row cannot move up, the last cannot move down', async () => {
    await openServices()
    expect(screen.getByRole('button', { name: 'Move Roots touch-up up' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Roots touch-up down' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Move Grey blending down' })).toBeDisabled()
    // A lone consultation has nothing to move past
    expect(screen.queryByRole('button', { name: /^Move Consultation/ })).toBeNull()
  })

  it('a refused move is announced', async () => {
    server.use(
      http.post(`${API}/admin/services/:id/move`, () =>
        HttpResponse.json({ error: { code: 'INVALID_STATE_TRANSITION', message: 'x', details: { reason: 'at_edge' } } }, { status: 409 }),
      ),
    )
    const { user } = await openServices()
    await user.click(screen.getByRole('button', { name: 'Move Short hair colour up' }))
    expect(await screen.findByText("It's already at the top of its group.")).toBeInTheDocument()
  })

  it('Archived opens to the old services, each with Restore', async () => {
    const { user } = await openServices()
    await user.click(screen.getByText('Archived (2)'))
    const archived = screen.getByText('Archived (2)').closest('details')
    expect(within(archived).getByRole('link', { name: /^Hair Styling/ })).toBeInTheDocument()
    expect(within(archived).getByRole('button', { name: 'Restore Makeup' })).toBeInTheDocument()
    await user.click(within(archived).getByRole('button', { name: 'Restore Makeup' }))
    await waitFor(() => expect(apiCalls.some((c) => c.method === 'POST' && c.path === '/api/v1/admin/services/svc-makeup/restore')).toBe(true))
  })
})

// ---- Task 5: the form ----
const dialog = () => screen.getByRole('dialog')
const inDialog = () => within(dialog())
const patches = () => apiCalls.filter((c) => c.method === 'PATCH' && c.path.startsWith('/api/v1/admin/services/'))
const creates = () => apiCalls.filter((c) => c.method === 'POST' && c.path === '/api/v1/admin/services')

// The server's PATCH, applied to the list (version + 1), so refetches show it
function acceptPatches() {
  server.use(
    http.patch(`${API}/admin/services/:id`, async ({ params, request }) => {
      const { version, ...fields } = await request.json()
      list = { data: list.data.map((s) => (s.id === params.id ? { ...s, ...fields, version: version + 1 } : s)) }
      return HttpResponse.json(list.data.find((s) => s.id === params.id))
    }),
  )
}

describe('FE-ADM-47: a save shows everywhere at once', () => {
  it('the list and then the Book sheet show the new price without a reload', async () => {
    acceptPatches()
    const { user, router } = await openServices('/admin/services?edit=svc-relaxer-root-touch-up')
    await inDialog().findByRole('heading', { name: 'Edit Relaxer root touch-up' })
    const amount = inDialog().getByRole('textbox', { name: 'Amount (TTD)' })
    await user.clear(amount)
    await user.type(amount, '450')
    await user.click(inDialog().getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(patches()[0].body).toEqual({ priceCents: 45000, version: 3 })
    expect(await screen.findByText('Saved Relaxer root touch-up.')).toBeInTheDocument()
    await waitFor(() => expect(rowOf('Relaxer root touch-up')).toHaveTextContent('2 hours · From TTD 450'))
    await router.navigate('/admin')
    await screen.findByRole('list', { name: 'The chair, in time order' })
    await user.click(screen.getByRole('button', { name: 'Book' }))
    const sheet = screen.getByRole('dialog', { name: 'Book an appointment' })
    await user.type(within(sheet).getByRole('combobox', { name: "Who's calling?" }), 'Ria')
    await user.click(await within(sheet).findByRole('option', { name: /^Ria Baptiste/ }))
    expect(await within(sheet).findByRole('checkbox', { name: /^Relaxer root touch-up · .*From TTD 450/ })).toBeInTheDocument()
  })
})

describe('FE-ADM-49: a new service', () => {
  it('every part has its legend; gaps show under their fields with focus on the first', async () => {
    const { user } = await openServices('/admin/services?new=1')
    await inDialog().findByRole('heading', { name: 'New service' })
    for (const legend of ['About', 'Price', 'Time', 'Booking', 'Hair questions']) expect(inDialog().getByRole('group', { name: legend })).toBeInTheDocument()
    await user.type(inDialog().getByRole('textbox', { name: 'Name' }), 'Silk press')
    await user.click(inDialog().getByRole('button', { name: 'Save' }))
    const group = inDialog().getByRole('combobox', { name: 'Group' })
    expect(group).toHaveFocus()
    expect(group).toHaveAccessibleDescription('Choose a group.')
    expect(inDialog().getByRole('textbox', { name: 'Amount (TTD)' })).toHaveAccessibleDescription('Enter an amount.')
    expect(creates()).toHaveLength(0)
  })

  it('"At consultation" hides the amount; the shortest time stops at the time held', async () => {
    const { user } = await openServices('/admin/services?new=1')
    await inDialog().findByRole('heading', { name: 'New service' })
    await user.click(inDialog().getByRole('radio', { name: 'At consultation' }))
    expect(inDialog().queryByRole('textbox', { name: 'Amount (TTD)' })).toBeNull()
    await user.selectOptions(inDialog().getByRole('combobox', { name: 'Time held' }), '2 hours')
    const shortest = within(inDialog().getByRole('combobox', { name: 'Shortest time' })).getAllByRole('option').map((o) => o.textContent)
    expect(shortest.at(-1)).toBe('2 hours')
  })

  it('creates with the full body, and a server 400 shows under its field', async () => {
    server.use(
      http.post(`${API}/admin/services`, () =>
        HttpResponse.json({ error: { code: 'VALIDATION_FAILED', message: 'x', details: { fields: [{ location: 'body', path: 'durationMinutes', message: 'too long' }] } } }, { status: 400 }),
      ),
    )
    const { user } = await openServices('/admin/services?new=1')
    await inDialog().findByRole('heading', { name: 'New service' })
    await user.type(inDialog().getByRole('textbox', { name: 'Name' }), 'Silk press')
    await user.selectOptions(inDialog().getByRole('combobox', { name: 'Group' }), 'Cutting')
    await user.type(inDialog().getByRole('textbox', { name: 'Amount (TTD)' }), '300')
    await user.click(inDialog().getByRole('checkbox', { name: 'Length' }))
    await user.click(inDialog().getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(creates()).toHaveLength(1))
    expect(creates()[0].body).toMatchObject({ kind: 'service', name: 'Silk press', group: 'cutting', priceType: 'from', priceCents: 30000, durationMinutes: 60, shortestMinutes: null, bufferAfterMinutes: 15, consultation: 'none', questions: ['length'], active: true })
    expect(await inDialog().findByText('With the gap, this must fit your longest opening.')).toBeInTheDocument()
    expect(inDialog().getByRole('combobox', { name: 'Time held' })).toHaveAccessibleDescription('With the gap, this must fit your longest opening.')
  })
})

describe('FE-ADM-50: two tabs', () => {
  it('a stale save keeps what was typed and offers Reload, which refills the form', async () => {
    server.use(http.patch(`${API}/admin/services/:id`, () => HttpResponse.json({ error: { code: 'VERSION_CONFLICT', message: 'x' } }, { status: 409 })))
    const { user } = await openServices('/admin/services?edit=svc-cut-short')
    await inDialog().findByRole('heading', { name: 'Edit Short cut and style' })
    const name = inDialog().getByRole('textbox', { name: 'Name' })
    await user.clear(name)
    await user.type(name, 'Short cut')
    await user.click(inDialog().getByRole('button', { name: 'Save' }))
    expect(await inDialog().findByText('Someone changed this service in another tab or device. Reload to see their version.')).toBeInTheDocument()
    expect(name).toHaveValue('Short cut')
    list = { data: list.data.map((s) => (s.id === 'svc-cut-short' ? { ...s, name: 'Cut and style', version: 4 } : s)) }
    await user.click(inDialog().getByRole('button', { name: 'Reload' }))
    await waitFor(() => expect(inDialog().getByRole('textbox', { name: 'Name' })).toHaveValue('Cut and style'))
    expect(inDialog().queryByText(/another tab/)).toBeNull()
  })
})

describe('FE-ADM-51: the consultation, archive and delete', () => {
  it("the consultation's form has no group, booking level, questions or Archive", async () => {
    await openServices('/admin/services?edit=svc-consultation')
    await inDialog().findByRole('heading', { name: 'Edit Consultation' })
    expect(inDialog().queryByRole('combobox', { name: 'Group' })).toBeNull()
    expect(inDialog().queryByRole('group', { name: 'Booking' })).toBeNull()
    expect(inDialog().queryByRole('group', { name: 'Hair questions' })).toBeNull()
    expect(inDialog().queryByRole('radio', { name: 'At consultation' })).toBeNull()
    expect(inDialog().queryByRole('button', { name: 'Archive' })).toBeNull()
    expect(inDialog().getByRole('combobox', { name: 'Time held' })).toHaveDisplayValue('20 minutes')
  })

  it('Archive asks first, then archives, closes and says so', async () => {
    server.use(http.post(`${API}/admin/services/:id/archive`, ({ params }) => HttpResponse.json({ ...list.data.find((s) => s.id === params.id), active: false, archivedAt: ADMIN_NOW.toISOString() })))
    const { user } = await openServices('/admin/services?edit=svc-cut-short')
    await inDialog().findByRole('heading', { name: 'Edit Short cut and style' })
    await user.click(inDialog().getByRole('button', { name: 'Archive' }))
    expect(inDialog().getByText('Archive Short cut and style? It stops showing to clients; booked appointments keep it.')).toBeInTheDocument()
    await user.click(inDialog().getByRole('button', { name: 'Yes, archive' }))
    await waitFor(() => expect(apiCalls.some((c) => c.method === 'POST' && c.path === '/api/v1/admin/services/svc-cut-short/archive')).toBe(true))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(await screen.findByText('Short cut and style archived. It no longer shows to clients.')).toBeInTheDocument()
  })

  it('an archived service offers Restore and Delete; a service in use says so', async () => {
    server.use(
      http.delete(`${API}/admin/services/:id`, () =>
        HttpResponse.json({ error: { code: 'SERVICE_IN_USE', message: 'x', details: { upcomingAppointments: 1, waitingStandby: 0, activeHolds: 0 } } }, { status: 409 }),
      ),
    )
    const { user } = await openServices('/admin/services?edit=svc-makeup')
    await inDialog().findByRole('heading', { name: 'Edit Makeup' })
    expect(inDialog().getByRole('button', { name: 'Restore' })).toBeInTheDocument()
    expect(inDialog().queryByRole('button', { name: 'Archive' })).toBeNull()
    await user.click(inDialog().getByRole('button', { name: 'Delete' }))
    await user.click(inDialog().getByRole('button', { name: 'Yes, delete' }))
    expect(await inDialog().findByText('Makeup is still booked, on standby or held. Archive it instead.')).toBeInTheDocument()
  })
})

describe('FE-ADM-52: on a phone', () => {
  it('Save and Cancel sit in the footer outside the scrolling form', async () => {
    setPhone()
    await openServices('/admin/services?edit=svc-roots-touch-up')
    await inDialog().findByRole('heading', { name: 'Edit Roots touch-up' })
    const foot = inDialog().getByRole('button', { name: 'Save' }).closest('.svc-dialog-foot')
    expect(foot).not.toBeNull()
    expect(foot.closest('.svc-form')).toBeNull()
    expect(inDialog().getByRole('button', { name: 'Cancel' }).closest('.svc-dialog-foot')).toBe(foot)
  })
})
