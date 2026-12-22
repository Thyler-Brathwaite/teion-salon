// F4 Task 5: Check and book, and the summary card (FE-SUM-03/04/06/08, FE-CNS-04, FE-TIME-04 wide, FE-RSP-05c).
import { act, screen, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pinDate } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { salonInstant } from '../support/fixtures/availability.js'
import { meAs } from '../support/fixtures/me.js'
import { servicesFixture } from '../support/fixtures/services.js'
import { renderApp } from '../support/renderApp.jsx'
import { API, server } from '../support/server.js'
import { setPhone, setWide } from '../support/viewport.js'

const T1100 = salonInstant('2026-11-12', '11:00')
const check = (service = 'svc-hair-styling', date = '2026-11-12', time = T1100) =>
  `/book?service=${service}&date=${date}&time=${encodeURIComponent(time)}&step=check`
const main = () => within(screen.getByRole('main'))

beforeEach(() => {
  pinDate()
  setTestSession({ user: { id: 'user_new' } })
  server.use(http.get(`${API}/me`, () => HttpResponse.json(meAs('returning'))))
})
afterEach(() => vi.useRealTimers())

describe('Check and book (phone)', () => {
  it('FE-SUM-03: shows the service, length, day, time range, price and the client', async () => {
    renderApp(check())
    expect(await screen.findByRole('heading', { level: 1, name: 'Check and book' })).toBeVisible()
    expect(await main().findByText('Shani Persad')).toBeVisible()
    for (const text of ['Hair Styling', 'Thursday 12 November', '11:00 AM – 12:00 PM, Trinidad time', 'TTD 250', 'Shani Persad']) {
      expect(main().getByText(text)).toBeVisible()
    }
    // Pricing part 1: the length sits with Change in the Service row
    expect(main().getByText(/^1 hour ·/)).toBeVisible()
    expect(main().getByText(/868-752-0000/)).toBeVisible()
    expect(main().getByRole('link', { name: 'Edit your details' })).toHaveAttribute('href', '/account/profile')
    expect(screen.getByRole('navigation', { name: 'Booking steps' })).toHaveTextContent('Step 4 of 4')
  })

  it('FE-SUM-03: a service with no price says "Price on request"', async () => {
    const data = servicesFixture().data.map((s) => (s.id === 'svc-hair-styling' ? { ...s, priceCents: null } : s))
    server.use(http.get(`${API}/services`, () => HttpResponse.json({ data })))
    renderApp(check())
    expect(await screen.findByText('Price on request')).toBeVisible()
  })

  it('FE-SUM-04: no buffer is shown; the end is start plus the length', async () => {
    renderApp(check())
    await screen.findByRole('heading', { level: 1, name: 'Check and book' })
    expect(main().queryByText(/buffer/i)).toBeNull()
    expect(main().queryByText(/12:15/)).toBeNull()
  })

  it('FE-SUM-06: less than 48 hours away warns that it cannot be cancelled online', async () => {
    renderApp(check('svc-hair-styling', '2026-11-04', '2026-11-04T11:00:00.000Z'))
    expect(
      await screen.findByText("Because this appointment is less than 2 days away, you won't be able to cancel it online."),
    ).toBeVisible()
  })

  it('FE-SUM-06: further away there is no warning, only the policy', async () => {
    renderApp(check())
    expect(await screen.findByText(/You can cancel online within 48 hours of booking/)).toBeVisible()
    expect(screen.queryByText(/less than 2 days away/)).toBeNull()
  })

  it('FE-SUM-08: the payment line is on Check too', async () => {
    renderApp(check())
    expect(await screen.findByText('You pay at the salon')).toBeVisible()
  })

  it('the phone bar names the choice and books', async () => {
    renderApp(check())
    const bar = await screen.findByRole('region', { name: 'Your choice' })
    expect(within(bar).getByText('Thu 12 Nov · 11:00 AM')).toBeVisible()
    expect(within(bar).getByText('Hair Styling · TTD 250')).toBeVisible()
    expect(within(bar).getByRole('button', { name: 'Book appointment' })).toBeEnabled()
  })

  it('FE-CNS-04: a consultation has the note, 500 characters at most', async () => {
    const { user } = renderApp(check('svc-consultation'))
    const note = await screen.findByRole('textbox', { name: 'Anything Teion should know? (optional)' })
    expect(note).toHaveAttribute('maxLength', '500')
    expect(screen.getByText('500 characters left')).toBeVisible()
    await user.type(note, 'Wig')
    expect(screen.getByText('497 characters left')).toBeVisible()
    await user.type(note, '{Enter}x')
    expect(note).toHaveValue('Wigx')
  })

  it('FE-HAIR-04: other services have the note too (pricing part 1)', async () => {
    renderApp(check())
    expect(await screen.findByRole('textbox', { name: 'Anything Teion should know? (optional)' })).toBeVisible()
  })
})

describe('the summary card (wide)', () => {
  it('FE-TIME-04 (wide): the card waits for a time, then shows it with Book appointment', async () => {
    setWide()
    const { router, user } = renderApp('/book?service=svc-hair-styling&date=2026-11-12')
    const card = await screen.findByRole('region', { name: 'Your appointment' })
    expect(within(card).getByText('Choose a time to see your appointment here.')).toBeVisible()
    expect(within(card).queryByRole('button')).toBeNull()
    await user.click(await screen.findByRole('radio', { name: '11:00 AM' }))
    expect(await within(card).findByText('11:00 AM – 12:00 PM, Trinidad time')).toBeVisible()
    expect(within(card).getByRole('button', { name: 'Book appointment' })).toBeEnabled()
    expect(screen.getByRole('navigation', { name: 'Booking steps' })).toHaveTextContent('Step 2 of 2')
    expect(new URLSearchParams(router.state.location.search).get('step')).toBeNull()
  })

  it('FE-RSP-05c (Review Focus 3): rotating across 768 px keeps the choice', async () => {
    // Start on the viewport stub, whose listeners hear the width change
    setPhone()
    const { router } = renderApp(check())
    expect(await screen.findByRole('heading', { level: 1, name: 'Check and book' })).toBeVisible()
    const before = router.state.location.search
    act(() => setWide())
    expect(await screen.findByRole('heading', { level: 1, name: 'Choose a day and time' })).toBeVisible()
    expect(await screen.findByRole('radio', { name: '11:00 AM' })).toBeChecked()
    expect(within(screen.getByRole('region', { name: 'Your appointment' })).getByRole('button', { name: 'Book appointment' })).toBeVisible()
    expect(router.state.location.search).toBe(before)
    act(() => setPhone())
    expect(await screen.findByRole('heading', { level: 1, name: 'Check and book' })).toBeVisible()
  })
})
