// F4 Task 3: the day step and the month calendar (FE-CAL-01..12, Review Focus 2).
import { act, screen, waitFor, within } from '@testing-library/react'
import { delay, http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pinDate } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { monthFixture } from '../support/fixtures/availability.js'
import { meAs } from '../support/fixtures/me.js'
import { renderApp } from '../support/renderApp.jsx'
import { setWide } from '../support/viewport.js'
import { API, server } from '../support/server.js'

const URL0 = '/book?service=svc-hair-styling'
const cell = (day, month = 'November', year = 2026) =>
  // React Aria may add " selected" or ", First available date" to a day's name
  screen.getByRole('button', { name: new RegExp(`, ${day} ${month} ${year}\\b`) })
const monthHeading = (text) => screen.findByRole('heading', { level: 2, name: text })

// Records every month asked for, and answers with the fixture (or a custom body).
function recordMonths(answer = (month) => monthFixture(month), wait = () => 0) {
  const months = []
  server.use(
    http.get(`${API}/availability/month`, async ({ request }) => {
      const month = new URL(request.url).searchParams.get('month')
      months.push(month)
      await delay(wait(month))
      return HttpResponse.json(answer(month))
    }),
  )
  return months
}
const marked = () => waitFor(() => expect(cell(5)).toHaveAttribute('data-state', 'available'))

beforeEach(() => {
  pinDate()
  setTestSession({ user: { id: 'user_new' } })
  server.use(http.get(`${API}/me`, () => HttpResponse.json(meAs('returning'))))
})
afterEach(() => vi.useRealTimers())

describe('the month calendar', () => {
  it('FE-CAL-01: each day carries its state; today has the salon-today mark', async () => {
    renderApp(URL0)
    expect(await screen.findByRole('heading', { level: 1, name: 'Choose a day' })).toBeVisible()
    await marked()
    expect(cell(2)).toHaveAttribute('data-state', 'full')
    expect(cell(4)).toHaveAttribute('data-state', 'limited')
    expect(cell(3)).toHaveAttribute('data-state', 'closed')
    expect(cell(1)).toHaveAttribute('data-state', 'past')
    expect(cell(2)).toHaveAttribute('data-salon-today')
    expect(cell(5)).not.toHaveAttribute('data-salon-today')
  })

  it('FE-CAL-02: closed and full days cannot be chosen but stay focusable', async () => {
    const { router, user } = renderApp(URL0)
    await marked()
    await user.click(cell(3))
    await user.click(cell(7))
    expect(router.state.location.search).toBe('?service=svc-hair-styling')
    expect(cell(3)).toHaveAttribute('tabindex')
    expect(cell(7)).toHaveAttribute('tabindex')
  })

  it('FE-CAL-03: choosing a day writes it to the URL and moves to the times (phone)', async () => {
    const { router, user } = renderApp(URL0)
    await marked()
    await user.click(cell(5))
    expect(router.state.location.search).toBe('?service=svc-hair-styling&date=2026-11-05')
    expect(await screen.findByRole('heading', { level: 1, name: 'Choose a time' })).toBeVisible()
  })

  it('FE-CAL-03: a chosen day is selected, with the gold fill, when the calendar shows it (wide)', async () => {
    setWide()
    renderApp(`${URL0}&date=2026-11-05`)
    await marked()
    expect(cell(5).closest('[role="gridcell"]')).toHaveAttribute('aria-selected', 'true')
    expect(cell(5)).toHaveAttribute('data-selected')
    expect(cell(6)).not.toHaveAttribute('data-selected')
  })

  it('FE-CAL-04: the legend names every mark in words', async () => {
    renderApp(URL0)
    const legend = await screen.findByRole('list', { name: 'Key' })
    for (const label of ['Open', 'Few times left', 'Fully booked', 'Closed', 'Your choice', 'Today']) {
      expect(within(legend).getByText(label)).toBeVisible()
    }
  })

  it('FE-CAL-05: each day says its state to screen readers', async () => {
    renderApp(URL0)
    await marked()
    expect(cell(4)).toHaveAccessibleName(/4 November 2026/)
    expect(cell(4)).toHaveAccessibleDescription(/few times left/)
    expect(cell(7)).toHaveAccessibleDescription(/fully booked/)
    expect(cell(3)).toHaveAccessibleDescription(/closed/)
    expect(cell(5)).toHaveAccessibleDescription(/open/)
  })

  // React Aria's End goes to the month's last day, not the week's (ruling, Task 3)
  it('FE-CAL-06: arrows, End and PageDown move the focus; focus stays in the grid', async () => {
    const { user } = renderApp(URL0)
    await marked()
    act(() => cell(5).focus())
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(cell(6))
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(cell(30))
    await user.keyboard('{PageDown}')
    await monthHeading('December 2026')
    expect(document.activeElement).toBe(cell(30, 'December'))
  })

  it('FE-CAL-06: Enter chooses the focused day', async () => {
    const { router, user } = renderApp(URL0)
    await marked()
    act(() => cell(5).focus())
    await user.keyboard('{Enter}')
    await waitFor(() => expect(router.state.location.search).toContain('date=2026-11-05'))
  })

  it('FE-CAL-07: month navigation stops at the horizon; each month is asked for once', async () => {
    const months = recordMonths()
    const { user } = renderApp(URL0)
    await monthHeading('November 2026')
    expect(screen.getByRole('button', { name: 'Previous month' })).toBeDisabled()
    for (const name of ['December 2026', 'January 2027', 'February 2027']) {
      await user.click(screen.getByRole('button', { name: 'Next month' }))
      await monthHeading(name)
    }
    expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled()
    expect(screen.getByText('Bookings open up to 3 months ahead.')).toBeVisible()
    await waitFor(() => expect([...months].sort()).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']))
  })

  it('FE-CAL-07b (Review Focus 2): quick Next clicks never show another month’s marks', async () => {
    const months = recordMonths(undefined, (m) => (m === '2026-12' ? 300 : 0))
    const { user } = renderApp(URL0)
    await marked()
    await user.click(screen.getByRole('button', { name: 'Next month' }))
    await user.click(screen.getByRole('button', { name: 'Next month' }))
    await monthHeading('January 2027')
    for (const el of document.querySelectorAll('[data-state]')) {
      expect(el.getAttribute('aria-label')).toMatch(/January 2027$/)
    }
    await waitFor(() => expect(cell(4, 'January', 2027)).toHaveAttribute('data-state', 'available'))
    await new Promise((r) => setTimeout(r, 350))
    expect(months.filter((m) => m === '2026-12')).toHaveLength(1)
    expect(months.filter((m) => m === '2027-01')).toHaveLength(1)
  })

  it('FE-CAL-08: while loading, no marks, nothing can be chosen, and it says so', async () => {
    let release
    const gate = new Promise((r) => (release = r))
    server.use(
      http.get(`${API}/availability/month`, async ({ request }) => {
        await gate
        return HttpResponse.json(monthFixture(new URL(request.url).searchParams.get('month')))
      }),
    )
    const { router, user } = renderApp(URL0)
    expect(await screen.findByText('Checking availability for November…')).toBeInTheDocument()
    expect(cell(5)).not.toHaveAttribute('data-state')
    await user.click(cell(5))
    expect(router.state.location.search).toBe('?service=svc-hair-styling')
    release()
    expect(await screen.findByText('November: 18 open days')).toBeInTheDocument()
  })

  it('FE-CAL-09: a failed month shows the error and Try again; navigation still works', async () => {
    server.use(http.get(`${API}/availability/month`, () => HttpResponse.json({ error: { code: 'INTERNAL' } }, { status: 500 })))
    const { user } = renderApp(URL0)
    expect(await screen.findByRole('button', { name: 'Try again' }, { timeout: 6000 })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Next month' }))
    expect(await monthHeading('December 2026')).toBeVisible()
  }, 10_000)

  it('FE-CAL-10: a month with nothing open offers the next month and the standby list', async () => {
    recordMonths((month) => monthFixture(month, (date, weekday) => (weekday === 2 ? 'closed' : 'full')))
    const { user } = renderApp(URL0)
    expect(await screen.findByText('No open days this month.')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Join the standby list' })).toHaveAttribute(
      'href',
      '/account/standby?service=svc-hair-styling',
    )
    await user.click(screen.getByRole('button', { name: 'Show next month' }))
    expect(await monthHeading('December 2026')).toBeVisible()
  })

  it('FE-CAL-12: on 30 November the horizon ends in February; March is never asked for', async () => {
    vi.setSystemTime(new Date('2026-11-30T16:00:00Z'))
    const months = recordMonths()
    const { user } = renderApp(URL0)
    await monthHeading('November 2026')
    for (const name of ['December 2026', 'January 2027', 'February 2027']) {
      await user.click(screen.getByRole('button', { name: 'Next month' }))
      await monthHeading(name)
    }
    expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled()
    expect(months).not.toContain('2027-03')
  })

  it('the footer names the closed weekdays from the salon hours', async () => {
    renderApp(URL0)
    expect(await screen.findByText('Closed Tuesdays and Sundays. Times are confirmed when you book.')).toBeVisible()
  })

  it('without the salon hours the footer keeps only the second sentence', async () => {
    server.use(http.get(`${API}/salon`, () => HttpResponse.json({ error: { code: 'NOT_FOUND' } }, { status: 404 })))
    renderApp(URL0)
    expect(await screen.findByText('Times are confirmed when you book.')).toBeVisible()
    expect(screen.queryByText(/Closed Tuesdays/)).toBeNull()
  })

  it('names the chosen service with a Change link', async () => {
    renderApp(URL0)
    expect(await screen.findByText(/Hair Styling · 1 hour · TTD 250/)).toBeVisible()
    expect(screen.getByRole('link', { name: 'Change service' })).toHaveAttribute('href', '/book')
  })
})
