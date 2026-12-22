// F5 Task 6: the unknown-outcome check (owner decision 2026-11-06, F5-Q; FE-BKG-12a..f).
import { act, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pinTimers } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { appointmentFixture } from '../support/fixtures/appointments.js'
import { salonInstant } from '../support/fixtures/availability.js'
import { meAs } from '../support/fixtures/me.js'
import { renderApp } from '../support/renderApp.jsx'
import { API, server } from '../support/server.js'

const T1100 = salonInstant('2026-11-12', '11:00')
const T1230 = salonInstant('2026-11-12', '12:30')
// A consultation starts from Colour, so "What's it for?" is answered (pricing part 1)
const CHECK = (time, service = 'svc-hair-styling') =>
  `/book?service=${service}&date=2026-11-12&time=${encodeURIComponent(time)}&step=check${service === 'svc-consultation' ? '&about=colour' : ''}`
const WENT_THROUGH = 'It looks like your Thu 12 Nov, 11:00 AM booking went through.'
const COULDNT_CHECK = "We couldn't check whether your earlier booking went through. Please try again."
const timer = { userOptions: { advanceTimers: vi.advanceTimersByTime } }
const STORE = 'teion:unknown-booking'

let posts
let checks
let upcoming
let checkFails
beforeEach(() => {
  sessionStorage.clear()
  setTestSession({ user: { id: 'user_new' } })
  posts = []
  checks = []
  upcoming = []
  checkFails = false
  server.use(
    http.get(`${API}/me`, () => HttpResponse.json(meAs('returning'))),
    http.get(`${API}/me/appointments`, ({ request }) => {
      checks.push(Object.fromEntries(new URL(request.url).searchParams))
      return checkFails ? HttpResponse.error() : HttpResponse.json({ data: upcoming, nextCursor: null })
    }),
  )
})
afterEach(() => vi.useRealTimers())

// POST /me/appointments: each reply in turn ('net' = network failure, 'ok' = 201 for the body's time).
function scriptPosts(...replies) {
  server.use(
    http.post(`${API}/me/appointments`, async ({ request }) => {
      const body = await request.json()
      posts.push({ body, key: request.headers.get('Idempotency-Key') })
      const r = replies.length > 1 ? replies.shift() : replies[0]
      if (r === 'net') return HttpResponse.error()
      return HttpResponse.json(appointmentFixture({ id: `appt-${posts.length}`, startAt: body.startAt }), { status: 201 })
    }),
  )
}

const book = (user) => user.click(screen.getByRole('button', { name: 'Book appointment' }))

// Book 11:00, lose both answers (the attempt and its automatic retry): an unknown outcome.
async function loseTheAnswer(clock, user) {
  await screen.findByRole('button', { name: 'Book appointment' })
  await book(user)
  await waitFor(() => expect(posts).toHaveLength(1))
  await clock.advance(1500)
  await screen.findByRole('button', { name: 'Try again' })
  expect(posts).toHaveLength(2)
}

describe('after a Book with an unknown outcome', () => {
  it('FE-BKG-12a: another time first checks; if the first went through, nothing is booked', async () => {
    const clock = pinTimers()
    scriptPosts('net', 'net', 'ok')
    const { router, user } = renderApp(CHECK(T1100), timer)
    await loseTheAnswer(clock, user)
    upcoming = [appointmentFixture()]
    await act(() => router.navigate(CHECK(T1230)))
    await book(user)
    expect(await screen.findByText(WENT_THROUGH)).toBeVisible()
    expect(checks.at(-1)).toEqual({ scope: 'upcoming', status: 'confirmed', limit: '100' })
    expect(posts).toHaveLength(2)
    expect(screen.getByRole('link', { name: 'See the booking' })).toHaveAttribute('href', '/account/appointments/appt-1')
    expect(sessionStorage.getItem(STORE)).toBeNull()
  })

  it('FE-BKG-12b: if it did not, the new time is booked with a new key', async () => {
    const clock = pinTimers()
    scriptPosts('net', 'net', 'ok')
    const { router, user } = renderApp(CHECK(T1100), timer)
    await loseTheAnswer(clock, user)
    await act(() => router.navigate(CHECK(T1230)))
    await book(user)
    await waitFor(() => expect(router.state.location.pathname).toBe('/book/booked/appt-3'))
    expect(checks).toHaveLength(1)
    expect(posts[2].body.startAt).toBe(T1230)
    expect(posts[2].key).not.toBe(posts[0].key)
    expect(sessionStorage.getItem(STORE)).toBeNull()
  })

  it('FE-BKG-12c: a failed check books nothing, says so, and checks again next time (Review Focus 4)', async () => {
    const clock = pinTimers()
    scriptPosts('net', 'net', 'ok')
    const { router, user } = renderApp(CHECK(T1100), timer)
    await loseTheAnswer(clock, user)
    checkFails = true
    await act(() => router.navigate(CHECK(T1230)))
    await book(user)
    expect(await screen.findByText(COULDNT_CHECK)).toBeVisible()
    expect(posts).toHaveLength(2)
    expect(sessionStorage.getItem(STORE)).not.toBeNull()
    checkFails = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/book/booked/appt-3'))
    expect(checks).toHaveLength(2)
  })

  it('FE-BKG-12d: Try again for the same time needs no check and reuses the key', async () => {
    const clock = pinTimers()
    scriptPosts('net', 'net', 'ok')
    const { router, user } = renderApp(CHECK(T1100), timer)
    await loseTheAnswer(clock, user)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/book/booked/appt-3'))
    expect(checks).toHaveLength(0)
    expect(new Set(posts.map((p) => p.key)).size).toBe(1)
    expect(sessionStorage.getItem(STORE)).toBeNull()
  })

  it('FE-BKG-12e: a changed consultation note at the same time also checks', async () => {
    const clock = pinTimers()
    scriptPosts('net', 'net', 'ok')
    const { user } = renderApp(CHECK(T1100, 'svc-consultation'), timer)
    await loseTheAnswer(clock, user)
    upcoming = [appointmentFixture({ service: { id: 'svc-consultation', name: 'Consultation', durationMinutes: 30, priceCents: 0, kind: 'consultation' } })]
    await user.type(screen.getByLabelText('Anything Teion should know? (optional)'), 'Colour')
    await book(user)
    expect(await screen.findByText(WENT_THROUGH)).toBeVisible()
    expect(posts).toHaveLength(2)
  })

  it('FE-BKG-12f: the remembered attempt survives a reload', async () => {
    pinTimers()
    scriptPosts('ok')
    sessionStorage.setItem(STORE, JSON.stringify({ serviceId: 'svc-hair-styling', startAt: T1100, intent: `book:svc-hair-styling:${T1100}:-` }))
    upcoming = [appointmentFixture()]
    const { user } = renderApp(CHECK(T1230), timer)
    await screen.findByRole('button', { name: 'Book appointment' })
    await book(user)
    expect(await screen.findByText(WENT_THROUGH)).toBeVisible()
    expect(posts).toHaveLength(0)
  })
})
