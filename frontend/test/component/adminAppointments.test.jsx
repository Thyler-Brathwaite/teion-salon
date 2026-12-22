// F7a Task 5: appointments list and detail (FE-ADM-05, 07, 14, 15, 16; F7A-K, F7A-L).
import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_NOW, APPTS, TOMORROW, adminAppointmentsFor, at } from '../support/fixtures/admin.js'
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
const listCalls = () => apiCalls.filter((c) => c.path === '/api/v1/admin/appointments' && c.query.sort !== 'start_asc')
const allSection = () => screen.getByRole('region', { name: 'All appointments' })
const ALLOWED = ['from', 'to', 'status', 'serviceId', 'q', 'sort', 'limit', 'cursor']

beforeEach(() => {
  asOwner()
  setWide()
  pinDate(ADMIN_NOW)
})
afterEach(() => vi.useRealTimers())

async function openList(path = '/admin/appointments') {
  const app = renderApp(path)
  await screen.findByRole('heading', { level: 1, name: 'Appointments' })
  await waitFor(() => expect(within(allSection()).getAllByRole('row').length).toBeGreaterThan(1))
  return app
}

describe('the list (F7A-K)', () => {
  it('a Today section in time order above All appointments', async () => {
    await openList()
    const today = screen.getByRole('region', { name: 'Today' })
    expect(within(today).getAllByRole('link').map((a) => a.textContent)).toEqual([expect.stringContaining('Shani Persad'), expect.stringContaining('Ria Baptiste')])
    expect(today.compareDocumentPosition(allSection()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('from 1024 px a table: time, client, service, status and source in words', async () => {
    await openList()
    const table = within(allSection()).getByRole('table')
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Time', 'Client', 'Service', 'Status', 'Source'])
    const ria = within(table).getByRole('row', { name: /Ria Baptiste/ })
    expect(within(ria).getAllByRole('cell').map((c) => c.textContent)).toEqual(['Wed 4 Nov, 1:30 PM', 'Ria Baptiste', 'Hair Color', 'Confirmed', 'Booked by you'])
    expect(within(ria).getByRole('link', { name: 'Ria Baptiste' })).toHaveAttribute('href', '/admin/appointments/appt-ria')
  })

  it('on a phone, two-line rows', async () => {
    setPhone()
    renderApp('/admin/appointments')
    await screen.findByRole('heading', { level: 1, name: 'Appointments' })
    const rows = await within(allSection()).findAllByRole('listitem')
    expect(within(allSection()).queryByRole('table')).not.toBeInTheDocument()
    expect(rows[0]).toHaveTextContent('Keisha Mohammed · Hair Care')
  })

  it('FE-ADM-05: filters go in the URL and the request names exactly them', async () => {
    const { router, user } = await openList()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'confirmed')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Service' }), 'svc-hair-color')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sort' }), 'booked_desc')
    await user.click(screen.getByRole('button', { name: 'This week' }))
    await user.type(screen.getByRole('searchbox', { name: 'Search clients' }), ' Ria ')
    await waitFor(() => expect(listCalls().at(-1).query.q).toBe('Ria'))
    const q = listCalls().at(-1).query
    expect(q).toMatchObject({ status: 'confirmed', serviceId: 'svc-hair-color', sort: 'booked_desc', from: '2026-11-02', to: '2026-11-08', q: 'Ria' })
    for (const k of Object.keys(q)) expect(ALLOWED).toContain(k)
    const url = new URLSearchParams(router.state.location.search)
    expect(Object.fromEntries(url)).toEqual({ status: 'confirmed', serviceId: 'svc-hair-color', sort: 'booked_desc', when: 'week', q: 'Ria' })
  })

  it('FE-ADM-05: presets are salon-local days', async () => {
    const { user } = await openList()
    await user.click(screen.getByRole('button', { name: 'Today' }))
    await waitFor(() => expect(listCalls().at(-1).query).toMatchObject({ from: '2026-11-04', to: '2026-11-04' }))
    await user.click(screen.getByRole('button', { name: 'Next 7 days' }))
    await waitFor(() => expect(listCalls().at(-1).query).toMatchObject({ from: '2026-11-04', to: '2026-11-10' }))
    await user.click(screen.getByRole('button', { name: 'Custom' }))
    await user.type(screen.getByLabelText('From'), '2026-11-01')
    await user.type(screen.getByLabelText('To'), '2026-11-03')
    await waitFor(() => expect(listCalls().at(-1).query).toMatchObject({ from: '2026-11-01', to: '2026-11-03' }))
  })

  it('FE-ADM-07: Load more uses the cursor; a filter change starts again', async () => {
    server.use(
      http.get(`${API}/admin/appointments`, ({ request }) => {
        const p = new URL(request.url).searchParams
        if (p.get('sort') === 'start_asc') return HttpResponse.json(adminAppointmentsFor(p))
        if (p.get('cursor') === 'c2') return HttpResponse.json({ data: [APPTS.keishaMonday()], nextCursor: null })
        return HttpResponse.json({ data: [APPTS.keishaTomorrow(), APPTS.ria()], nextCursor: 'c2' })
      }),
    )
    const { user } = await openList()
    await user.click(screen.getByRole('button', { name: 'Load more' }))
    await waitFor(() => expect(listCalls().at(-1).query.cursor).toBe('c2'))
    expect(await within(allSection()).findByRole('row', { name: /Keisha Mohammed.*Hair Styling/ })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'cancelled')
    await waitFor(() => expect(listCalls().at(-1).query.status).toBe('cancelled'))
    expect(listCalls().at(-1).query.cursor).toBeUndefined()
  })
})

describe('the detail (F7A-L)', () => {
  async function openDetail(id = 'appt-ria') {
    const app = renderApp(`/admin/appointments/${id}`)
    await screen.findByRole('heading', { level: 1 })
    return app
  }

  it('a direct visit shows it full-page: client, service, time, status, source, notes', async () => {
    await openDetail()
    expect(screen.getByRole('heading', { level: 1, name: 'Ria Baptiste · Hair Color' })).toBeVisible()
    expect(screen.getByText('Wed 4 Nov, 1:30 PM – 3:30 PM · Trinidad time')).toBeVisible()
    expect(screen.getByText('Confirmed')).toBeVisible()
    expect(screen.getByText('Booked by you')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Call 868-555-0123' })).toHaveAttribute('href', 'tel:+18685550123')
    expect(screen.getByRole('link', { name: 'ria@example.com' })).toHaveAttribute('href', 'mailto:ria@example.com')
    expect(screen.getByText('Returning')).toBeVisible()
    expect(screen.getByText('2 hours · TTD 450')).toBeVisible()
    expect(screen.getByText('Same shade as last time, please.')).toBeVisible()
  })

  it('a future confirmed one offers Reschedule and Cancel; a started one Completed and No-show', async () => {
    const first = await openDetail('appt-ria')
    expect(screen.getByRole('button', { name: 'Reschedule' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Cancel appointment' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Completed' })).not.toBeInTheDocument()
    first.router.dispose()
    document.body.innerHTML = ''
    await openDetail('appt-shani')
    expect(screen.getByRole('button', { name: 'Completed' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'No-show' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Reschedule' })).not.toBeInTheDocument()
  })

  it('FE-ADM-16: notes save with the version as one paragraph; a conflict keeps the text', async () => {
    const { user } = await openDetail()
    const notes = screen.getByRole('textbox', { name: 'Your notes' })
    await user.type(notes, 'Likes tea{Enter}no sugar')
    await user.click(screen.getByRole('button', { name: 'Save notes' }))
    await waitFor(() => expect(apiCalls.find((c) => c.method === 'PATCH')?.body).toEqual({ ownerNotes: 'Likes tea no sugar', version: 1 }))
    expect(await screen.findByText('Notes saved')).toBeInTheDocument()
    server.use(http.patch(`${API}/admin/appointments/:id`, () => HttpResponse.json({ error: { code: 'VERSION_CONFLICT' } }, { status: 409 })))
    await user.clear(notes)
    await user.type(notes, 'Changed my mind')
    await user.click(screen.getByRole('button', { name: 'Save notes' }))
    expect(await screen.findByText('Changed elsewhere. Reload to see the latest.')).toBeVisible()
    expect(notes).toHaveValue('Changed my mind')
  })

  it('FE-ADM-14: cancelling needs a reason, sends notifyClient, and the status changes', async () => {
    let cancelled = false
    server.use(
      http.post(`${API}/admin/appointments/:id/cancel`, () => {
        cancelled = true
        return HttpResponse.json({ ...APPTS.ria(), status: 'cancelled', cancellation: { at: ADMIN_NOW.toISOString(), by: 'owner' } })
      }),
      http.get(`${API}/admin/appointments/appt-ria`, () =>
        HttpResponse.json(cancelled ? { ...APPTS.ria(), status: 'cancelled', cancellation: { at: ADMIN_NOW.toISOString(), by: 'owner' } } : APPTS.ria())),
    )
    const { user } = await openDetail()
    await user.click(screen.getByRole('button', { name: 'Cancel appointment' }))
    const dialog = screen.getByRole('dialog', { name: 'Cancel this appointment?' })
    expect(within(dialog).getByRole('checkbox', { name: 'Email the client' })).toBeChecked()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel appointment' }))
    expect(within(dialog).getByText('Give a reason, up to 300 characters.')).toBeVisible()
    await user.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'Teion is unwell')
    await user.click(within(dialog).getByRole('checkbox', { name: 'Email the client' }))
    await user.click(within(dialog).getByRole('button', { name: 'Cancel appointment' }))
    await waitFor(() => expect(apiCalls.find((c) => c.path.endsWith('/cancel'))?.body).toEqual({ reason: 'Teion is unwell', notifyClient: false }))
    expect(apiCalls.find((c) => c.path.endsWith('/cancel')).key).toMatch(/^[0-9a-f-]{36}$/)
    expect(await screen.findByText('Cancelled')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Reschedule' })).not.toBeInTheDocument()
  })

  it('FE-ADM-15: Reschedule opens the sheet with client and service fixed; success shows the new time and its history', async () => {
    let moved = null
    const movedAppt = (startAt) => ({
      ...APPTS.ria(),
      startAt,
      endAt: at(TOMORROW, '13:00'),
      salonDate: TOMORROW,
      rescheduleHistory: [{ at: ADMIN_NOW.toISOString(), byActorType: 'owner', fromStartAt: APPTS.ria().startAt, toStartAt: startAt }],
    })
    server.use(
      http.post(`${API}/admin/appointments/:id/reschedule`, async ({ request }) => {
        moved = (await request.json()).startAt
        return HttpResponse.json(movedAppt(moved))
      }),
      http.get(`${API}/admin/appointments/appt-ria`, () => HttpResponse.json(moved ? movedAppt(moved) : APPTS.ria())),
      http.get(`${API}/admin/availability/next`, () =>
        HttpResponse.json({ timezone: 'America/Port_of_Spain', starts: [{ startAt: at(TOMORROW, '11:00'), localTime: '11:00', date: TOMORROW }] })),
    )
    const { user } = await openDetail()
    await user.click(screen.getByRole('button', { name: 'Reschedule' }))
    const sheet = screen.getByRole('dialog', { name: 'Move the appointment' })
    expect(within(sheet).getByText('Ria Baptiste')).toBeVisible()
    expect(within(sheet).queryByRole('button', { name: 'Change client' })).not.toBeInTheDocument()
    await user.click(await within(sheet).findByRole('button', { name: 'Thu 5 Nov, 11:00 AM' }))
    expect(within(sheet).getByRole('checkbox', { name: 'Email the client' })).toBeChecked()
    await user.click(within(sheet).getByRole('button', { name: 'Move' }))
    await waitFor(() => expect(apiCalls.find((c) => c.path.endsWith('/reschedule'))?.body).toEqual({ startAt: at(TOMORROW, '11:00'), notifyClient: true }))
    expect(await screen.findByText('Moved: Ria B., Thu 5 Nov, 11:00 AM')).toBeVisible()
    expect(await screen.findByText('Thu 5 Nov, 11:00 AM – 1:00 PM · Trinidad time')).toBeVisible()
    expect(screen.getByText('Moved from Wed 4 Nov, 1:30 PM to Thu 5 Nov, 11:00 AM')).toBeVisible()
  })

  it("FE-ADM-15b: moving a visit offers the times that only overlap the visit itself, never its own start", async () => {
    const { user } = await openDetail()
    await user.click(screen.getByRole('button', { name: 'Reschedule' }))
    const sheet = screen.getByRole('dialog', { name: 'Move the appointment' })
    await user.click(within(sheet).getByRole('button', { name: 'Pick a day' }))
    await user.click(await within(sheet).findByRole('button', { name: /(^|\W)4 November 2026\b/ }))
    const later = await within(sheet).findByRole('radio', { name: /^1:45 PM/ })
    expect(later).toBeEnabled()
    expect(later).toHaveAccessibleName(expect.not.stringContaining('Booked'))
    expect(within(sheet).getByRole('radio', { name: '1:30 PM Booked' })).toBeDisabled()
    // another client's visit still blocks
    expect(within(sheet).getByRole('radio', { name: '11:00 AM Booked' })).toBeDisabled()
  })

  it("FE-ADM-15: a 409 says the appointment wasn't moved", async () => {
    server.use(http.post(`${API}/admin/appointments/:id/reschedule`, () => HttpResponse.json({ error: { code: 'SLOT_UNAVAILABLE' } }, { status: 409 })))
    const { user } = await openDetail()
    await user.click(screen.getByRole('button', { name: 'Reschedule' }))
    const sheet = screen.getByRole('dialog', { name: 'Move the appointment' })
    await user.click(await within(sheet).findByRole('button', { name: 'Thu 5 Nov, 11:00 AM' }))
    await user.click(within(sheet).getByRole('button', { name: 'Move' }))
    expect(await within(sheet).findByText("The appointment wasn't moved. That time was just taken.")).toBeVisible()
  })

  // FE-ADM-73 (2026-12-22): an outcome marked by mistake can be switched; the server allows completed ⇄ no_show
  describe('FE-ADM-73: changing an outcome', () => {
    // Shani's 9:00 visit has started; `state` is what the server holds now
    function shaniAs(initial, { tierAfter = 'new' } = {}) {
      let state = { ...APPTS.shani(), status: initial }
      const after = (status) => {
        state = { ...state, status, client: { ...state.client, tier: status === 'completed' ? 'returning' : tierAfter } }
        return HttpResponse.json(state)
      }
      server.use(
        http.get(`${API}/admin/appointments/appt-shani`, () => HttpResponse.json(state)),
        http.post(`${API}/admin/appointments/:id/complete`, () => after('completed')),
        http.post(`${API}/admin/appointments/:id/no-show`, () => after('no_show')),
      )
    }

    it('a completed visit offers Change to No-show, and nothing else; it switches and offers the way back', async () => {
      shaniAs('completed', { tierAfter: 'returning' })
      const { user } = await openDetail('appt-shani')
      expect(screen.getByText('Completed', { selector: '.adm-pill' })).toBeVisible()
      for (const name of ['Completed', 'No-show', 'Reschedule', 'Cancel appointment', 'Change to Completed'])
        expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Change to No-show' }))
      await waitFor(() => expect(apiCalls.some((c) => c.method === 'POST' && c.path === '/api/v1/admin/appointments/appt-shani/no-show')).toBe(true))
      expect(await screen.findByText('Changed to no-show')).toBeInTheDocument()
      expect(await screen.findByText('No-show', { selector: '.adm-pill' })).toBeVisible()
      expect(screen.getByRole('button', { name: 'Change to Completed' })).toBeEnabled()
      expect(screen.queryByRole('button', { name: 'Change to No-show' })).not.toBeInTheDocument()
    })

    it('after a switch to No-show, a client who is still Returning is pointed to their page', async () => {
      shaniAs('completed', { tierAfter: 'returning' })
      const { user } = await openDetail('appt-shani')
      expect(screen.queryByText(/still a returning client/)).not.toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Change to No-show' }))
      expect(await screen.findByText('Shani is still a returning client.')).toBeVisible()
      expect(screen.getByRole('link', { name: "Open Shani's page" })).toHaveAttribute('href', '/admin/clients/client-shani')
    })

    it('a no-show visit offers Change to Completed; it sends complete and says so, with no note', async () => {
      shaniAs('no_show')
      const { user } = await openDetail('appt-shani')
      expect(screen.queryByRole('button', { name: 'Change to No-show' })).not.toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Change to Completed' }))
      await waitFor(() => expect(apiCalls.some((c) => c.method === 'POST' && c.path === '/api/v1/admin/appointments/appt-shani/complete')).toBe(true))
      expect(await screen.findByText('Changed to completed')).toBeInTheDocument()
      expect(await screen.findByText('Completed', { selector: '.adm-pill' })).toBeVisible()
      expect(screen.queryByText(/still a returning client/)).not.toBeInTheDocument()
    })

    it('a 409 says so beside the button', async () => {
      shaniAs('no_show')
      server.use(http.post(`${API}/admin/appointments/:id/complete`, () => HttpResponse.json({ error: { code: 'INVALID_STATE_TRANSITION' } }, { status: 409 })))
      const { user } = await openDetail('appt-shani')
      await user.click(screen.getByRole('button', { name: 'Change to Completed' }))
      expect(await screen.findByRole('alert')).toHaveTextContent('This item has already changed. Showing the latest.')
    })

    it('a cancelled or confirmed visit never offers a change', async () => {
      shaniAs('cancelled')
      await openDetail('appt-shani')
      expect(screen.queryByRole('button', { name: /^Change to/ })).not.toBeInTheDocument()
    })
  })

  it('the activity trail opens on request', async () => {
    const { user } = await openDetail()
    expect(apiCalls.some((c) => c.path === '/api/v1/admin/audit')).toBe(false)
    await user.click(screen.getByText('Activity', { selector: 'summary' }))
    await waitFor(() => expect(apiCalls.find((c) => c.path === '/api/v1/admin/audit')?.query).toEqual({ entityType: 'appointment', entityId: 'appt-ria' }))
    expect(await screen.findByText('Notes changed')).toBeVisible()
    expect(screen.getByText('Booked')).toBeVisible()
  })

  it('opened from the list on a laptop, it is a side panel over the list; closing it goes back', async () => {
    const { router, user } = await openList()
    await user.click(within(allSection()).getByRole('link', { name: 'Ria Baptiste' }))
    const panel = await screen.findByRole('dialog', { name: 'Ria Baptiste · Hair Color' })
    expect(screen.getByRole('heading', { level: 1, name: 'Appointments' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/admin/appointments/appt-ria')
    await user.click(within(panel).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/admin/appointments'))
    expect(screen.queryByRole('dialog', { name: 'Ria Baptiste · Hair Color' })).not.toBeInTheDocument()
  })

  it('opened from the list on a phone, it is a full page', async () => {
    setPhone()
    const { user } = renderApp('/admin/appointments')
    await screen.findByRole('heading', { level: 1, name: 'Appointments' })
    const rows = await within(allSection()).findAllByRole('listitem')
    await user.click(within(rows.find((r) => r.textContent.includes('Ria Baptiste'))).getByRole('link'))
    expect(await screen.findByRole('heading', { level: 1, name: 'Ria Baptiste · Hair Color' })).toBeVisible()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('opened from the strip on a laptop, Today stays behind', async () => {
    const { user } = renderApp('/admin')
    await screen.findByRole('list', { name: 'The chair, in time order' })
    await user.click(screen.getByRole('link', { name: /Ria B\./ }))
    expect(await screen.findByRole('dialog', { name: 'Ria Baptiste · Hair Color' })).toBeVisible()
    expect(screen.getByRole('heading', { level: 1, name: 'Today · Wed 4 Nov' })).toBeInTheDocument()
  })

  it('an unknown id says so', async () => {
    renderApp('/admin/appointments/nope')
    expect(await screen.findByRole('heading', { level: 1, name: 'Appointment not found' })).toBeVisible()
  })
})
