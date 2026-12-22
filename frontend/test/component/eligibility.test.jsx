import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'
import { meAs } from '../support/fixtures/me.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { renderApp } from '../support/renderApp.jsx'
import { API, server } from '../support/server.js'

const answerMe = (state, overrides) => server.use(http.get(`${API}/me`, () => HttpResponse.json(meAs(state, overrides))))
const phoneLink = () => within(screen.getByRole('main')).getByRole('link', { name: '(868) 752-3174' })
// F4: a client who can book reaches the first booking step
const FLOW = { level: 1, name: 'Choose a service' }

beforeEach(() => setTestSession({ user: { id: 'user_new' } }))

describe('the /book eligibility gate (F3)', () => {
  it('FE-ELIG-01: no application -> sent to /apply', async () => {
    answerMe('none')
    const { router } = renderApp('/book')
    await waitFor(() => expect(router.state.location.pathname).toBe('/apply'))
  })

  it('FE-ELIG-02: pending -> "Thanks, Shani", the date sent, no booking button', async () => {
    answerMe('pending')
    renderApp('/book')
    expect(await screen.findByRole('heading', { level: 1, name: 'Thanks, Shani' })).toBeVisible()
    expect(screen.getByText('Teion is reviewing your details')).toBeVisible()
    expect(screen.getByText(/Sent Friday 30 October\./)).toBeVisible()
    expect(screen.getByRole('heading', { level: 2, name: 'While you wait' })).toBeVisible()
    expect(within(screen.getByRole('main')).queryByRole('button')).toBeNull()
    expect(screen.queryByRole('heading', FLOW)).toBeNull()
    expect(screen.getByRole('link', { name: 'See services' })).toHaveAttribute('href', '/#services')
    expect(phoneLink()).toHaveAttribute('href', 'tel:+18687523174')
  })

  it('FE-ELIG-03: rejected -> the call-us sentence, never the private reason', async () => {
    answerMe('rejected', { client: { decisionReason: 'Too far away' } })
    renderApp('/book')
    expect(await screen.findByText(/Online booking isn't available for your account\. If you have questions, please call/)).toBeVisible()
    expect(screen.getByRole('heading', { level: 1, name: 'Book an appointment' })).toBeVisible()
    expect(phoneLink()).toHaveAttribute('href', 'tel:+18687523174')
    expect(screen.queryByText(/too far away/i)).toBeNull()
  })

  it('FE-ELIG-04: suspended -> paused, with the phone link', async () => {
    answerMe('suspended')
    renderApp('/book')
    expect(await screen.findByText(/Online booking is paused for your account\. Please call/)).toBeVisible()
    expect(phoneLink()).toHaveAttribute('href', 'tel:+18687523174')
  })

  it('FE-ELIG-05: window closed with a date -> when it opens, in Trinidad time, and the standby link', async () => {
    answerMe('windowClosed')
    renderApp('/book')
    expect(
      await screen.findByText(/^Welcome! New-client bookings open on Monday 9 November at 9 AM \(Trinidad time\)\./),
    ).toBeVisible()
    expect(screen.getByRole('link', { name: 'Join the standby list' })).toHaveAttribute('href', '/account/standby')
  })

  it('FE-ELIG-06: window not set -> "hasn\'t been set yet" and the standby link', async () => {
    answerMe('windowUnset')
    renderApp('/book')
    expect(await screen.findByText(/hasn't been set yet/)).toBeVisible()
    expect(screen.getByRole('link', { name: 'Join the standby list' })).toHaveAttribute('href', '/account/standby')
  })

  it('FE-ELIG-07: three upcoming -> the limit sentence, "3 of 3 used" and the appointments link', async () => {
    answerMe('limitUpcoming')
    renderApp('/book')
    expect(await screen.findByText(/You have 3 upcoming appointments, the most you can hold at once\./)).toBeVisible()
    expect(screen.getByText('3 of 3 used')).toBeVisible()
    expect(screen.getByRole('link', { name: 'See my appointments' })).toHaveAttribute('href', '/account/appointments')
  })

  it('FE-ELIG-07b: a full new-client period is not read as "3 upcoming" (Review Focus 1)', async () => {
    answerMe('periodFull')
    renderApp('/book')
    expect(await screen.findByText(/All new-client places in this period are taken\./)).toBeVisible()
    expect(screen.queryByText(/upcoming appointments/)).toBeNull()
    expect(screen.queryByText(/of 3 used/)).toBeNull()
  })

  it('FE-ELIG-08: a returning client reaches the service step', async () => {
    answerMe('returning')
    renderApp('/book')
    expect(await screen.findByRole('heading', FLOW)).toBeVisible()
    expect(screen.queryByText(/new-client/i)).toBeNull()
  })

  it('FE-ELIG-09 (first half): an approved new client inside an open window reaches the service step', async () => {
    answerMe('windowOpen')
    renderApp('/book')
    expect(await screen.findByRole('heading', FLOW)).toBeVisible()
    expect(screen.queryByText(/new-client/i)).toBeNull()
  })

  it('FE-ELIG-11: /me failing shows the error and Try again, stays on /book, and recovers (Review Focus 2)', async () => {
    let healthy = false
    server.use(
      http.get(`${API}/me`, () =>
        healthy ? HttpResponse.json(meAs('returning')) : HttpResponse.json({ error: { code: 'INTERNAL' } }, { status: 500 })),
    )
    const { router, user } = renderApp('/book')
    // The query policy retries a 5xx twice (about 1 s then 2 s) before the error shows
    const retry = await screen.findByRole('button', { name: 'Try again' }, { timeout: 6000 })
    expect(screen.getByText('Something went wrong on our side. Please try again in a minute.')).toBeVisible()
    expect(router.state.location.pathname).toBe('/book')
    expect(within(screen.getByRole('main')).queryByRole('textbox')).toBeNull()
    healthy = true
    await user.click(retry)
    expect(await screen.findByRole('heading', FLOW)).toBeVisible()
  }, 10_000)

  it('FE-ELIG-11: a network failure says the booking system cannot be reached', async () => {
    server.use(http.get(`${API}/me`, () => HttpResponse.error()))
    const { router } = renderApp('/book')
    expect(await screen.findByText(/Can't reach the booking system right now/, {}, { timeout: 6000 })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible()
    expect(router.state.location.pathname).toBe('/book')
  }, 10_000)

  it('while /me loads, shows the skeleton and no status text', async () => {
    server.use(http.get(`${API}/me`, () => new Promise(() => {})))
    renderApp('/book')
    const skeleton = await screen.findByRole('status', { name: 'Loading' })
    expect(skeleton).toBeVisible()
    expect(within(document.body).queryByText(/Choose a service/)).toBeNull()
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull()
  })
})
