// F4 Task 7: the Booked screen (FE-BKG-10, FE-BKG-10b, FE-CNS-06 customer half, FE-A11Y-07 component half).
import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pinDate } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { appointmentFixture } from '../support/fixtures/appointments.js'
import { salonInstant } from '../support/fixtures/availability.js'
import { meAs } from '../support/fixtures/me.js'
import { allowMotion } from '../support/motion.js'
import { renderApp } from '../support/renderApp.jsx'
import { API, requests, server } from '../support/server.js'

const T1100 = salonInstant('2026-11-12', '11:00')
const CHECK = `/book?service=svc-hair-styling&date=2026-11-12&time=${encodeURIComponent(T1100)}&step=check`
const answerAppointment = (body, status = 200) =>
  server.use(http.get(`${API}/me/appointments/:id`, () => HttpResponse.json(body, { status })))
const main = () => within(screen.getByRole('main'))

beforeEach(() => {
  pinDate()
  setTestSession({ user: { id: 'user_new' } })
  server.use(http.get(`${API}/me`, () => HttpResponse.json(meAs('returning'))))
})
afterEach(() => vi.useRealTimers())

describe('the Booked screen', () => {
  it('after booking: the details from the 201, with no second request', async () => {
    server.use(http.post(`${API}/me/appointments`, () => HttpResponse.json(appointmentFixture(), { status: 201 })))
    const { user } = renderApp(CHECK)
    await user.click(await screen.findByRole('button', { name: 'Book appointment' }))
    expect(await screen.findByRole('heading', { level: 1, name: "You're booked" })).toBeVisible()
    expect(screen.getByRole('heading', { level: 2, name: 'See you on Thursday 12 November, Shani.' })).toBeVisible()
    for (const text of ['Hair Styling', '1 hour · TTD 250, paid at the salon', 'Thu 12 November, 11:00 AM', 'Trinidad time', 'Goodwill Road, Enterprise']) {
      expect(main().getByText(text)).toBeVisible()
    }
    expect(requests.some((r) => r.method === 'GET' && r.path === '/api/v1/me/appointments/appt-1')).toBe(false)
  })

  it('FE-BKG-10: within the policy it says until when, from cancellableUntil', async () => {
    answerAppointment(appointmentFixture())
    renderApp('/book/booked/appt-1')
    expect(await screen.findByText(/You can cancel online until Wed 4 Nov, 8:00 AM\./)).toBeVisible()
    expect(screen.getByRole('link', { name: 'View my appointments' })).toHaveAttribute('href', '/account/appointments')
    expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/')
    expect(main().getByRole('link', { name: /Open in Google Maps/ })).toHaveAttribute('target', '_blank')
  })

  it('FE-BKG-10: outside the policy it says to call', async () => {
    answerAppointment(appointmentFixture({ startAt: '2026-11-03T15:00:00.000Z' }))
    renderApp('/book/booked/appt-1')
    expect(await screen.findByText(/This booking can't be cancelled online\. Please call/)).toBeVisible()
    expect(main().getByRole('link', { name: '(868) 752-3174' })).toHaveAttribute('href', 'tel:+18687523174')
    expect(screen.queryByText(/You can cancel online until/)).toBeNull()
  })

  it('FE-BKG-10b (Review Focus 5): a reload loads the appointment from the server', async () => {
    answerAppointment(appointmentFixture())
    renderApp('/book/booked/appt-1')
    expect(await screen.findByRole('heading', { level: 1, name: "You're booked" })).toBeVisible()
    await waitFor(() => expect(requests.some((r) => r.path === '/api/v1/me/appointments/appt-1')).toBe(true))
  })

  it('FE-BKG-10b (Review Focus 5): someone else’s or a missing booking says so, with a way on', async () => {
    answerAppointment({ error: { code: 'NOT_FOUND', message: 'Not found.' } }, 404)
    renderApp('/book/booked/nope')
    expect(await screen.findByText("We couldn't find that booking.")).toBeVisible()
    expect(screen.getByRole('link', { name: 'See my appointments' })).toHaveAttribute('href', '/account/appointments')
  })

  it('FE-CNS-06: a consultation shows its label and the client’s own note', async () => {
    answerAppointment(
      appointmentFixture({
        notes: 'A wig for a wedding',
        service: { id: 'svc-consultation', name: 'Consultation', durationMinutes: 30, priceCents: 0, kind: 'consultation' },
      }),
    )
    renderApp('/book/booked/appt-1')
    expect(await screen.findByText('A wig for a wedding')).toBeVisible()
    expect(main().getByText('Your note')).toBeVisible()
    expect(main().getAllByText('Consultation').length).toBeGreaterThan(0)
    expect(main().getByText('30 minutes · Free')).toBeVisible()
  })

  it('without a first name the greeting has none', async () => {
    server.use(http.get(`${API}/me`, () => HttpResponse.json(meAs('returning', { client: { firstName: '' } }))))
    answerAppointment(appointmentFixture())
    renderApp('/book/booked/appt-1')
    expect(await screen.findByRole('heading', { level: 2, name: 'See you on Thursday 12 November.' })).toBeVisible()
  })

  it('FE-A11Y-07: the progress blocks animate only when motion is allowed', async () => {
    answerAppointment(appointmentFixture())
    renderApp('/book/booked/appt-1')
    await screen.findByRole('heading', { level: 1, name: "You're booked" })
    expect(document.querySelector('.progress-blocks')).not.toHaveAttribute('data-animate')
  })

  it('FE-A11Y-07: with motion allowed the blocks fill in turn', async () => {
    allowMotion()
    answerAppointment(appointmentFixture())
    renderApp('/book/booked/appt-1')
    await screen.findByRole('heading', { level: 1, name: "You're booked" })
    expect(document.querySelector('.progress-blocks')).toHaveAttribute('data-animate')
  })
})
