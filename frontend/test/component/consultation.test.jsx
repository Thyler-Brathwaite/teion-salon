import { screen, within, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { renderApp } from '../support/renderApp.jsx'
import { API, requests, server } from '../support/server.js'
import { servicesOfKind, teionServicesFixture } from '../support/fixtures/services.js'

describe('Consultation page (F2 Task 9)', () => {
  it('FE-CNS-01: title, length and price from the API, payment line, plus code, Choose a time', async () => {
    const seen = []
    server.events.on('request:start', ({ request }) => seen.push(new URL(request.url).search))
    renderApp('/consultation')
    expect(await screen.findByRole('heading', { level: 1, name: 'Book a consultation' })).toBeInTheDocument()
    expect(await screen.findByText('30 minutes · Free')).toBeInTheDocument()
    expect(screen.getByText('Payment for any service is taken at the salon at your appointment.')).toBeInTheDocument()
    expect(within(screen.getByRole('main')).getByText(/GJF6\+9HQ/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'What happens' })).toBeInTheDocument()
    const main = screen.getByRole('main')
    expect(within(main).getAllByRole('listitem')).toHaveLength(3)
    expect(within(main).getByRole('link', { name: 'Choose a time' })).toHaveAttribute('href', '/book?service=svc-consultation')
    expect(requests.some((r) => r.method === 'GET' && r.path.endsWith('/services'))).toBe(true)
    expect(seen).toContain('?kind=consultation')
    await waitFor(() => expect(document.title).toBe("Book a hair consultation · Teion's Salon"))
    expect(document.head.querySelectorAll('meta[name="robots"][content="noindex"]')).toHaveLength(0)
  })

  const withPrice = (priceCents) => server.use(http.get(`${API}/services`, () => HttpResponse.json({
    data: [{ id: 'svc-c', kind: 'consultation', name: 'Consultation', description: 'x', durationMinutes: 45, priceCents, currency: 'TTD' }],
  })))

  it('formats a whole TTD price without decimals', async () => {
    withPrice(15000)
    renderApp('/consultation')
    expect(await screen.findByText('45 minutes · TTD 150')).toBeInTheDocument()
  })

  it('formats a TTD price with cents to two decimals', async () => {
    withPrice(12550)
    renderApp('/consultation')
    expect(await screen.findByText('45 minutes · TTD 125.50')).toBeInTheDocument()
  })

  it('shows "Price on request" when the price is null', async () => {
    withPrice(null)
    renderApp('/consultation')
    expect(await screen.findByText('45 minutes · Price on request')).toBeInTheDocument()
  })

  it('FE-CNS-02: with none active it says to call and offers no Choose a time', async () => {
    server.use(http.get(`${API}/services`, () => HttpResponse.json({ data: [] })))
    renderApp('/consultation')
    const msg = await screen.findByText(/Consultations aren't available online right now\./)
    expect(msg.textContent).toBe("Consultations aren't available online right now. Please call (868) 752-3174.")
    expect(within(msg).getByRole('link', { name: '(868) 752-3174' })).toHaveAttribute('href', 'tel:+18687523174')
    expect(screen.queryByRole('link', { name: 'Choose a time' })).toBeNull()
  })
})

describe('the consultation page with Teion\'s list (pricing part 1)', () => {
  it('★FE-HOME-17: 20 minutes · TTD 150, the new lede and when it is needed', async () => {
    server.use(http.get(`${API}/services`, () => HttpResponse.json(servicesOfKind('consultation', teionServicesFixture()))))
    renderApp('/consultation')
    expect(await screen.findByText('20 minutes · TTD 150')).toBeInTheDocument()
    expect(screen.getByText('Not sure what you need? Sit down with Teion for 20 minutes to talk through a new look, colour, extensions or a style for a big day.')).toBeInTheDocument()
    expect(screen.getByText('Needed before colour, a first relaxer, full-head keratin, a pixie cut with colour, and weddings. TTD 150, separate from any service.')).toBeInTheDocument()
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Choose a time' })).toHaveAttribute('href', '/book?service=svc-consultation')
  })
})
