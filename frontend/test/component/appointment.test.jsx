// F5 Task 4: the appointment page and cancelling (FE-CAN-01..10, FE-CNS-06 account half, F5-R).
import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pinDate, pinTimers } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { appointmentFixture, wigFixture } from '../support/fixtures/appointments.js'
import { meAs } from '../support/fixtures/me.js'
import { renderApp } from '../support/renderApp.jsx'
import { API, server } from '../support/server.js'

const UUID = /^[0-9a-f-]{36}$/
const T0 = '2026-11-02T12:00:00.000Z'
const cancelled = (over = {}) =>
  appointmentFixture({ status: 'cancelled', canCancel: false, cancellation: { at: T0, by: 'client' }, ...over })

let current
let gets
beforeEach(() => {
  setTestSession({ user: { id: 'user_new' } })
  current = { 'appt-1': appointmentFixture(), 'appt-2': wigFixture() }
  gets = 0
  server.use(
    http.get(`${API}/me`, () => HttpResponse.json(meAs('returning'))),
    http.get(`${API}/me/appointments/:id`, ({ params }) => {
      gets += 1
      const a = current[params.id]
      if (params.id === 'bad-id') {
        return HttpResponse.json({ error: { code: 'VALIDATION_FAILED', message: 'Invalid', details: { fields: [{ location: 'params', path: 'id', message: 'must be an id' }] } } }, { status: 400 })
      }
      return a ? HttpResponse.json(a) : HttpResponse.json({ error: { code: 'NOT_FOUND', message: 'Not found.' } }, { status: 404 })
    }),
  )
})
afterEach(() => vi.useRealTimers())

// POST …/cancel answers each scripted reply in turn ('net' = network failure, 'ok' = cancelled).
function scriptCancel(...replies) {
  const posts = []
  server.use(
    http.post(`${API}/me/appointments/:id/cancel`, async ({ request, params }) => {
      posts.push({ id: params.id, body: await request.json(), key: request.headers.get('Idempotency-Key') })
      const r = replies.length > 1 ? replies.shift() : replies[0]
      if (r === 'net') return HttpResponse.error()
      if (r === 'ok') {
        current[params.id] = cancelled()
        return HttpResponse.json(current[params.id])
      }
      if (r.then) r.then()
      return HttpResponse.json({ error: { code: r.code, message: r.message ?? 'Refused.', details: r.details } }, { status: r.status })
    }),
  )
  return posts
}

const dialog = () => screen.getByRole('dialog', { name: 'Cancel this appointment?' })
const openDialog = async (user) => {
  await user.click(await screen.findByRole('button', { name: 'Cancel appointment' }))
  return dialog()
}
const confirm = (user) => user.click(within(dialog()).getByRole('button', { name: 'Cancel appointment' }))

describe('the appointment page', () => {
  beforeEach(() => pinDate())

  it('FE-CAN-01: a cancellable appointment shows the deadline and the button', async () => {
    renderApp('/account/appointments/appt-1')
    expect(await screen.findByRole('heading', { level: 1, name: 'Appointment' })).toBeVisible()
    expect(await screen.findByText('You can cancel online until Wed 4 Nov, 8:00 AM.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Cancel appointment' })).toBeVisible()
    expect(screen.getByText('Hair Styling')).toBeVisible()
    expect(screen.getByText('1 hour · TTD 250, paid at the salon')).toBeVisible()
    expect(screen.getByText('Thursday 12 November, 11:00 AM – 12:00 PM')).toBeVisible()
    expect(screen.getByText('Trinidad time')).toBeVisible()
    expect(screen.getByText('Confirmed')).toBeVisible()
    const bar = screen.getByRole('navigation', { name: 'Appointment' })
    expect(within(bar).getByRole('link', { name: 'My appointments' })).toHaveAttribute('href', '/account/appointments')
  })

  it('FE-CAN-02: a closed window shows the call sentence and no button', async () => {
    renderApp('/account/appointments/appt-2')
    const text = await screen.findByText(/This appointment can no longer be cancelled online\. Please call/)
    expect(within(text).getByRole('link', { name: '(868) 752-3174' })).toHaveAttribute('href', 'tel:+18687523174')
    expect(screen.queryByRole('button', { name: 'Cancel appointment' })).toBeNull()
  })

  it('a cancelled appointment says when', async () => {
    current['appt-1'] = cancelled()
    renderApp('/account/appointments/appt-1')
    expect(await screen.findByText('Cancelled on Mon 2 Nov, 8:00 AM.')).toBeVisible()
    expect(screen.getByText('Cancelled')).toBeVisible()
  })

  it('FE-CAN-08b: an unknown or malformed id is not found (Review Focus 2)', async () => {
    renderApp('/account/appointments/zzz')
    expect(await screen.findByText("We couldn't find this appointment.")).toBeVisible()
    expect(screen.getByRole('link', { name: 'Back to my appointments' })).toHaveAttribute('href', '/account/appointments')
  })

  it('FE-CAN-08b: a 400 reads like a 404', async () => {
    renderApp('/account/appointments/bad-id')
    expect(await screen.findByText("We couldn't find this appointment.")).toBeVisible()
  })

  it('FE-CNS-06 (account half): a consultation shows its label and the note', async () => {
    current['appt-1'] = appointmentFixture({
      notes: 'A wig for a wedding',
      service: { id: 'svc-consultation', name: 'Consultation', durationMinutes: 30, priceCents: 0, kind: 'consultation' },
    })
    renderApp('/account/appointments/appt-1')
    expect(await screen.findByText('A wig for a wedding')).toBeVisible()
    expect(screen.getAllByText('Consultation').length).toBeGreaterThan(0)
  })

  it('opening it from the list needs no request (seeded)', async () => {
    const { user } = renderApp('/account/appointments')
    await user.click(await screen.findByRole('link', { name: 'Thu 12 Nov · 11:00 AM' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Appointment' })).toBeVisible()
    expect(gets).toBe(0)
  })
})

describe('final review fixes', () => {
  beforeEach(() => pinDate())

  it('Back from an appointment returns to the tab and dates it was opened from', async () => {
    server.use(http.get(`${API}/me/appointments`, () => HttpResponse.json({ data: [appointmentFixture({ status: 'completed', canCancel: false })], nextCursor: null })))
    const { user, router } = renderApp('/account/appointments?tab=past&from=2026-11-01&to=2026-11-30')
    await user.click(await screen.findByRole('link', { name: 'Thu 12 Nov · 11:00 AM' }))
    const bar = await screen.findByRole('navigation', { name: 'Appointment' })
    await user.click(within(bar).getByRole('link', { name: 'My appointments' }))
    await waitFor(() => expect(router.state.location.search).toBe('?tab=past&from=2026-11-01&to=2026-11-30'))
  })
})

describe('the cancel dialog', () => {
  beforeEach(() => pinDate())

  it('FE-CAN-03: opens with focus on Keep; Keep and Esc close it without a request', async () => {
    const posts = scriptCancel('ok')
    const { user } = renderApp('/account/appointments/appt-1')
    const d = await openDialog(user)
    expect(within(d).getByRole('button', { name: 'Keep appointment' })).toHaveFocus()
    expect(within(d).getByText('Hair Styling · Thu 12 Nov, 11:00 AM (Trinidad time)')).toBeVisible()
    expect(within(d).getByText('The time goes back on the calendar for other clients.')).toBeVisible()
    await user.click(within(d).getByRole('button', { name: 'Keep appointment' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    await openDialog(user)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(posts).toHaveLength(0)
  })

  it('FE-CAN-04: sends the reason as one line, with a key; an empty reason sends {}', async () => {
    const posts = scriptCancel({ status: 409, code: 'INVALID_STATE_TRANSITION' }, 'ok')
    const { user } = renderApp('/account/appointments/appt-1')
    const d = await openDialog(user)
    const reason = within(d).getByLabelText('Reason (optional)')
    expect(reason).toHaveAttribute('maxLength', '300')
    await user.click(reason)
    // A text input drops line breaks itself; a tab stays, and singleLine turns it into a space
    await user.paste('  Something came up\tat work ')
    await confirm(user)
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0]).toEqual({ id: 'appt-1', body: { reason: 'Something came up at work' }, key: expect.stringMatching(UUID) })
  })

  it('FE-CAN-04: an empty reason is left out', async () => {
    const posts = scriptCancel('ok')
    const { user } = renderApp('/account/appointments/appt-1')
    await openDialog(user)
    await confirm(user)
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].body).toEqual({})
  })

  it('FE-CAN-05: a 200 shows Cancelled, a toast, and moves focus to the status', async () => {
    scriptCancel('ok')
    const { user, queryClient } = renderApp('/account/appointments/appt-1')
    const spy = vi.spyOn(queryClient, 'invalidateQueries')
    await openDialog(user)
    await confirm(user)
    expect(await screen.findByText('Cancelled on Mon 2 Nov, 8:00 AM.')).toBeVisible()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await screen.findByText('Your appointment is cancelled.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Status' })).toHaveFocus())
    const keys = spy.mock.calls.map(([f]) => f.queryKey)
    expect(keys).toEqual(expect.arrayContaining([['me'], ['availability']]))
  })

  it('FE-CAN-06: a closed window turns the dialog into the call message and refetches', async () => {
    scriptCancel({ status: 422, code: 'CANCELLATION_WINDOW_CLOSED', details: { reason: 'after_booking', phone: '+18687523174' } })
    const { user } = renderApp('/account/appointments/appt-1')
    await openDialog(user)
    const before = gets
    await confirm(user)
    const text = await within(dialog()).findByText(/can no longer be cancelled online\. Please call/)
    expect(within(text).getByRole('link', { name: '(868) 752-3174' })).toHaveAttribute('href', 'tel:+18687523174')
    expect(within(dialog()).queryByRole('button', { name: 'Cancel appointment' })).toBeNull()
    expect(within(dialog()).getByRole('button', { name: 'Close' })).toBeVisible()
    await waitFor(() => expect(gets).toBeGreaterThan(before))
  })

  it('FE-CAN-07: already changed shows the fresh status', async () => {
    scriptCancel({ status: 409, code: 'INVALID_STATE_TRANSITION', then: () => (current['appt-1'] = appointmentFixture({ status: 'completed', canCancel: false })) })
    const { user } = renderApp('/account/appointments/appt-1')
    await openDialog(user)
    await confirm(user)
    expect(await within(dialog()).findByText('This appointment was already completed.')).toBeVisible()
  })

  it('FE-CAN-08: a 404 says it is not found', async () => {
    scriptCancel({ status: 404, code: 'NOT_FOUND' })
    const { user } = renderApp('/account/appointments/appt-1')
    await openDialog(user)
    await confirm(user)
    expect(await within(dialog()).findByText("We couldn't find this appointment.")).toBeVisible()
    expect(within(dialog()).getByRole('link', { name: 'Back to my appointments' })).toBeVisible()
  })

  it('FE-CAN-09: a double click sends one request', async () => {
    const posts = scriptCancel('ok')
    const { user } = renderApp('/account/appointments/appt-1')
    await openDialog(user)
    await user.dblClick(within(dialog()).getByRole('button', { name: 'Cancel appointment' }))
    expect(await screen.findByText('Cancelled on Mon 2 Nov, 8:00 AM.')).toBeVisible()
    expect(posts).toHaveLength(1)
  })

  it('FE-CAN-10: no reschedule control anywhere', async () => {
    const { user } = renderApp('/account/appointments/appt-1')
    await openDialog(user)
    const named = [...document.querySelectorAll('a, button')].map((el) => el.textContent)
    expect(named.filter((t) => /reschedul|change (the )?time|move/i.test(t))).toEqual([])
  })
})

describe('cancel retries', () => {
  const timer = { userOptions: { advanceTimers: vi.advanceTimersByTime } }

  it('FE-CAN-09: a network failure is retried once after 1.5 s with the same key', async () => {
    const { advance } = pinTimers()
    const posts = scriptCancel('net', 'ok')
    const { user } = renderApp('/account/appointments/appt-1', timer)
    await openDialog(user)
    await confirm(user)
    await waitFor(() => expect(posts).toHaveLength(1))
    await advance(1500)
    expect(await screen.findByText('Cancelled on Mon 2 Nov, 8:00 AM.')).toBeVisible()
    expect(posts).toHaveLength(2)
    expect(posts[1].key).toBe(posts[0].key)
  })

  it('FE-CAN-09b: Try again keeps the key; a changed reason gets a new one (Review Focus 1)', async () => {
    const { advance } = pinTimers()
    const posts = scriptCancel('net', 'net', 'net', 'net', 'ok')
    const { user } = renderApp('/account/appointments/appt-1', timer)
    await openDialog(user)
    await confirm(user)
    await waitFor(() => expect(posts).toHaveLength(1))
    await advance(1500)
    const retry = await within(dialog()).findByRole('button', { name: 'Try again' })
    expect(posts).toHaveLength(2)
    await user.click(retry)
    await waitFor(() => expect(posts).toHaveLength(3))
    await advance(1500)
    await within(dialog()).findByRole('button', { name: 'Try again' })
    expect(new Set(posts.map((p) => p.key)).size).toBe(1)
    await user.type(within(dialog()).getByLabelText('Reason (optional)'), 'Sick')
    await confirm(user)
    await waitFor(() => expect(posts).toHaveLength(5))
    expect(posts[4].key).not.toBe(posts[0].key)
    expect(posts[4].body).toEqual({ reason: 'Sick' })
  })
})

describe('the Booked screen follow-ups (F5-R)', () => {
  beforeEach(() => pinDate())

  it('an old link to a cancelled booking opens the appointment page', async () => {
    current['appt-1'] = cancelled()
    const { router } = renderApp('/book/booked/appt-1')
    await waitFor(() => expect(router.state.location.pathname).toBe('/account/appointments/appt-1'))
  })

  it('a malformed id reads like not found', async () => {
    renderApp('/book/booked/bad-id')
    expect(await screen.findByText("We couldn't find that booking.")).toBeVisible()
  })
})
