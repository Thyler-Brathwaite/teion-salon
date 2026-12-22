// F7b Task 7: the Clients list and the client page (FE-ADM-08, FE-ADM-04, FE-ADM-37; F7B-M, F7B-N).
import { act, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_NOW, CLIENTS, clientDetailFixture, clientsFor, summaryFixture } from '../support/fixtures/admin.js'
import { meFixture } from '../support/fixtures/me.js'
import { pinDate } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { renderApp } from '../support/renderApp.jsx'
import { API, apiCalls, server } from '../support/server.js'
import { setPhone, setWide } from '../support/viewport.js'

const asOwner = () => {
  setTestSession({ user: { id: 'user_owner' } })
  server.use(http.get(`${API}/me`, () => HttpResponse.json(meFixture({ isOwner: true }))))
}
const gets = (path) => apiCalls.filter((c) => c.method === 'GET' && c.path === `/api/v1${path}`)
const posted = (path) => apiCalls.find((c) => c.method !== 'GET' && c.path === `/api/v1${path}`)
const list = () => screen.getByRole('list', { name: 'Clients' })
const rows = () => within(list()).getAllByRole('listitem')

beforeEach(() => {
  asOwner()
  setWide()
})
afterEach(() => vi.useRealTimers())

async function openClients(path = '/admin/clients') {
  pinDate(ADMIN_NOW)
  const app = renderApp(path)
  await screen.findByRole('heading', { level: 1, name: 'Clients' })
  return app
}

async function openClient(id = 'client-ria') {
  pinDate(ADMIN_NOW)
  const app = renderApp(`/admin/clients/${id}`)
  const c = Object.values(CLIENTS).find((x) => x.id === id)
  await screen.findByRole('heading', { level: 1, name: `${c.firstName} ${c.lastName}` })
  return app
}

describe('FE-ADM-08: the Clients list', () => {
  it('opens on Waiting for approval when anyone waits, asking only for pending clients', async () => {
    await openClients()
    expect(await screen.findByRole('tab', { name: 'Waiting for approval (1)' })).toHaveAttribute('aria-selected', 'true')
    await waitFor(() => expect(rows()).toHaveLength(1))
    expect(rows()[0]).toHaveTextContent('Tara Singh')
    expect(rows()[0]).toHaveTextContent('Website')
    expect(gets('/admin/clients').at(-1).query).toMatchObject({ status: 'pending' })
  })

  it('opens on All when nobody waits', async () => {
    server.use(http.get(`${API}/admin/summary`, () => HttpResponse.json(summaryFixture({ applicationsWaiting: 0 }))))
    await openClients()
    expect(await screen.findByRole('tab', { name: 'All' })).toHaveAttribute('aria-selected', 'true')
  })

  it('All: status, tier and search are in the URL and sent to the server exactly', async () => {
    const { router, user } = await openClients('/admin/clients?tab=all')
    await waitFor(() => expect(rows().length).toBe(5))
    await user.selectOptions(screen.getByLabelText('Status'), 'approved')
    await user.selectOptions(screen.getByLabelText('Tier'), 'new')
    await user.type(screen.getByLabelText('Search'), '  Sha ')
    await waitFor(() => expect(router.state.location.search).toContain('q=Sha'))
    expect(router.state.location.search).toContain('status=approved')
    expect(router.state.location.search).toContain('tier=new')
    await waitFor(() => expect(gets('/admin/clients').at(-1).query).toEqual({ status: 'approved', tier: 'new', q: 'Sha', limit: '20' }))
  })

  it('Load more asks for the next page by the cursor; a filter change starts again', async () => {
    server.use(
      http.get(`${API}/admin/clients`, ({ request }) => {
        const q = new URL(request.url).searchParams
        const all = clientsFor(q).data
        return HttpResponse.json(q.get('cursor') ? { data: all.slice(2), nextCursor: null } : { data: all.slice(0, 2), nextCursor: 'c2' })
      }),
    )
    const { user } = await openClients('/admin/clients?tab=all')
    await waitFor(() => expect(rows()).toHaveLength(2))
    await user.click(screen.getByRole('button', { name: 'Load more' }))
    await waitFor(() => expect(rows()).toHaveLength(5))
    expect(gets('/admin/clients').at(-1).query.cursor).toBe('c2')
    await user.selectOptions(screen.getByLabelText('Status'), 'approved')
    await waitFor(() => expect(gets('/admin/clients').at(-1).query.cursor).toBeUndefined())
  })

  it('FE-ADM-04: Approve on a waiting row sends approve and says so', async () => {
    const { user } = await openClients()
    await waitFor(() => expect(rows()).toHaveLength(1))
    await user.click(within(rows()[0]).getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(posted('/admin/clients/client-tara/approve')).toBeTruthy())
    expect(await screen.findByText('Approved Tara Singh')).toBeInTheDocument()
  })

  it('Reject asks first, with an optional private reason', async () => {
    const { user } = await openClients()
    await waitFor(() => expect(rows()).toHaveLength(1))
    await user.click(within(rows()[0]).getByRole('button', { name: 'Reject' }))
    const dialog = await screen.findByRole('dialog', { name: 'Reject Tara Singh?' })
    await user.type(within(dialog).getByLabelText('Private reason (optional)'), 'Not taking new clients')
    await user.click(within(dialog).getByRole('button', { name: 'Reject' }))
    await waitFor(() => expect(posted('/admin/clients/client-tara/reject')?.body).toEqual({ reason: 'Not taking new clients' }))
  })

  it('a row opens the client page; from 1024 px it opens beside the list', async () => {
    const { user } = await openClients('/admin/clients?tab=all')
    await waitFor(() => expect(rows().length).toBe(5))
    await user.click(within(list()).getByRole('link', { name: 'Ria Baptiste' }))
    expect(await screen.findByRole('dialog', { name: 'Ria Baptiste' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Clients' })).toBeInTheDocument()
  })
})

describe('FE-ADM-37: the client page', () => {
  it('shows details, status and tier in words, and a direct visit is a full page', async () => {
    await openClient('client-ria')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByText('ria@example.com')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Call 868/ })).toHaveAttribute('href', 'tel:+18685550123')
    expect(screen.getByText('Approved')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Returning' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('Edit details saves with the version; a conflict keeps the typing and offers Reload', async () => {
    const { user } = await openClient('client-dana')
    await user.click(screen.getByRole('button', { name: 'Edit details' }))
    await user.type(screen.getByLabelText('Email'), 'dana@example.com')
    await user.click(screen.getByRole('button', { name: 'Save details' }))
    await waitFor(() => expect(posted('/admin/clients/client-dana')?.body).toEqual({ firstName: 'Dana', lastName: 'Ali', phone: '+18685550190', email: 'dana@example.com', version: 1 }))

    server.use(http.patch(`${API}/admin/clients/:id`, () => HttpResponse.json({ error: { code: 'VERSION_CONFLICT' } }, { status: 409 })))
    await user.click(await screen.findByRole('button', { name: 'Edit details' }))
    await user.clear(screen.getByLabelText('Last name'))
    await user.type(screen.getByLabelText('Last name'), 'Ali-Khan')
    await user.click(screen.getByRole('button', { name: 'Save details' }))
    expect(await screen.findByText('Changed elsewhere. Reload to see the latest.')).toBeInTheDocument()
    expect(screen.getByLabelText('Last name')).toHaveValue('Ali-Khan')
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument()
  })

  it('Suspend needs a reason and lists the appointments that stay booked', async () => {
    const { user } = await openClient('client-ria')
    await user.click(screen.getByRole('button', { name: 'Suspend' }))
    const dialog = await screen.findByRole('dialog', { name: 'Suspend Ria Baptiste?' })
    await user.click(within(dialog).getByRole('button', { name: 'Suspend' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Give a reason.')
    await user.type(within(dialog).getByLabelText('Reason'), 'Missed three')
    await user.click(within(dialog).getByRole('button', { name: 'Suspend' }))
    await waitFor(() => expect(posted('/admin/clients/client-ria/status')?.body).toEqual({ status: 'suspended', reason: 'Missed three' }))
    const kept = await screen.findByRole('region', { name: 'Still booked' })
    expect(within(kept).getByRole('link', { name: /Wed 4 Nov, 1:30 PM/ })).toHaveAttribute('href', '/admin/appointments/appt-ria')
  })

  it('a suspended client can be reinstated, with a reason', async () => {
    server.use(http.get(`${API}/admin/clients/:id`, ({ params: p }) => HttpResponse.json(clientDetailFixture(p.id, { status: 'suspended' }))))
    const { user } = await openClient('client-ria')
    await user.click(screen.getByRole('button', { name: 'Reinstate' }))
    const dialog = await screen.findByRole('dialog', { name: 'Reinstate Ria Baptiste?' })
    await user.type(within(dialog).getByLabelText('Reason'), 'Paid up')
    await user.click(within(dialog).getByRole('button', { name: 'Reinstate' }))
    await waitFor(() => expect(posted('/admin/clients/client-ria/status')?.body).toEqual({ status: 'approved', reason: 'Paid up' }))
  })

  it('a pending client can be approved or rejected from the page', async () => {
    const { user } = await openClient('client-tara')
    await user.click(screen.getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(posted('/admin/clients/client-tara/approve')).toBeTruthy())
  })

  it('tier: New or Returning', async () => {
    const { user } = await openClient('client-dana')
    await user.click(screen.getByRole('button', { name: 'Returning' }))
    await waitFor(() => expect(posted('/admin/clients/client-dana/tier')?.body).toEqual({ tier: 'returning' }))
  })

  it('owner notes save with the version', async () => {
    const { user } = await openClient('client-ria')
    await user.type(screen.getByLabelText('Your notes'), 'Prefers mornings')
    await user.click(screen.getByRole('button', { name: 'Save notes' }))
    await waitFor(() => expect(posted('/admin/clients/client-ria')?.body).toEqual({ ownerNotes: 'Prefers mornings', version: 1 }))
  })

  it('a possible walk-in match can be linked after a confirm; a refusal is said', async () => {
    server.use(http.get(`${API}/admin/clients/:id`, ({ params: p }) => HttpResponse.json({ ...clientDetailFixture(p.id), possibleMatches: [CLIENTS.dana] })))
    const { user } = await openClient('client-ria')
    const matches = screen.getByRole('region', { name: 'Possible walk-in record' })
    expect(matches).toHaveTextContent('Dana Ali')
    await user.click(within(matches).getByRole('button', { name: 'Link Dana Ali' }))
    const dialog = await screen.findByRole('dialog', { name: 'Link Dana Ali into Ria Baptiste?' })
    expect(dialog).toHaveTextContent("can't be undone")
    server.use(http.post(`${API}/admin/clients/:id/link`, () => HttpResponse.json({ error: { code: 'INVALID_STATE_TRANSITION' } }, { status: 409 })))
    await user.click(within(dialog).getByRole('button', { name: 'Link' }))
    await waitFor(() => expect(posted('/admin/clients/client-ria/link')?.body).toEqual({ fromClientId: 'client-dana' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('This item has already changed. Showing the latest.')
  })

  it('history: Upcoming and Past', async () => {
    const { user } = await openClient('client-keisha')
    const history = screen.getByRole('region', { name: 'History' })
    expect(await within(history).findByRole('link', { name: /Thu 5 Nov, 10:00 AM/ })).toHaveAttribute('href', '/admin/appointments/appt-keisha-thu')
    await user.click(within(history).getByRole('tab', { name: 'Past' }))
    expect(await within(history).findByRole('link', { name: /Mon 2 Nov, 2:00 PM/ })).toBeInTheDocument()
    expect(gets('/admin/clients/client-keisha/appointments').map((c) => c.query.scope)).toEqual(['upcoming', 'past'])
  })

  it('Book opens the sheet with the client filled in', async () => {
    const { user } = await openClient('client-ria')
    await user.click(screen.getByRole('button', { name: 'Book for Ria' }))
    const sheet = await screen.findByRole('dialog', { name: 'Book an appointment' })
    expect(within(sheet).getByText('Ria Baptiste')).toBeInTheDocument()
    expect(within(sheet).getByRole('group', { name: 'Services (up to 4)' })).toBeInTheDocument()
  })

  it('on a phone the client page is a full page', async () => {
    setPhone()
    const { user } = await openClients('/admin/clients?tab=all')
    await waitFor(() => expect(rows().length).toBe(5))
    await user.click(within(list()).getByRole('link', { name: 'Ria Baptiste' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Ria Baptiste' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

// Follow-up B (BE-B): opening Clients always asks the server, keeping the old list on screen meanwhile
describe('FE-ADM-56: Clients loads fresh when opened', () => {
  it('a second visit within 30 s asks again and shows the new list, the old one staying meanwhile', async () => {
    const { router } = await openClients('/admin/clients?tab=all')
    await waitFor(() => expect(rows().length).toBeGreaterThan(1))
    const count = rows().length
    await act(() => router.navigate('/admin'))
    await screen.findByRole('heading', { level: 1, name: /^Today/ })
    let release
    const gate = new Promise((r) => (release = r))
    server.use(
      http.get(`${API}/admin/clients`, async ({ request }) => {
        await gate
        const body = clientsFor(new URL(request.url).searchParams)
        return HttpResponse.json({ ...body, data: body.data.slice(0, 1) })
      }),
    )
    const before = gets('/admin/clients').length
    await act(() => router.navigate('/admin/clients?tab=all'))
    await waitFor(() => expect(gets('/admin/clients').length).toBe(before + 1))
    expect(rows()).toHaveLength(count)
    release()
    await waitFor(() => expect(rows()).toHaveLength(1))
  })

  it('switching back to a tab asks again', async () => {
    const { user } = await openClients('/admin/clients?tab=all')
    await waitFor(() => expect(rows().length).toBeGreaterThan(1))
    await user.click(screen.getByRole('tab', { name: /Waiting for approval/ }))
    await waitFor(() => expect(rows()).toHaveLength(1))
    const before = gets('/admin/clients').filter((c) => !c.query.status).length
    await user.click(screen.getByRole('tab', { name: 'All' }))
    await waitFor(() => expect(gets('/admin/clients').filter((c) => !c.query.status).length).toBe(before + 1))
  })
})

// The regulars' link (01 §3.58)
describe("FE-ADM-70: who joined with Teion's link", () => {
  const joined = (c) => ({ ...c, joinedByLinkAt: '2026-11-04T13:00:00.000Z' })

  it('the list says so in place of Website; everyone else is unchanged', async () => {
    server.use(http.get(`${API}/admin/clients`, () => HttpResponse.json({ data: [joined(CLIENTS.ria), CLIENTS.keisha], nextCursor: null })))
    await openClients('/admin/clients?tab=all')
    await waitFor(() => expect(rows()).toHaveLength(2))
    expect(rows()[0]).toHaveTextContent('Joined with your link')
    expect(rows()[0]).not.toHaveTextContent('Website')
    expect(rows()[1]).toHaveTextContent('Website')
    expect(rows()[1]).not.toHaveTextContent('Joined with your link')
  })

  it('so does their own page', async () => {
    server.use(http.get(`${API}/admin/clients/:id`, () => HttpResponse.json({ client: joined(CLIENTS.ria), possibleMatches: [] })))
    await openClient('client-ria')
    expect(screen.getByText(/Returning · Joined with your link/)).toBeVisible()
  })
})
