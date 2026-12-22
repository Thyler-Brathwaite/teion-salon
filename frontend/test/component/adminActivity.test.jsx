// F7c part 1, Task 7: the Activity page (FE-ADM-24, 40; plan 2026-11-11, F7C1-J, F7C1-K).
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_NOW, activityFor } from '../support/fixtures/admin.js'
import { meFixture } from '../support/fixtures/me.js'
import { pinDate } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { renderApp } from '../support/renderApp.jsx'
import { API, apiCalls, server } from '../support/server.js'
import { setWide } from '../support/viewport.js'

beforeEach(() => {
  setTestSession({ user: { id: 'user_owner' } })
  server.use(http.get(`${API}/me`, () => HttpResponse.json(meFixture({ isOwner: true }))))
  setWide()
})
afterEach(() => vi.useRealTimers())

const audits = () => apiCalls.filter((c) => c.method === 'GET' && c.path === '/api/v1/admin/audit')
const rowsIn = (name) => within(screen.getByRole('region', { name })).getAllByRole('listitem')
const rowWith = (text) => screen.getAllByRole('listitem').find((li) => li.textContent.includes(text))

async function openActivity(path = '/admin/activity') {
  pinDate(ADMIN_NOW)
  const app = renderApp(path)
  await screen.findByRole('heading', { level: 1, name: 'Activity' })
  return app
}

describe('FE-ADM-24: Activity filters', () => {
  it('What, From and To are in the address and are sent exactly; a change starts from the first page', async () => {
    const { user, router } = await openActivity()
    await screen.findByRole('region', { name: 'Today' })
    expect(audits()[0].query).toEqual({ limit: '50' })
    await user.selectOptions(screen.getByRole('combobox', { name: 'What' }), 'Closures')
    await waitFor(() => expect(router.state.location.search).toBe('?type=closure'))
    await waitFor(() => expect(audits().at(-1).query).toEqual({ entityType: 'closure', limit: '50' }))
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-03' } })
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-03' } })
    await waitFor(() => expect(audits().at(-1).query).toEqual({ entityType: 'closure', from: '2026-11-03', to: '2026-11-03', limit: '50' }))
    expect(new URLSearchParams(router.state.location.search).get('from')).toBe('2026-11-03')
  })

  it('a direct visit with filters asks for them', async () => {
    await openActivity('/admin/activity?type=client&from=2026-11-04')
    await screen.findByRole('region', { name: 'Today' })
    expect(audits()[0].query).toEqual({ entityType: 'client', from: '2026-11-04', limit: '50' })
    expect(screen.getByRole('combobox', { name: 'What' })).toHaveDisplayValue('Clients')
  })

  it('Load more sends the cursor and adds the next page', async () => {
    server.use(
      http.get(`${API}/admin/audit`, ({ request }) => {
        const q = new URL(request.url).searchParams
        q.set('limit', '5')
        return HttpResponse.json(activityFor(q))
      }),
    )
    const { user } = await openActivity()
    await screen.findByRole('region', { name: 'Today' })
    expect(screen.queryByRole('region', { name: 'Tue 3 Nov' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByRole('region', { name: 'Tue 3 Nov' })).toBeVisible()
    expect(audits().at(-1).query).toEqual({ limit: '50', cursor: '5' })
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
  })

  it('nothing in the dates says so', async () => {
    await openActivity('/admin/activity?from=2026-10-01&to=2026-10-02')
    expect(await screen.findByText('Nothing happened in these dates.')).toBeVisible()
  })
})

describe('FE-ADM-40: Activity rows', () => {
  it('40a: grouped by day, newest first; each row has its time, sentence, subject and who', async () => {
    await openActivity()
    const today = await screen.findByRole('region', { name: 'Today' })
    const rows = within(today).getAllByRole('listitem')
    expect(rows).toHaveLength(5)
    expect(rows[0]).toHaveTextContent('10:10 AM')
    expect(rows[0]).toHaveTextContent('Cancelled an appointment')
    expect(rows[0]).toHaveTextContent('Dana A. · Sat 7 Nov, 11:00 AM · Hair Styling')
    expect(rows[0]).toHaveTextContent('You')
    expect(rows[3]).toHaveTextContent('Booked an appointment')
    expect(rows[3]).toHaveTextContent('The client')
    expect(rows[4]).toHaveTextContent('Automatic')
    expect(rowsIn('Tue 3 Nov').map((r) => r.querySelector('.activity-what').textContent)).toEqual([
      'Closed the salon',
      'Changed the opening hours',
      'Held a time',
      'Added a new-client window',
    ])
    expect(rowWith('Held a time')).toHaveTextContent('Thu 5 Nov, 2:00 PM · Hair Styling')
  })

  it('40b: appointment and client rows link to their pages; a closure or window reads its days from the changes', async () => {
    await openActivity()
    await screen.findByRole('region', { name: 'Today' })
    expect(within(rowWith('Cancelled an appointment')).getByRole('link')).toHaveAttribute('href', '/admin/appointments/appt-dana-sat')
    expect(within(rowWith('Approved a client')).getByRole('link', { name: 'Shani P.' })).toHaveAttribute('href', '/admin/clients/client-shani')
    expect(rowWith('Closed the salon')).toHaveTextContent('Thu 5 Nov · 3:30 PM – 5:00 PM')
    expect(within(rowWith('Closed the salon')).queryByRole('link')).toBeNull()
    expect(rowWith('Added a new-client window')).toHaveTextContent('Mon 2 Nov – Sun 15 Nov')
  })

  it('40c: Details shows simple changes as before → after, and only the field names for the rest', async () => {
    const { user } = await openActivity()
    await screen.findByRole('region', { name: 'Today' })
    const cancel = rowWith('Cancelled an appointment')
    expect(cancel).not.toHaveTextContent('confirmed')
    await user.click(within(cancel).getByRole('button', { name: 'Details' }))
    expect(cancel).toHaveTextContent('Status: confirmed → cancelled')
    expect(cancel).toHaveTextContent('Request req-act-9')
    const update = rowWith('Changed client details')
    await user.click(within(update).getByRole('button', { name: 'Details' }))
    expect(update).toHaveTextContent('Changed: email, phone')
  })

  it('40d: an action with no sentence reads as its item changed, never the code; no request id outside Details', async () => {
    await openActivity()
    await screen.findByRole('region', { name: 'Today' })
    const expired = rowWith('Automatic')
    expect(expired).toHaveTextContent('Standby entry changed')
    expect(document.body).not.toHaveTextContent('standby.expired')
    expect(document.body).not.toHaveTextContent('req-act')
  })
})

// Small fixes (2026-12-07): settings and service changes in words (FE-ADM-63e)
describe('FE-ADM-63: changes in words', () => {
  it('63e: booking-settings and service Details never show the field codes', async () => {
    const row = (id, action, entityType, changes, subject = null) => ({
      id, at: '2026-11-04T13:00:00.000Z', actor: { type: 'owner' }, action, entityType, entityId: null, changes, requestId: `req-${id}`, subject,
    })
    server.use(
      http.get(`${API}/admin/audit`, () =>
        HttpResponse.json({
          data: [
            row('s-1', 'settings.updated', 'settings', { remindersEnabled: [true, false], minNoticeMinutes: [720, 1440] }),
            row('s-2', 'service.updated', 'service', { priceCents: [25000, 30000] }, { serviceName: 'Keratin' }),
          ],
          nextCursor: null,
        }),
      ),
    )
    const { user } = await openActivity()
    const settings = await waitFor(() => rowWith('Changed the booking settings'))
    await user.click(within(settings).getByRole('button', { name: 'Details' }))
    expect(settings).toHaveTextContent('Reminders: On → Off')
    expect(settings).toHaveTextContent('Minimum notice: 12 hours → 24 hours')
    const service = rowWith('Changed a service')
    await user.click(within(service).getByRole('button', { name: 'Details' }))
    expect(service).toHaveTextContent('Price: TTD 250 → TTD 300')
    expect(document.body).not.toHaveTextContent(/remindersEnabled|minNoticeMinutes|priceCents/)
  })
})

// Known issues (2026-12-07): every action the server writes has a sentence (FE-ADM-64d)
describe('FE-ADM-64: sentences', () => {
  it('64d: holidays kept open, services moved and restored, standby removed by a closure', async () => {
    const row = (id, action, entityType) => ({ id, at: '2026-11-04T13:00:00.000Z', actor: { type: 'owner' }, action, entityType, entityId: null, changes: {}, requestId: `req-${id}`, subject: null })
    server.use(
      http.get(`${API}/admin/audit`, () =>
        HttpResponse.json({
          data: [row('h', 'holiday.keep_open', 'settings'), row('m', 'service.moved', 'service'), row('r', 'service.restored', 'service'), row('c', 'standby.closure_remove', 'standby')],
          nextCursor: null,
        }),
      ),
    )
    await openActivity()
    await waitFor(() => expect(screen.getByText('Kept a public holiday open')).toBeInTheDocument())
    for (const sentence of ['Moved a service', 'Restored a service', 'Removed from standby by a closure']) expect(screen.getByText(sentence)).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent(/Booking settings changed|Service changed|Standby entry changed/)
  })
})

// The regulars' link (01 §3.58)
describe("FE-ADM-71: the regulars' link in Activity", () => {
  it('has a sentence for each action and its own filter, and shows no field codes', async () => {
    const row = (id, action, entityType, changes) => ({ id, at: '2026-11-04T13:00:00.000Z', actor: { type: 'owner' }, action, entityType, entityId: null, changes, requestId: `req-${id}`, subject: null })
    const until = '2026-12-04T14:30:00.000Z'
    server.use(
      http.get(`${API}/admin/audit`, () =>
        HttpResponse.json({
          data: [
            row('a', 'regulars_link.make', 'regulars_link', { expiresAt: [null, until] }),
            row('b', 'regulars_link.replace', 'regulars_link', { expiresAt: [until, until] }),
            row('c', 'regulars_link.on', 'regulars_link', { expiresAt: [until, until] }),
            row('d', 'regulars_link.off', 'regulars_link', { on: [true, false] }),
            row('e', 'client.join', 'client', { status: [null, 'approved'] }),
          ],
          nextCursor: null,
        }),
      ),
    )
    const { user } = await openActivity()
    for (const sentence of ['Made the link for regulars', 'Made a new link for regulars', 'Turned on the link for regulars', 'Turned off the link for regulars', 'Joined with your link']) {
      expect(await screen.findByText(sentence)).toBeInTheDocument()
    }
    expect(document.body).not.toHaveTextContent(/expiresAt|regulars_link/)
    await user.selectOptions(screen.getByRole('combobox', { name: 'What' }), 'Link for regulars')
    await waitFor(() => expect(audits().at(-1).query).toMatchObject({ entityType: 'regulars_link' }))
  })
})
