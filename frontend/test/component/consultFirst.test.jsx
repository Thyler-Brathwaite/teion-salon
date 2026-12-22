// Pricing part 1, Task 10: the screens for services that start with a consultation (FE-CNS-07..09, P1-P).
import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pinDate } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { meAs } from '../support/fixtures/me.js'
import { teionServicesFixture } from '../support/fixtures/services.js'
import { renderApp } from '../support/renderApp.jsx'
import { API, server } from '../support/server.js'
import { setPhone } from '../support/viewport.js'

const useList = (body) => server.use(http.get(`${API}/services`, () => HttpResponse.json(body)))

beforeEach(() => {
  pinDate()
  setPhone()
  setTestSession({ user: { id: 'user_ret' } })
  server.use(http.get(`${API}/me`, () => HttpResponse.json(meAs('returning'))))
  useList(teionServicesFixture())
})
afterEach(() => vi.useRealTimers())

const tile = () => screen.getByText('Consultation', { selector: '.service-name' }).closest('.consult-tile')

describe('FE-CNS-07: Colour', () => {
  it('tapping Colour opens its consultation screen', async () => {
    const { user, router } = renderApp('/book')
    await user.click(await screen.findByRole('link', { name: /^Colour,/ }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Colour' })).toBeVisible()
    expect(screen.getByText('Root touch-ups, all-over colour, highlights, balayage and grey blending')).toBeVisible()
    expect(screen.getByText('Colour starts with a consultation.')).toBeVisible()
    expect(screen.getByText(/Teion looks at your hair, you choose together, and he gives you the price\. Then he books your colour appointment with you\./)).toBeVisible()
    expect(within(tile()).getByText('TTD 150')).toBeVisible()
    expect(within(tile()).getByText('20 minutes · paid at the salon')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Book a colour consultation' })).toHaveAttribute('href', '/book?service=svc-consultation&about=colour')
    await user.click(screen.getByRole('link', { name: /Back/ }))
    await waitFor(() => expect(router.state.location.search).toBe(''))
    expect(await screen.findByRole('heading', { level: 1, name: 'Choose a service' })).toBeVisible()
  })
})

describe('FE-CNS-08: single services, typed links and Weddings', () => {
  it('Virgin relaxer opens its own screen; the button carries the group and the service', async () => {
    const { user } = renderApp('/book?group=relaxer')
    await user.click(await screen.findByRole('link', { name: /^Virgin relaxer,/ }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Virgin relaxer' })).toBeVisible()
    expect(screen.getByText('A first relaxer on hair that has never been relaxed')).toBeVisible()
    expect(screen.getByText('This starts with a consultation.')).toBeVisible()
    expect(screen.getByText(/Then he books your virgin relaxer with you\./)).toBeVisible()
    expect(screen.getByRole('link', { name: 'Book a consultation' })).toHaveAttribute('href', '/book?service=svc-consultation&about=relaxer&for=svc-virgin-relaxer')
    expect(screen.getByRole('link', { name: /Back/ })).toHaveAttribute('href', '/book?group=relaxer')
  })

  it('a typed link to balayage opens the Colour screen, not a calendar', async () => {
    renderApp('/book?service=svc-balayage&date=2026-11-12')
    expect(await screen.findByRole('heading', { level: 1, name: 'Colour' })).toBeVisible()
    expect(screen.queryByRole('grid')).toBeNull()
    expect(screen.getByRole('link', { name: 'Book a colour consultation' })).toHaveAttribute('href', '/book?service=svc-consultation&about=colour&for=svc-balayage')
  })

  it('Weddings', async () => {
    const { user } = renderApp('/book')
    await user.click(await screen.findByRole('link', { name: /^Weddings,/ }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Weddings' })).toBeVisible()
    expect(screen.getByText('Weddings start with a consultation.')).toBeVisible()
    expect(screen.getByText(/Teion plans the day with you, gives you the price and books it\. From TTD 520 at the salon, from TTD 1,800 at your home\./)).toBeVisible()
    expect(screen.getByRole('link', { name: 'Book a wedding consultation' })).toHaveAttribute('href', '/book?service=svc-consultation&about=weddings')
  })

  it('with no consultation listed, it says to call', async () => {
    useList({ data: teionServicesFixture().data.filter((s) => s.kind !== 'consultation') })
    renderApp('/book?group=colour')
    expect(await screen.findByRole('heading', { level: 1, name: 'Colour' })).toBeVisible()
    expect(screen.getByText(/Please call/).closest('p')).toHaveTextContent('Please call (868) 752-3174 to book this.')
    expect(screen.queryByRole('link', { name: /consultation$/ })).toBeNull()
  })
})

describe('FE-CNS-09: the server says a consultation comes first', () => {
  it("shows that service's consultation screen with the message above it", async () => {
    // The list says the cut is open; the server knows better
    server.use(
      http.post(`${API}/me/appointments`, () =>
        HttpResponse.json(
          { error: { code: 'CONSULTATION_REQUIRED', message: 'This service starts with a consultation. Please book a consultation first.', details: { group: 'cutting', phone: '(868) 752-3174' } } },
          { status: 403 },
        )),
    )
    const time = '2026-11-12T15:00:00.000Z'
    const { user } = renderApp(`/book?service=svc-cut-short&date=2026-11-12&time=${encodeURIComponent(time)}&step=check`)
    await user.click(await screen.findByRole('button', { name: 'Book appointment' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Short cut and style' })).toBeVisible()
    expect(screen.getByRole('alert')).toHaveTextContent('This service starts with a consultation. Please book a consultation first.')
    expect(screen.getByRole('link', { name: 'Book a consultation' })).toHaveAttribute('href', '/book?service=svc-consultation&about=cutting&for=svc-cut-short')
  })
})
