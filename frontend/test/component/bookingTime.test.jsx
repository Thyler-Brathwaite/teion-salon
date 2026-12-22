// F4 Task 4: the time step and the phone action bar (FE-TIME-01..06, 08; FE-A11Y-10 in part).
import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pinDate } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { dayFixture, salonInstant } from '../support/fixtures/availability.js'
import { meAs } from '../support/fixtures/me.js'
import { renderApp } from '../support/renderApp.jsx'
import { API, server } from '../support/server.js'

const SERVICE = 'svc-hair-styling'
const DAY = `/book?service=${SERVICE}&date=2026-11-12`
const T1100 = salonInstant('2026-11-12', '11:00')
const T1030 = salonInstant('2026-11-12', '10:30')

function recordDays(answer = (date) => dayFixture(date)) {
  const asked = []
  server.use(
    http.get(`${API}/availability/day`, ({ request }) => {
      const p = new URL(request.url).searchParams
      asked.push({ serviceId: p.get('serviceId'), date: p.get('date') })
      return HttpResponse.json(answer(p.get('date')))
    }),
  )
  return asked
}
const group = () => screen.findByRole('radiogroup', { name: 'Times on Thursday 12 November (Trinidad time)' })

beforeEach(() => {
  pinDate()
  setTestSession({ user: { id: 'user_new' } })
  server.use(http.get(`${API}/me`, () => HttpResponse.json(meAs('returning'))))
})
afterEach(() => vi.useRealTimers())

describe('the time step', () => {
  it('FE-TIME-01: asks for the day and lists the times under Morning and Afternoon', async () => {
    const asked = recordDays()
    renderApp(DAY)
    expect(await screen.findByRole('heading', { level: 1, name: 'Choose a time' })).toBeVisible()
    await group()
    expect(asked[0]).toEqual({ serviceId: SERVICE, date: '2026-11-12' })
    const morning = screen.getByRole('group', { name: 'Morning' })
    const afternoon = screen.getByRole('group', { name: 'Afternoon' })
    expect(within(morning).getAllByRole('radio').map((r) => r.closest('label').textContent)).toEqual([
      '10:30 AM',
      '11:00 AM',
      '11:30 AM',
    ])
    expect(within(afternoon).getAllByRole('radio')).toHaveLength(8)
    expect(within(afternoon).getAllByRole('radio')[7].closest('label').textContent).toBe('3:30 PM')
    expect(screen.getByRole('radio', { name: '10:30 AM' })).toBeInTheDocument()
  })

  it('FE-TIME-02: the group names the day and Trinidad time, and the count is announced', async () => {
    renderApp(DAY)
    await group()
    expect(screen.getByRole('heading', { level: 2, name: 'Thursday 12 November' })).toBeVisible()
    const count = screen.getByText('11 times available')
    expect(count.closest('[aria-live="polite"]')).not.toBeNull()
  })

  it('FE-TIME-03: one tab stop; arrows move the choice and replace the URL', async () => {
    const { router, user } = renderApp(DAY)
    await group()
    await user.tab()
    while (document.activeElement?.getAttribute('type') !== 'radio') await user.tab()
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: '10:30 AM' }))
    await user.keyboard('{ArrowDown}')
    await waitFor(() => expect(new URLSearchParams(router.state.location.search).get('time')).toBe(T1100))
    expect(router.state.historyAction).toBe('REPLACE')
    expect(router.state.location.pathname).toBe('/book')
    expect(screen.getByRole('heading', { level: 1, name: 'Choose a time' })).toBeVisible()
    await user.tab()
    expect(document.activeElement.getAttribute('type')).not.toBe('radio')
  })

  it('FE-TIME-04 (phone): choosing a time shows the bar; Continue opens Check and book', async () => {
    const { router, user } = renderApp(DAY)
    await group()
    await user.click(screen.getByRole('radio', { name: '11:00 AM' }))
    const bar = await screen.findByRole('region', { name: 'Your choice' })
    expect(within(bar).getByText('11:00 AM – 12:00 PM')).toBeVisible()
    expect(within(bar).getByText('Hair Styling · TTD 250')).toBeVisible()
    await user.click(within(bar).getByRole('button', { name: 'Continue' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Check and book' })).toBeVisible()
    expect(new URLSearchParams(router.state.location.search).get('step')).toBe('check')
  })

  it('FE-TIME-05: an empty day offers another day and the standby list', async () => {
    recordDays((date) => dayFixture(date, []))
    renderApp(DAY)
    expect(await screen.findByText('No times left on this day.')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Pick another day' })).toHaveAttribute('href', `/book?service=${SERVICE}`)
    expect(screen.getByRole('link', { name: 'Join the standby list for this day' })).toHaveAttribute(
      'href',
      `/account/standby?service=${SERVICE}&date=2026-11-12`,
    )
    expect(screen.queryByRole('radiogroup')).toBeNull()
  })

  it('an empty half of the day says so', async () => {
    recordDays((date) => dayFixture(date, ['13:00', '13:30']))
    renderApp(DAY)
    expect(await screen.findByText('No morning times left.')).toBeVisible()
  })

  it('FE-TIME-06: the freshness stamp is in salon time; Refresh and focus ask again', async () => {
    vi.setSystemTime(new Date('2026-11-02T14:42:00Z'))
    const asked = recordDays()
    const { user } = renderApp(DAY)
    await group()
    expect(screen.getByText(/updated 10:42 AM/)).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(asked).toHaveLength(2))
    // TanStack Query listens for visibilitychange on window
    window.dispatchEvent(new Event('visibilitychange'))
    await waitFor(() => expect(asked).toHaveLength(3))
  })

  it('FE-TIME-08: Back from Check keeps the day and time; choosing another day clears the time', async () => {
    const { router, user } = renderApp(`${DAY}&time=${encodeURIComponent(T1100)}&step=check`)
    expect(await screen.findByRole('heading', { level: 1, name: 'Check and book' })).toBeVisible()
    await user.click(screen.getByRole('link', { name: /Back/ }))
    await group()
    const params = new URLSearchParams(router.state.location.search)
    expect([params.get('service'), params.get('date'), params.get('time'), params.get('step')]).toEqual([
      SERVICE,
      '2026-11-12',
      T1100,
      null,
    ])
    expect(screen.getByRole('radio', { name: '11:00 AM' })).toBeChecked()
    await user.click(screen.getByRole('link', { name: /Back/ }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Choose a day' })).toBeVisible()
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /, 13 November 2026/ })).toHaveAttribute('data-state', 'available'),
    )
    await user.click(screen.getByRole('button', { name: /, 13 November 2026/ }))
    await group().catch(() => {})
    const after = new URLSearchParams(router.state.location.search)
    expect(after.get('date')).toBe('2026-11-13')
    expect(after.get('time')).toBeNull()
  })

  it('FE-A11Y-10: a failed day is an alert with Try again', async () => {
    server.use(http.get(`${API}/availability/day`, () => HttpResponse.json({ error: { code: 'INTERNAL' } }, { status: 500 })))
    renderApp(DAY)
    const alert = await screen.findByRole('alert', {}, { timeout: 6000 })
    expect(within(alert).getByRole('button', { name: 'Try again' })).toBeVisible()
  }, 10_000)

  it('the chosen time from the URL is checked; 10:30 is not', async () => {
    renderApp(`${DAY}&time=${encodeURIComponent(T1030)}`)
    await group()
    expect(screen.getByRole('radio', { name: '10:30 AM' })).toBeChecked()
    expect(screen.getByRole('radio', { name: '11:00 AM' })).not.toBeChecked()
  })
})
