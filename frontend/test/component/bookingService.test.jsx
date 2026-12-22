// F4 Task 2: the booking shell and the service step (FE-SUM-05/07/08, FE-ERR-02/08).
import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pinDate } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { meAs } from '../support/fixtures/me.js'
import { servicesFixture } from '../support/fixtures/services.js'
import { renderApp } from '../support/renderApp.jsx'
import { API, server } from '../support/server.js'
import { setWide } from '../support/viewport.js'

const main = () => within(screen.getByRole('main'))
const services = (data) => server.use(http.get(`${API}/services`, () => HttpResponse.json({ data })))

beforeEach(() => {
  pinDate()
  setTestSession({ user: { id: 'user_new' } })
  server.use(http.get(`${API}/me`, () => HttpResponse.json(meAs('returning'))))
})
afterEach(() => vi.useRealTimers())

describe('the service step', () => {
  it('FE-SUM-07: each row is a link naming the service, its length and its price', async () => {
    renderApp('/book')
    const row = await screen.findByRole('link', { name: /^Hair Styling, 1 hour, TTD 250/ })
    expect(row).toHaveAttribute('href', '/book?service=svc-hair-styling')
    // Pricing part 1 (P1-Q): the consultation is its own row under the groups
    expect(screen.getByRole('link', { name: /^Not sure what you need\W+A 30-minute consultation, Free/ })).toHaveAttribute('href', '/book?service=svc-consultation')
  })

  it('FE-SUM-07: a service with no price says so', async () => {
    const data = servicesFixture().data.map((s) => (s.id === 'svc-hair-color' ? { ...s, priceCents: null } : s))
    services(data)
    renderApp('/book')
    expect(await screen.findByRole('link', { name: /^Hair Color, 2 hours, Price on request/ })).toBeVisible()
  })

  it('FE-SUM-08: payment is taken at the salon, and there is no payment form', async () => {
    renderApp('/book')
    expect(await screen.findByText('Prices can go up on the day, depending on your hair. You pay at the salon.')).toBeVisible()
    expect(document.querySelector('input[autocomplete^="cc-"]')).toBeNull()
    expect(main().queryByText(/card/i)).toBeNull()
  })

  it('shows one title, "Step 1 of 4" and a Back link home on a phone', async () => {
    renderApp('/book')
    expect(await screen.findByRole('heading', { level: 1, name: 'Choose a service' })).toBeVisible()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    const steps = screen.getByRole('navigation', { name: 'Booking steps' })
    expect(within(steps).getByText('Step 1 of 4')).toBeVisible()
    expect(within(steps).getByRole('link', { name: /Back/ })).toHaveAttribute('href', '/')
  })

  it('counts two steps on a wide screen (F4-B)', async () => {
    setWide()
    renderApp('/book')
    const steps = await screen.findByRole('navigation', { name: 'Booking steps' })
    expect(within(steps).getByText('Step 1 of 2')).toBeVisible()
  })

  it('choosing a service moves to the day step (phone)', async () => {
    const { router, user } = renderApp('/book')
    await user.click(await screen.findByRole('link', { name: /^Hair Styling/ }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Choose a day' })).toBeVisible()
    expect(router.state.location.search).toBe('?service=svc-hair-styling')
  })

  it('choosing a service on a wide screen opens the day and time screen', async () => {
    setWide()
    const { user } = renderApp('/book')
    await user.click(await screen.findByRole('link', { name: /^Hair Styling/ }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Choose a day and time' })).toBeVisible()
  })

  it('Review Focus 1: an unknown service in the URL says so, then lists the services', async () => {
    renderApp('/book?service=nope')
    expect(await screen.findByText("That service isn't available online. Please choose another.")).toBeVisible()
    expect(screen.getByRole('heading', { level: 1, name: 'Choose a service' })).toBeVisible()
    expect(screen.getByRole('link', { name: /^Hair Styling/ })).toBeVisible()
  })

  it('no services: says to call', async () => {
    services([])
    renderApp('/book')
    expect(await screen.findByText(/No services are open for online booking\. Please call/)).toBeVisible()
    expect(main().getByRole('link', { name: '(868) 752-3174' })).toHaveAttribute('href', 'tel:+18687523174')
  })

  it('FE-ERR-02 / FE-ERR-08: a failing list shows the message, Try again and the reference only', async () => {
    let healthy = false
    server.use(
      http.get(`${API}/services`, () =>
        healthy
          ? HttpResponse.json(servicesFixture())
          : HttpResponse.json({ error: { code: 'INTERNAL' } }, { status: 500, headers: { 'X-Request-Id': 'req-1' } })),
    )
    // The query policy waits between its two retries; let real time pass
    vi.useRealTimers()
    const { user } = renderApp('/book')
    const retry = await screen.findByRole('button', { name: 'Try again' }, { timeout: 6000 })
    const alert = screen.getByRole('alert')
    expect(within(alert).getByText('Something went wrong on our side. Please try again in a minute.')).toBeVisible()
    expect(within(alert).getByText('Error details')).toBeVisible()
    expect(alert.textContent).toContain('Reference req-1')
    expect(alert.textContent).not.toMatch(/\{|"code"/)
    healthy = true
    await user.click(retry)
    expect(await screen.findByRole('link', { name: /^Hair Styling/ })).toBeVisible()
  }, 10_000)

  it('a deep link while the services fail shows the error and Try again, not a blank screen (final review)', async () => {
    let healthy = false
    server.use(
      http.get(`${API}/services`, () =>
        healthy ? HttpResponse.json(servicesFixture()) : HttpResponse.json({ error: { code: 'INTERNAL' } }, { status: 500 })),
    )
    const { user } = renderApp('/book?service=svc-hair-styling&date=2026-11-12')
    const retry = await screen.findByRole('button', { name: 'Try again' }, { timeout: 6000 })
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong on our side.')
    healthy = true
    await user.click(retry)
    expect(await screen.findByRole('radiogroup')).toBeInTheDocument()
  }, 10_000)

  it('FE-SUM-05: a 60-character name is shown in full in its row, and a 500-character description on the next step', async () => {
    const name = 'Silk press with trim, deep conditioning treatment and style'
    const description = 'D'.repeat(500)
    services([{ ...servicesFixture().data[0], name, description }])
    const { user } = renderApp('/book')
    const row = await screen.findByRole('link', { name: new RegExp(`^${name}`) })
    expect(row.textContent).toContain(name)
    // Pricing part 1 (P1-Q): no descriptions in the list; the next step's band line has it
    expect(row.textContent).not.toContain(description)
    await user.click(row)
    expect(await screen.findByText(description)).toBeVisible()
  })
})

describe('the gate still decides first', () => {
  it('a pending client never sees the service list', async () => {
    server.use(http.get(`${API}/me`, () => HttpResponse.json(meAs('pending'))))
    renderApp('/book')
    expect(await screen.findByRole('heading', { level: 1, name: 'Thanks, Shani' })).toBeVisible()
    await waitFor(() => expect(screen.queryByRole('link', { name: /^Hair Styling/ })).toBeNull())
  })
})
