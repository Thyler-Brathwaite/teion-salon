// F4 Task 6: submitting, retries and recovery (FE-BKG-01..09, FE-CONF-01..05, FE-ERR-01, 05..08, FE-CNS-05,
// FE-TIME-07, FE-ELIG-09b).
import { screen, waitFor, within } from '@testing-library/react'
import { delay, http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pinDate, pinTimers } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { appointmentFixture } from '../support/fixtures/appointments.js'
import { dayFixture, DEFAULT_TIMES, salonInstant } from '../support/fixtures/availability.js'
import { meAs } from '../support/fixtures/me.js'
import { renderApp } from '../support/renderApp.jsx'
import { API, requests, server } from '../support/server.js'
import { setWide } from '../support/viewport.js'
import { useSubmitBooking } from '../../src/features/booking/useSubmitBooking.js'

const T1100 = salonInstant('2026-11-12', '11:00')
const T1230 = salonInstant('2026-11-12', '12:30')
// A consultation starts from Colour, so "What's it for?" is answered (pricing part 1)
const CHECK = (service = 'svc-hair-styling', time = T1100) =>
  `/book?service=${service}&date=2026-11-12&time=${encodeURIComponent(time)}&step=check${service === 'svc-consultation' ? '&about=colour' : ''}`
const UUID = /^[0-9a-f-]{36}$/
// `me`: what GET /me answers from the moment this reply is sent (the server's state changed meanwhile)
const error = (status, code, extra = {}) => ({
  status,
  body: { error: { code, message: extra.message, details: extra.details } },
  headers: extra.headers,
  me: extra.me,
})
let meState = 'returning'

// POST /me/appointments answers each scripted reply in turn; 'net' is a network failure.
// Records { body, key } per attempt.
function scriptPosts(...replies) {
  const posts = []
  server.use(
    http.post(`${API}/me/appointments`, async ({ request }) => {
      posts.push({ body: await request.json(), key: request.headers.get('Idempotency-Key') })
      const r = replies.length > 1 ? replies.shift() : replies[0]
      if (r === 'net') return HttpResponse.error()
      if (r === 'ok') return HttpResponse.json(appointmentFixture(), { status: 201 })
      if (r === 'slow-ok') {
        await delay(200)
        return HttpResponse.json(appointmentFixture(), { status: 201 })
      }
      if (r.me) meState = r.me
      return HttpResponse.json(r.body, { status: r.status, headers: r.headers })
    }),
  )
  return posts
}
const bookButton = () => within(screen.getByRole('region', { name: 'Your choice' })).getByRole('button')
const timer = { userOptions: { advanceTimers: vi.advanceTimersByTime } }
const asked = (path) => requests.filter((r) => r.path.endsWith(path)).length
const answerMe = (state) => {
  meState = state
  server.use(http.get(`${API}/me`, () => HttpResponse.json(meAs(meState))))
}

beforeEach(() => {
  setTestSession({ user: { id: 'user_new' } })
  answerMe('returning')
})
afterEach(() => vi.useRealTimers())

describe('booking', () => {
  beforeEach(() => pinDate())

  it('FE-BKG-01: sends the service and the exact start, with a key; a 201 opens Booked', async () => {
    const posts = scriptPosts('ok')
    const { router, user } = renderApp(CHECK())
    await user.click(await screen.findByRole('button', { name: 'Book appointment' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/book/booked/appt-1'))
    expect(posts).toHaveLength(1)
    expect(posts[0].body).toEqual({ serviceId: 'svc-hair-styling', startAt: T1100 })
    expect(posts[0].key).toMatch(UUID)
    expect(await screen.findByText("You're booked.")).toBeInTheDocument()
    expect(sessionStorage.getItem(`teion:idem:book:svc-hair-styling:${T1100}:-`)).toBeNull()
  })

  it('FE-BKG-01: /me is asked for again and every availability answer goes stale after booking', async () => {
    scriptPosts('ok')
    const { queryClient, router, user } = renderApp('/book?service=svc-hair-styling&date=2026-11-12')
    await user.click(await screen.findByRole('radio', { name: '11:00 AM' }))
    await user.click(within(screen.getByRole('region', { name: 'Your choice' })).getByRole('button', { name: 'Continue' }))
    const meBefore = asked('/me')
    await user.click(await screen.findByRole('button', { name: 'Book appointment' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/book/booked/appt-1'))
    await waitFor(() => expect(asked('/me')).toBeGreaterThan(meBefore))
    const day = queryClient.getQueryState(['availability', 'day', 'svc-hair-styling', '2026-11-12'])
    expect(day.isInvalidated).toBe(true)
  })

  it('FE-TIME-07: the start is sent exactly as the API wrote it', async () => {
    const odd = '2026-11-12T15:00:00+00:00'
    const posts = scriptPosts('ok')
    const { user } = renderApp(CHECK('svc-hair-styling', odd))
    await user.click(await screen.findByRole('button', { name: 'Book appointment' }))
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].body.startAt).toBe(odd)
  })

  it('FE-BKG-02: a double click sends exactly one request', async () => {
    const posts = scriptPosts('ok')
    const { user } = renderApp(CHECK())
    await user.dblClick(await screen.findByRole('button', { name: 'Book appointment' }))
    await waitFor(() => expect(posts).toHaveLength(1))
    await new Promise((r) => setTimeout(r, 50))
    expect(posts).toHaveLength(1)
  })

  it('FE-BKG-02: a second call after a fast success never books again', async () => {
    // Under load, the first booking can finish before a double tap's second tap lands, while the
    // old button is still on screen. That tap must not book again with a fresh key.
    const posts = scriptPosts('ok')
    function Harness() {
      const submit = useSubmitBooking({ service: { id: 'svc-hair-styling' }, date: '2026-11-12', startAt: T1100 })
      return (
        <button
          type="button"
          onClick={async () => {
            await submit.book('')
            await submit.book('')
          }}
        >
          twice
        </button>
      )
    }
    const { user } = renderApp('/x', { routes: [{ path: '/x', element: <Harness /> }, { path: '*', element: <p>left</p> }] })
    await user.click(await screen.findByRole('button', { name: 'twice' }))
    expect(await screen.findByText('left')).toBeInTheDocument()
    await new Promise((r) => setTimeout(r, 50))
    expect(posts).toHaveLength(1)
  })

  it('FE-BKG-02: Enter in the note then a click sends exactly one request', async () => {
    // A slow answer, so the second click lands while the first is still sending
    const posts = scriptPosts('slow-ok')
    const { user } = renderApp(CHECK('svc-consultation'))
    const note = await screen.findByRole('textbox')
    await user.type(note, 'Hi{Enter}')
    await user.click(bookButton())
    await user.click(bookButton())
    await new Promise((r) => setTimeout(r, 50))
    expect(posts).toHaveLength(1)
  })

  it('FE-BKG-03: while sending the button reads "Booking…"; after a refusal it comes back', async () => {
    let release
    const gate = new Promise((r) => (release = r))
    server.use(
      http.post(`${API}/me/appointments`, async () => {
        await gate
        return HttpResponse.json({ error: { code: 'SLOT_MISALIGNED', message: 'M' } }, { status: 422 })
      }),
    )
    const { user } = renderApp(CHECK())
    await user.click(await screen.findByRole('button', { name: 'Book appointment' }))
    const pending = await screen.findByRole('button', { name: 'Booking…' })
    expect(pending).toBeDisabled()
    release()
    expect(await screen.findByText('M')).toBeVisible()
  })

  it('FE-BKG-05: a key stored before a reload is reused, and the replayed 201 opens Booked', async () => {
    const stored = '11111111-2222-4333-8444-555555555555'
    sessionStorage.setItem(`teion:idem:book:svc-hair-styling:${T1100}:-`, stored)
    const posts = scriptPosts('ok')
    const { router, user } = renderApp(CHECK())
    await user.click(await screen.findByRole('button', { name: 'Book appointment' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/book/booked/appt-1'))
    expect(posts[0].key).toBe(stored)
  })

  it('FE-BKG-08: a new time after a conflict gets a new key', async () => {
    const posts = scriptPosts(error(409, 'SLOT_UNAVAILABLE'), 'ok')
    const { user } = renderApp(CHECK())
    await user.click(await screen.findByRole('button', { name: 'Book appointment' }))
    await user.click(await screen.findByRole('radio', { name: '12:30 PM' }))
    await user.click(within(screen.getByRole('region', { name: 'Your choice' })).getByRole('button', { name: 'Continue' }))
    await user.click(await screen.findByRole('button', { name: 'Book appointment' }))
    await waitFor(() => expect(posts).toHaveLength(2))
    expect(posts[1].body.startAt).toBe(T1230)
    expect(posts[1].key).not.toBe(posts[0].key)
  })

  it('FE-BKG-09 / FE-ELIG-09b: a limit refusal shows the status screen and is not retried', async () => {
    const posts = scriptPosts(error(409, 'LIMIT_REACHED', { details: { limit: 'max_upcoming' }, me: 'limitUpcoming' }))
    const { user } = renderApp(CHECK())
    await user.click(await screen.findByRole('button', { name: 'Book appointment' }))
    expect(await screen.findByText(/You have 3 upcoming appointments/)).toBeVisible()
    expect(screen.getByText('3 of 3 used')).toBeVisible()
    expect(posts).toHaveLength(1)
  })

  it('FE-ELIG-09b: a closed new-client period at submit shows when it opens', async () => {
    scriptPosts(error(403, 'NEW_CLIENT_WINDOW_CLOSED', { details: { nextWindowOpensAt: '2026-11-09T13:00:00Z' }, me: 'windowClosed' }))
    const { user } = renderApp(CHECK())
    await user.click(await screen.findByRole('button', { name: 'Book appointment' }))
    expect(await screen.findByText(/New-client bookings open on Monday 9 November at 9 AM \(Trinidad time\)\./)).toBeVisible()
  })

  it('FE-ERR-07: suspended meanwhile -> the paused screen', async () => {
    scriptPosts(error(403, 'CLIENT_NOT_APPROVED', { details: { status: 'suspended' }, me: 'suspended' }))
    const { user } = renderApp(CHECK())
    await user.click(await screen.findByRole('button', { name: 'Book appointment' }))
    expect(await screen.findByText(/Online booking is paused for your account/)).toBeVisible()
  })

  it('FE-CONF-01/02: a taken time returns to the times with the notice focused and a toast', async () => {
    scriptPosts(error(409, 'SLOT_UNAVAILABLE'))
    const { router, user } = renderApp(CHECK())
    await user.click(await screen.findByRole('button', { name: 'Book appointment' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Choose a time' })).toBeVisible()
    const params = new URLSearchParams(router.state.location.search)
    expect([params.get('service'), params.get('date'), params.get('time')]).toEqual(['svc-hair-styling', '2026-11-12', null])
    const notice = screen.getByText('That time was just booked by someone else. Here are the times still open on Thu 12 Nov.')
    await waitFor(() => expect(notice.closest('[tabindex="-1"]')).toBe(document.activeElement))
    expect(await screen.findByText('That time was just booked.')).toBeInTheDocument()
  })

  it('FE-CONF-02: the day is asked for again, and the month when the client goes back to it', async () => {
    let days = 0
    let months = 0
    server.use(
      http.get(`${API}/availability/day`, () => {
        days += 1
        return HttpResponse.json(dayFixture('2026-11-12'))
      }),
    )
    scriptPosts(error(409, 'SLOT_UNAVAILABLE'))
    const { user } = renderApp(CHECK())
    await user.click(await screen.findByRole('button', { name: 'Book appointment' }))
    await screen.findByRole('radio', { name: '12:30 PM' })
    expect(days).toBeGreaterThanOrEqual(1)
    server.use(
      http.get(`${API}/availability/month`, ({ request }) => {
        if (new URL(request.url).searchParams.get('month') === '2026-11') months += 1
        return HttpResponse.json({ month: '2026-11', timezone: 'America/Port_of_Spain', days: [] })
      }),
    )
    await user.click(screen.getByRole('link', { name: /Back/ }))
    await waitFor(() => expect(months).toBe(1))
  })

  it('FE-CONF-03: the taken time stays as a disabled "Just taken" chip until another is picked', async () => {
    server.use(
      http.get(`${API}/availability/day`, () =>
        HttpResponse.json(dayFixture('2026-11-12', DEFAULT_TIMES.filter((t) => t !== '11:00')))),
    )
    scriptPosts(error(409, 'SLOT_UNAVAILABLE'))
    const { user } = renderApp(CHECK())
    await user.click(await screen.findByRole('button', { name: 'Book appointment' }))
    const taken = await screen.findByRole('radio', { name: /11:00 AM, just taken/i })
    expect(taken).toBeDisabled()
    await user.click(screen.getByRole('radio', { name: '12:30 PM' }))
    await waitFor(() => expect(screen.queryByRole('radio', { name: /just taken/i })).toBeNull())
  })

  it('FE-CONF-03: with the taken time in the afternoon, an empty morning still says so (mockup #conflict; final review)', async () => {
    server.use(http.get(`${API}/availability/day`, () => HttpResponse.json(dayFixture('2026-11-12', ['13:00', '13:30']))))
    scriptPosts(error(409, 'SLOT_UNAVAILABLE'))
    const { user } = renderApp(CHECK('svc-hair-styling', T1230))
    await user.click(await screen.findByRole('button', { name: 'Book appointment' }))
    expect(await screen.findByRole('radio', { name: /12:30 PM, just taken/i })).toBeDisabled()
    expect(screen.getByText('No morning times left.')).toBeVisible()
  })

  it('FE-CONF-04: nothing left that day -> choose another day and the standby list', async () => {
    server.use(http.get(`${API}/availability/day`, () => HttpResponse.json(dayFixture('2026-11-12', []))))
    scriptPosts(error(409, 'SLOT_UNAVAILABLE'))
    const { user } = renderApp(CHECK())
    await user.click(await screen.findByRole('button', { name: 'Book appointment' }))
    expect(await screen.findByText('No times left that day.')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Choose another day' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Join the standby list for this day' })).toBeVisible()
  })

  it.each(['SLOT_IN_PAST', 'OUTSIDE_OPENING_HOURS', 'SLOT_MISALIGNED'])(
    'FE-CONF-05: %s shows the server message on the times, service and day kept',
    async (code) => {
      scriptPosts(error(422, code, { message: `Server says ${code}` }))
      const { router, user } = renderApp(CHECK())
      await user.click(await screen.findByRole('button', { name: 'Book appointment' }))
      expect(await screen.findByText(`Server says ${code}`)).toBeVisible()
      expect(screen.getByRole('heading', { level: 1, name: 'Choose a time' })).toBeVisible()
      expect(router.state.location.search).toBe('?service=svc-hair-styling&date=2026-11-12')
      expect(screen.queryByRole('radio', { name: /just taken/i })).toBeNull()
    },
  )

  it('FE-ERR-05: a service withdrawn at submit returns to the list with the message', async () => {
    scriptPosts(error(422, 'SERVICE_UNAVAILABLE', { message: 'That service is no longer available.' }))
    const { user } = renderApp(CHECK())
    await user.click(await screen.findByRole('button', { name: 'Book appointment' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Choose a service' })).toBeVisible()
    expect(screen.getByText('That service is no longer available.')).toBeVisible()
  })

  it('FE-ERR-06: too little notice shows the message and the phone number', async () => {
    scriptPosts(error(422, 'INSUFFICIENT_NOTICE', { message: 'That time is too soon to book online. Please call us.' }))
    const { user } = renderApp(CHECK())
    await user.click(await screen.findByRole('button', { name: 'Book appointment' }))
    const notice = await screen.findByText(/That time is too soon to book online/)
    expect(within(notice.closest('[tabindex="-1"]')).getByRole('link', { name: '(868) 752-3174' })).toHaveAttribute(
      'href',
      'tel:+18687523174',
    )
  })

  it('FE-ERR-08: a server error shows only text and the reference', async () => {
    server.use(
      http.post(`${API}/me/appointments`, () => new HttpResponse('<html>oops</html>', { status: 500, headers: { 'X-Request-Id': 'req-9' } })),
    )
    const { user } = renderApp(CHECK())
    await user.click(await screen.findByRole('button', { name: 'Book appointment' }))
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('Something went wrong on our side. Please try again in a minute.')).toBeVisible()
    expect(alert.textContent).toContain('Reference req-9')
    expect(document.body.textContent).not.toMatch(/<html>|\{|"code"/)
  })

  it('FE-CNS-05: line breaks become spaces; an empty note is left out', async () => {
    const posts = scriptPosts('ok')
    const { user } = renderApp(CHECK('svc-consultation'))
    const note = await screen.findByRole('textbox')
    note.focus()
    await user.paste('a\nb')
    await user.click(bookButton())
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].body.notes).toBe('a b')
  })

  it('a note typed for a consultation is never sent with another service (final review)', async () => {
    const posts = scriptPosts('ok')
    const { router, user } = renderApp(CHECK('svc-consultation'))
    await user.type(await screen.findByRole('textbox'), 'wig for a wedding')
    // Change service without leaving the flow
    await router.navigate(CHECK())
    await screen.findByText('Hair Styling')
    // Pricing part 1: every service has the note, and this one starts empty
    expect(screen.getByRole('textbox')).toHaveValue('')
    await user.click(bookButton())
    await waitFor(() => expect(posts).toHaveLength(1))
    expect('notes' in posts[0].body).toBe(false)
    // Back to the consultation: the note was for the other visit and is gone
  })

  it('FE-CNS-05: no notes key when the note is empty', async () => {
    const posts = scriptPosts('ok')
    const { user } = renderApp(CHECK('svc-consultation'))
    await screen.findByRole('textbox')
    await user.click(bookButton())
    await waitFor(() => expect(posts).toHaveLength(1))
    expect('notes' in posts[0].body).toBe(false)
  })

  it('a note the server refuses shows on the field', async () => {
    scriptPosts(error(400, 'VALIDATION_FAILED', { details: { fields: [{ location: 'body', path: 'notes', message: 'Too long' }] } }))
    const { user } = renderApp(CHECK('svc-consultation'))
    await user.type(await screen.findByRole('textbox'), 'x')
    await user.click(bookButton())
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveAttribute('aria-invalid', 'true'))
  })

  it('wide: the card books; a conflict shows the notice above the times and empties the card', async () => {
    setWide()
    const posts = scriptPosts(error(409, 'SLOT_UNAVAILABLE'))
    const { user } = renderApp('/book?service=svc-hair-styling&date=2026-11-12')
    await user.click(await screen.findByRole('radio', { name: '11:00 AM' }))
    const card = screen.getByRole('region', { name: 'Your appointment' })
    await user.click(within(card).getByRole('button', { name: 'Book appointment' }))
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(await screen.findByText(/That time was just booked by someone else/)).toBeVisible()
    expect(within(card).getByText('Choose a time to see your appointment here.')).toBeVisible()
  })
})

describe('booking with timers', () => {
  it('FE-BKG-04: a network error is retried once after 1.5 s, then Try again, all with the same key', async () => {
    const clock = pinTimers()
    const posts = scriptPosts('net', 'net', 'ok')
    const { router, user } = renderApp(CHECK(), timer)
    await user.click(await screen.findByRole('button', { name: 'Book appointment' }))
    await waitFor(() => expect(posts).toHaveLength(1))
    await clock.advance(1500)
    await waitFor(() => expect(posts).toHaveLength(2))
    const retry = await screen.findByRole('button', { name: 'Try again' })
    expect(screen.getByText(/Can't reach the booking system right now/)).toBeVisible()
    await user.click(retry)
    await waitFor(() => expect(router.state.location.pathname).toBe('/book/booked/appt-1'))
    expect(new Set(posts.map((p) => p.key)).size).toBe(1)
  })

  it('FE-BKG-06: a busy diary is retried with the same key and says so', async () => {
    const clock = pinTimers()
    const posts = scriptPosts(error(503, 'BOOKING_BUSY_RETRY'), 'ok')
    const { router, user } = renderApp(CHECK(), timer)
    await user.click(await screen.findByRole('button', { name: 'Book appointment' }))
    expect(await screen.findByText('The diary is busy. Trying again…')).toBeVisible()
    await clock.advance(1500)
    await waitFor(() => expect(router.state.location.pathname).toBe('/book/booked/appt-1'))
    expect(posts[0].key).toBe(posts[1].key)
  })

  it('FE-BKG-07: a request still in progress is asked again after 1 and 2 s, "Still confirming…"', async () => {
    const clock = pinTimers()
    const posts = scriptPosts(error(409, 'REQUEST_IN_PROGRESS'), error(409, 'REQUEST_IN_PROGRESS'), 'ok')
    const { router, user } = renderApp(CHECK(), timer)
    await user.click(await screen.findByRole('button', { name: 'Book appointment' }))
    expect(await screen.findByText('Still confirming your booking…')).toBeVisible()
    await clock.advance(1000)
    await waitFor(() => expect(posts).toHaveLength(2))
    await clock.advance(2000)
    await waitFor(() => expect(router.state.location.pathname).toBe('/book/booked/appt-1'))
    expect(new Set(posts.map((p) => p.key)).size).toBe(1)
  })

  it('FE-CNS-05: changing the note after a failure makes a new key', async () => {
    const clock = pinTimers()
    const posts = scriptPosts('net', 'net', 'ok')
    const { user } = renderApp(CHECK('svc-consultation'), timer)
    const note = await screen.findByRole('textbox')
    await user.type(note, 'first')
    await user.click(bookButton())
    await clock.advance(1500)
    await screen.findByRole('button', { name: 'Try again' })
    await user.type(note, ' more')
    await user.click(bookButton())
    await waitFor(() => expect(posts).toHaveLength(3))
    expect(posts[2].key).not.toBe(posts[0].key)
    expect(posts[2].body.notes).toBe('first more')
  })

  it.each([
    ['24', 'Too many tries. Please wait 24 seconds.', 24],
    [null, 'Too many tries. Please wait 60 seconds.', 60],
    ['600', 'Too many tries. Please wait about 10 minutes.', 600],
  ])('FE-ERR-01 (Review Focus 4): Retry-After %s', async (header, text, seconds) => {
    const clock = pinTimers()
    const posts = scriptPosts(error(429, 'RATE_LIMITED', { headers: header ? { 'Retry-After': header } : {} }))
    const { user } = renderApp(CHECK(), timer)
    await user.click(await screen.findByRole('button', { name: 'Book appointment' }))
    expect(await screen.findByText(text)).toBeVisible()
    expect(bookButton()).toBeDisabled()
    // Fake time also runs with real time, so leave slack for a loaded machine
    await clock.advance(seconds * 1000 - 5000)
    expect(bookButton()).toBeDisabled()
    await clock.advance(6000)
    await waitFor(() => expect(bookButton()).toBeEnabled())
    expect(posts).toHaveLength(1)
  })
})
