// F7c part 1, Task 4: the Closures tab (FE-ADM-21; plan 2026-11-11, F7C1-E, F7C1-F).
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_NOW, APPTS, TOMORROW, adminAppointment, at, closureFixture } from '../support/fixtures/admin.js'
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

const posts = () => apiCalls.filter((c) => c.method === 'POST' && c.path === '/api/v1/admin/closures')
const dialog = () => within(screen.getByRole('dialog'))
const setDate = (input, value) => fireEvent.change(input, { target: { value } })
const HOLIDAY = { id: 'closure-hol', startAt: at('2026-11-12', '00:00'), endAt: at('2026-11-13', '00:00'), publicLabel: 'Public holiday', reason: '', createdAt: '2026-10-25T12:00:00.000Z' }
const CONFLICT_TEXT = 'You have 1 appointment in that time.'

async function openClosures() {
  pinDate(ADMIN_NOW)
  const app = renderApp('/admin/schedule?tab=closures')
  await screen.findByRole('heading', { level: 1, name: 'Schedule' })
  await screen.findByRole('button', { name: 'Add closure' })
  return app
}
async function addPartDay(user, date, from, to) {
  await user.click(screen.getByRole('button', { name: 'Add closure' }))
  await user.click(dialog().getByRole('radio', { name: 'Part of a day' }))
  setDate(dialog().getByLabelText('Day'), date)
  await user.selectOptions(dialog().getByRole('combobox', { name: 'From' }), from)
  await user.selectOptions(dialog().getByRole('combobox', { name: 'To' }), to)
}
const submit = (user) => user.click(dialog().getByRole('button', { name: 'Add closure' }))

describe('FE-ADM-21: closures', () => {
  it('21a: upcoming closures, oldest first: days, times or All day, the public label, the private reason', async () => {
    server.use(http.get(`${API}/admin/closures`, () => HttpResponse.json({ data: [closureFixture(), HOLIDAY] })))
    await openClosures()
    const rows = within(await screen.findByRole('list', { name: 'Upcoming closures' })).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('Thu 5 Nov · 3:30 PM – 5:00 PM · Training')
    expect(rows[0]).toHaveTextContent('Only you see this: Colour course')
    expect(rows[1]).toHaveTextContent('Thu 12 Nov · All day · Public holiday')
    expect(rows[1]).not.toHaveTextContent('Only you see this')
  })

  it('21a: no label reads Closed; several days read as a span', async () => {
    const span = { ...HOLIDAY, id: 'c-span', endAt: at('2026-11-14', '00:00'), publicLabel: '' }
    server.use(http.get(`${API}/admin/closures`, () => HttpResponse.json({ data: [span] })))
    await openClosures()
    expect(await screen.findByRole('listitem')).toHaveTextContent('Thu 12 Nov – Fri 13 Nov · All day · Closed')
  })

  it('21a: none coming up says so', async () => {
    server.use(http.get(`${API}/admin/closures`, () => HttpResponse.json({ data: [] })))
    await openClosures()
    expect(await screen.findByText('No closures coming up.')).toBeVisible()
  })

  it('21b: over booked appointments, the dialog lists each with a link; nothing is added', async () => {
    server.use(
      http.post(`${API}/admin/closures`, () =>
        HttpResponse.json({ error: { code: 'CLOSURE_CONFLICTS_WITH_APPOINTMENTS', message: 'x', details: { appointmentIds: ['appt-keisha-thu'] } } }, { status: 409 }),
      ),
    )
    const { user } = await openClosures()
    await addPartDay(user, TOMORROW, '09:00', '12:00')
    await submit(user)
    expect(await dialog().findByText(CONFLICT_TEXT)).toBeVisible()
    const link = await dialog().findByRole('link', { name: 'Keisha M. · Thu 5 Nov, 10:00 AM · Hair Care' })
    expect(link).toHaveAttribute('href', '/admin/appointments/appt-keisha-thu')
    expect(posts()[0].body).toEqual({ startAt: at(TOMORROW, '09:00'), endAt: at(TOMORROW, '12:00') })
  })

  it('21c: over one of his holds, it says to release the hold first', async () => {
    server.use(http.post(`${API}/admin/closures`, () => HttpResponse.json({ error: { code: 'SLOT_UNAVAILABLE', message: 'x', details: { holdIds: ['hold-1'] } } }, { status: 409 })))
    const { user } = await openClosures()
    await addPartDay(user, TOMORROW, '13:00', '15:00')
    await submit(user)
    expect(await dialog().findByText('One of your holds is in that time. Release it first.')).toBeVisible()
  })

  it.each(['Asia/Tokyo', 'UTC'])('21d: whole days are salon days, in a browser set to %s', async (zone) => {
    const previous = process.env.TZ
    process.env.TZ = zone
    try {
      const { user } = await openClosures()
      await user.click(screen.getByRole('button', { name: 'Add closure' }))
      expect(dialog().getByRole('radio', { name: 'Whole days' })).toBeChecked()
      setDate(dialog().getByLabelText('First day'), '2026-11-12')
      setDate(dialog().getByLabelText('Last day'), '2026-11-12')
      await user.type(dialog().getByLabelText('Shown on the website'), 'Public holiday')
      await user.type(dialog().getByLabelText('Private reason'), 'Family')
      await submit(user)
      await waitFor(() => expect(posts()).toHaveLength(1))
      expect(posts()[0].body).toEqual({ startAt: '2026-11-12T04:00:00.000Z', endAt: '2026-11-13T04:00:00.000Z', publicLabel: 'Public holiday', reason: 'Family' })
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    } finally {
      process.env.TZ = previous
    }
  })

  it('21e: one key per opening of the dialog, kept for a retry after a dropped connection', async () => {
    let calls = 0
    server.use(
      http.post(`${API}/admin/closures`, async ({ request }) => {
        calls += 1
        if (calls === 1) return HttpResponse.error()
        return HttpResponse.json({ id: 'closure-new', reason: '', publicLabel: '', ...(await request.json()), createdAt: ADMIN_NOW.toISOString() }, { status: 201 })
      }),
    )
    const { user } = await openClosures()
    await addPartDay(user, TOMORROW, '13:00', '14:00')
    await submit(user)
    expect(await dialog().findByRole('alert')).toBeVisible()
    await submit(user)
    await waitFor(() => expect(posts()).toHaveLength(2))
    const [first, second] = posts()
    expect(first.key).toMatch(/^[0-9a-f-]{36}$/)
    expect(second.key).toBe(first.key)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    await addPartDay(user, TOMORROW, '13:00', '14:00')
    await submit(user)
    await waitFor(() => expect(posts()).toHaveLength(3))
    expect(posts()[2].key).not.toBe(first.key)
  })

  it('21f: an end before its start, or a last day before the first, is explained and not sent', async () => {
    const { user } = await openClosures()
    await addPartDay(user, TOMORROW, '14:00', '13:00')
    await submit(user)
    expect(dialog().getByText('The end must be after the start.')).toBeVisible()
    await user.click(dialog().getByRole('radio', { name: 'Whole days' }))
    setDate(dialog().getByLabelText('First day'), '2026-11-12')
    setDate(dialog().getByLabelText('Last day'), '2026-11-11')
    await submit(user)
    expect(dialog().getByText("The last day can't be before the first.")).toBeVisible()
    expect(posts()).toEqual([])
  })

  it('21g: Reopen asks first, naming the day; Keep closed sends nothing', async () => {
    const { user } = await openClosures()
    await user.click(await screen.findByRole('button', { name: 'Reopen Thu 5 Nov' }))
    expect(dialog().getByText('Reopen Thu 5 Nov? Clients will be able to book that time again.')).toBeVisible()
    await user.click(dialog().getByRole('button', { name: 'Keep closed' }))
    expect(apiCalls.filter((c) => c.method === 'DELETE')).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Reopen Thu 5 Nov' }))
    await user.click(dialog().getByRole('button', { name: 'Reopen' }))
    await waitFor(() => expect(apiCalls.filter((c) => c.method === 'DELETE').map((c) => c.path)).toEqual(['/api/v1/admin/closures/closure-1']))
  })
})

// Follow-up D (BE-D, BE-E, BE-F): closing over bookings cancels them in the same step
describe('FE-ADM-58: close and cancel from the closure dialog', () => {
  const DANA = adminAppointment({ id: 'appt-dana-thu', clientKey: 'dana', serviceId: 'svc-hair-care', startAt: at(TOMORROW, '13:00') })
  const conflict = (ids) => HttpResponse.json({ error: { code: 'CLOSURE_CONFLICTS_WITH_APPOINTMENTS', message: 'x', details: { appointmentIds: ids } } }, { status: 409 })
  const both = ['appt-keisha-thu', 'appt-dana-thu']

  function serve(onConfirm) {
    server.use(
      http.get(`${API}/admin/appointments`, () => HttpResponse.json({ data: [APPTS.keishaTomorrow(), DANA], nextCursor: null })),
      http.post(`${API}/admin/closures`, async ({ request }) => {
        const body = await request.json()
        if (!body.cancelAppointments) return conflict(both)
        return onConfirm(body)
      }),
    )
  }
  const created = (body, extra) =>
    HttpResponse.json({ id: 'closure-new', reason: '', publicLabel: '', startAt: body.startAt, endAt: body.endAt, createdAt: ADMIN_NOW.toISOString(), cancelledAppointmentIds: body.cancelAppointments.appointmentIds, standbyRemoved: 0, ...extra }, { status: 201 })
  const confirmButton = () => dialog().findByRole('button', { name: 'Cancel 2 appointments and close' })

  it('58a: the refused close counts the appointments, marks a client with no email and offers to cancel them, email ticked', async () => {
    serve((body) => created(body))
    const { user } = await openClosures()
    await addPartDay(user, TOMORROW, '09:00', '17:00')
    await submit(user)
    expect(await dialog().findByText('You have 2 appointments in that time.')).toBeVisible()
    expect(await dialog().findByRole('link', { name: 'Dana A. · Thu 5 Nov, 1:00 PM · Hair Care · no email' })).toBeVisible()
    expect(dialog().getByRole('checkbox', { name: 'Email each client' })).toBeChecked()
    expect(await confirmButton()).toBeEnabled()
    expect(dialog().getByText('Or move them first, then add the closure.')).toBeVisible()
  })

  it('58b: confirming sends the same span with the ids and a new key, then closes and says what happened', async () => {
    serve((body) => created(body, { standbyRemoved: 1 }))
    const { user } = await openClosures()
    await addPartDay(user, TOMORROW, '09:00', '17:00')
    await submit(user)
    await user.click(await confirmButton())
    await waitFor(() => expect(posts()).toHaveLength(2))
    const [first, second] = posts()
    expect(second.body).toEqual({ ...first.body, cancelAppointments: { appointmentIds: both, notifyClient: true } })
    expect(second.key).not.toBe(first.key)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect((await screen.findAllByText('Closed. 2 appointments cancelled. 1 standby entry for those days was removed.')).length).toBeGreaterThan(0)
  })

  it('58c: unticking Email each client sends notifyClient false', async () => {
    serve((body) => created(body))
    const { user } = await openClosures()
    await addPartDay(user, TOMORROW, '09:00', '17:00')
    await submit(user)
    await user.click(await dialog().findByRole('checkbox', { name: 'Email each client' }))
    await user.click(await confirmButton())
    await waitFor(() => expect(posts()).toHaveLength(2))
    expect(posts()[1].body.cancelAppointments.notifyClient).toBe(false)
  })

  it('58d: a different set on confirming says the list changed and shows the new list', async () => {
    serve(() => conflict(['appt-keisha-thu']))
    const { user } = await openClosures()
    await addPartDay(user, TOMORROW, '09:00', '17:00')
    await submit(user)
    await user.click(await confirmButton())
    expect(await dialog().findByText('The appointments in that time changed. Check the list again.')).toBeVisible()
    expect(await dialog().findByRole('button', { name: 'Cancel 1 appointment and close' })).toBeVisible()
    expect(dialog().queryByRole('link', { name: /Dana A\./ })).toBeNull()
  })
})

describe('FE-ADM-59: the confirm button while sending', () => {
  it('is disabled while the request is pending and reachable by keyboard', async () => {
    let release
    const gate = new Promise((r) => (release = r))
    server.use(
      http.get(`${API}/admin/appointments`, () => HttpResponse.json({ data: [APPTS.keishaTomorrow()], nextCursor: null })),
      http.post(`${API}/admin/closures`, async ({ request }) => {
        const body = await request.json()
        if (!body.cancelAppointments) return HttpResponse.json({ error: { code: 'CLOSURE_CONFLICTS_WITH_APPOINTMENTS', message: 'x', details: { appointmentIds: ['appt-keisha-thu'] } } }, { status: 409 })
        await gate
        return HttpResponse.json({ id: 'c', reason: '', publicLabel: '', startAt: body.startAt, endAt: body.endAt, createdAt: ADMIN_NOW.toISOString(), cancelledAppointmentIds: ['appt-keisha-thu'], standbyRemoved: 0 }, { status: 201 })
      }),
    )
    const { user } = await openClosures()
    await addPartDay(user, TOMORROW, '09:00', '12:00')
    await submit(user)
    const button = await dialog().findByRole('button', { name: 'Cancel 1 appointment and close' })
    button.focus()
    expect(button).toHaveFocus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(button).toBeDisabled())
    release()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})

// Final review, Important 1–3: the panel never offers to cancel what Teion can't see, a started visit, or an old span
describe('FE-ADM-58: the conflict panel stays true (final review)', () => {
  const NEW = adminAppointment({ id: 'appt-new-thu', clientKey: 'ria', serviceId: 'svc-hair-care', startAt: at(TOMORROW, '14:00') })
  const conflict = (ids, extra = {}) => HttpResponse.json({ error: { code: 'CLOSURE_CONFLICTS_WITH_APPOINTMENTS', message: 'x', details: { appointmentIds: ids, ...extra } } }, { status: 409 })

  it('58e: a grown set reads the list again and shows the new appointment before offering to cancel it', async () => {
    let reads = 0
    server.use(
      http.get(`${API}/admin/appointments`, () => {
        reads += 1
        return HttpResponse.json({ data: reads === 1 ? [APPTS.keishaTomorrow()] : [APPTS.keishaTomorrow(), NEW], nextCursor: null })
      }),
      http.post(`${API}/admin/closures`, async ({ request }) => {
        const body = await request.json()
        return body.cancelAppointments ? conflict(['appt-keisha-thu', 'appt-new-thu']) : conflict(['appt-keisha-thu'])
      }),
    )
    const { user } = await openClosures()
    await addPartDay(user, TOMORROW, '09:00', '17:00')
    await submit(user)
    await user.click(await dialog().findByRole('button', { name: 'Cancel 1 appointment and close' }))
    expect(await dialog().findByRole('link', { name: /Ria B\. · Thu 5 Nov, 2:00 PM/ })).toBeVisible()
    expect(await dialog().findByRole('button', { name: 'Cancel 2 appointments and close' })).toBeEnabled()
  })

  it('58f: a visit that has started is named and nothing is offered to cancel', async () => {
    server.use(
      http.get(`${API}/admin/appointments`, () => HttpResponse.json({ data: [APPTS.keishaTomorrow()], nextCursor: null })),
      http.post(`${API}/admin/closures`, () => conflict(['appt-keisha-thu'], { startedIds: ['appt-keisha-thu'] })),
    )
    const { user } = await openClosures()
    await addPartDay(user, TOMORROW, '09:00', '17:00')
    await submit(user)
    expect(await dialog().findByText('1 of them has already started. Mark it completed, or start the closure after it ends.')).toBeVisible()
    expect(dialog().queryByRole('button', { name: /appointments? and close/ })).toBeNull()
  })

  it('58g: changing the form after a refusal takes the panel away, so the old span is never closed', async () => {
    server.use(
      http.get(`${API}/admin/appointments`, () => HttpResponse.json({ data: [APPTS.keishaTomorrow()], nextCursor: null })),
      http.post(`${API}/admin/closures`, () => conflict(['appt-keisha-thu'])),
    )
    const { user } = await openClosures()
    await addPartDay(user, TOMORROW, '09:00', '17:00')
    await submit(user)
    await dialog().findByRole('button', { name: 'Cancel 1 appointment and close' })
    await user.selectOptions(dialog().getByRole('combobox', { name: 'To' }), '12:00')
    expect(dialog().queryByRole('button', { name: 'Cancel 1 appointment and close' })).toBeNull()
  })
})
