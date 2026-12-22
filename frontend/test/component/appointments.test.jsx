import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appointmentFixture, pastPage, wigFixture } from '../support/fixtures/appointments.js'
import { meAs } from '../support/fixtures/me.js'
import { pinDate } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { renderApp } from '../support/renderApp.jsx'
import { API, server } from '../support/server.js'

let me
let calls
beforeEach(() => {
  pinDate()
  setTestSession({ user: { id: 'user_new' } })
  me = meAs('returning', { eligibility: { upcomingCount: 2 } })
  calls = []
  server.use(http.get(`${API}/me`, () => HttpResponse.json(me)))
})
afterEach(() => vi.useRealTimers())

// Answers GET /me/appointments with reply(params) and records every query string.
function listWith(reply) {
  server.use(
    http.get(`${API}/me/appointments`, ({ request }) => {
      const params = new URL(request.url).searchParams
      calls.push(Object.fromEntries(params))
      return HttpResponse.json(reply(params))
    }),
  )
}

const tabs = () => screen.getByRole('navigation', { name: 'Appointments' })
const rows = () => screen.getAllByRole('listitem').filter((li) => li.closest('.appt-list'))

describe('FE-HIS-01 the Upcoming tab', () => {
  it('lists upcoming appointments in the server order, with words, prices and the cancel line', async () => {
    listWith(() => ({ data: [appointmentFixture(), wigFixture()], nextCursor: null }))
    renderApp('/account/appointments')
    const first = await screen.findByRole('link', { name: 'Thu 12 Nov · 11:00 AM' })
    expect(first).toHaveAttribute('href', '/account/appointments/appt-1')
    expect(rows()).toHaveLength(2)
    const [a, b] = rows()
    expect(within(a).getByText('Confirmed')).toBeVisible()
    expect(within(a).getByText('Hair Styling · 1 hour · TTD 250')).toBeVisible()
    expect(within(a).getByText('Cancel online until Wed 4 Nov, 8:00 AM')).toBeVisible()
    expect(within(b).getByRole('link', { name: 'Sat 21 Nov · 9:00 AM' })).toBeVisible()
    expect(within(b).getByText(/To cancel, call/)).toBeVisible()
    expect(within(b).getByRole('link', { name: '(868) 752-3174' })).toHaveAttribute('href', 'tel:+18687523174')
    expect(within(tabs()).getByRole('link', { name: 'Upcoming (2)' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByText('2 of 3 upcoming')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Book another' })).toHaveAttribute('href', '/book')
    expect(calls[0]).toEqual({ scope: 'upcoming', limit: '20' })
  })

  it('FE-HIS-01b: a cancelled upcoming appointment shows Cancelled and no cancel line', async () => {
    listWith(() => ({ data: [appointmentFixture({ status: 'cancelled', canCancel: false })], nextCursor: null }))
    renderApp('/account/appointments')
    await screen.findByRole('link', { name: 'Thu 12 Nov · 11:00 AM' })
    expect(within(rows()[0]).getByText('Cancelled')).toBeVisible()
    expect(within(rows()[0]).queryByText(/cancel/i, { selector: 'p, a' })).toBeNull()
  })

  it('hides Book another when /me says the client cannot book', async () => {
    me = meAs('limitUpcoming')
    listWith(() => ({ data: [appointmentFixture()], nextCursor: null }))
    renderApp('/account/appointments')
    await screen.findByRole('link', { name: 'Thu 12 Nov · 11:00 AM' })
    expect(screen.queryByRole('link', { name: 'Book another' })).toBeNull()
  })

  it('each row seeds its detail, so opening it needs no request', async () => {
    listWith(() => ({ data: [appointmentFixture()], nextCursor: null }))
    const { queryClient } = renderApp('/account/appointments')
    await screen.findByRole('link', { name: 'Thu 12 Nov · 11:00 AM' })
    expect(queryClient.getQueryData(['me', 'appointment', 'appt-1'])).toMatchObject({ id: 'appt-1' })
  })
})

describe('FE-HIS-02 the Past tab and its date filter', () => {
  it('asks for past appointments, newest first', async () => {
    listWith((p) => (p.get('scope') === 'past' ? pastPage(3) : { data: [], nextCursor: null }))
    const { user } = renderApp('/account/appointments')
    await user.click(within(await screen.findByRole('navigation', { name: 'Appointments' })).getByRole('link', { name: 'Past' }))
    expect(await screen.findByRole('link', { name: 'Sun 1 Nov · 10:00 AM' })).toBeVisible()
    expect(rows().map((r) => within(r).getAllByRole('link')[0].textContent)).toEqual([
      'Sun 1 Nov · 10:00 AM',
      'Sat 31 Oct · 10:00 AM',
      'Fri 30 Oct · 10:00 AM',
    ])
    expect(within(rows()[0]).getByText('Completed')).toBeVisible()
    expect(within(tabs()).getByRole('link', { name: 'Past' })).toHaveAttribute('aria-current', 'page')
  })

  it('sends salon-local from and to, and keeps them in the URL', async () => {
    listWith((p) => (p.get('scope') === 'past' ? pastPage(2) : { data: [], nextCursor: null }))
    const { user, router } = renderApp('/account/appointments?tab=past')
    await screen.findByRole('link', { name: 'Sun 1 Nov · 10:00 AM' })
    await user.click(screen.getByText('Filter by date'))
    await user.type(screen.getByLabelText('From'), '2026-11-01')
    await user.type(screen.getByLabelText('To'), '2026-11-07')
    await user.click(screen.getByRole('button', { name: 'Show' }))
    await waitFor(() => expect(router.state.location.search).toBe('?tab=past&from=2026-11-01&to=2026-11-07'))
    await waitFor(() => expect(calls.at(-1)).toEqual({ scope: 'past', from: '2026-11-01', to: '2026-11-07', limit: '20' }))
  })

  it('stops a start date after the end date in the form', async () => {
    listWith(() => pastPage(1))
    const { user } = renderApp('/account/appointments?tab=past')
    await screen.findByRole('link', { name: 'Sun 1 Nov · 10:00 AM' })
    const before = calls.length
    await user.click(screen.getByText('Filter by date'))
    await user.type(screen.getByLabelText('From'), '2026-11-07')
    await user.type(screen.getByLabelText('To'), '2026-11-01')
    await user.click(screen.getByRole('button', { name: 'Show' }))
    expect(screen.getByText('The start date must be on or before the end date.')).toBeVisible()
    expect(calls.length).toBe(before)
  })

  it("shows the server's 400 next to the field", async () => {
    server.use(
      http.get(`${API}/me/appointments`, ({ request }) =>
        new URL(request.url).searchParams.get('from')
          ? HttpResponse.json(
            { error: { code: 'VALIDATION_FAILED', message: 'Invalid', details: { fields: [{ location: 'query', path: 'to', message: 'the range must be at most 366 days' }] } } },
            { status: 400 },
          )
          : HttpResponse.json(pastPage(1))),
    )
    renderApp('/account/appointments?tab=past&from=2025-01-01&to=2026-11-01')
    expect(await screen.findByText('the range must be at most 366 days')).toBeVisible()
  })

  it('Clear dates removes both', async () => {
    listWith(() => pastPage(1))
    const { user, router } = renderApp('/account/appointments?tab=past&from=2026-11-01&to=2026-11-07')
    await screen.findByRole('link', { name: 'Sun 1 Nov · 10:00 AM' })
    await user.click(screen.getByRole('button', { name: 'Clear dates' }))
    await waitFor(() => expect(router.state.location.search).toBe('?tab=past'))
  })
})

describe('FE-HIS-02b old or hand-edited URLs (Review Focus 2)', () => {
  it('an unknown tab opens Upcoming', async () => {
    listWith(() => ({ data: [appointmentFixture()], nextCursor: null }))
    renderApp('/account/appointments?tab=nonsense')
    await screen.findByRole('link', { name: 'Thu 12 Nov · 11:00 AM' })
    expect(calls[0].scope).toBe('upcoming')
  })

  it('an impossible date is not sent', async () => {
    listWith(() => pastPage(1))
    renderApp('/account/appointments?tab=past&from=2026-13-45&to=2026-02-30')
    await screen.findByRole('link', { name: 'Sun 1 Nov · 10:00 AM' })
    expect(calls[0]).toEqual({ scope: 'past', limit: '20' })
  })
})

describe('FE-HIS-03 paging by cursor', () => {
  it('Show more asks for the next cursor until there is none', async () => {
    listWith((p) => (p.get('cursor') === 'c1' ? pastPage(5, { startIndex: 20 }) : pastPage(20, { nextCursor: 'c1' })))
    const { user } = renderApp('/account/appointments?tab=past')
    await screen.findByRole('link', { name: 'Sun 1 Nov · 10:00 AM' })
    expect(rows()).toHaveLength(20)
    await user.click(screen.getByRole('button', { name: 'Show more' }))
    await waitFor(() => expect(rows()).toHaveLength(25))
    expect(calls.at(-1)).toMatchObject({ scope: 'past', cursor: 'c1' })
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  })

  it('FE-HIS-03b: two quick clicks ask once, and a repeated row shows once (Review Focus 3)', async () => {
    listWith((p) => (p.get('cursor') === 'c1' ? pastPage(3, { startIndex: 19 }) : pastPage(20, { nextCursor: 'c1' })))
    const { user } = renderApp('/account/appointments?tab=past')
    await screen.findByRole('link', { name: 'Sun 1 Nov · 10:00 AM' })
    const more = screen.getByRole('button', { name: 'Show more' })
    await user.dblClick(more)
    await waitFor(() => expect(rows()).toHaveLength(22))
    expect(calls.filter((c) => c.cursor === 'c1')).toHaveLength(1)
  })
})

describe('FE-HIS-04 empty states', () => {
  it('Upcoming', async () => {
    me = meAs('returning', { eligibility: { upcomingCount: 0 } })
    listWith(() => ({ data: [], nextCursor: null }))
    renderApp('/account/appointments')
    expect(await screen.findByText('No upcoming appointments.')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Book an appointment' })).toHaveAttribute('href', '/book')
  })

  it('Past', async () => {
    listWith(() => ({ data: [], nextCursor: null }))
    renderApp('/account/appointments?tab=past')
    expect(await screen.findByText('Your past appointments will appear here.')).toBeVisible()
  })

  it('Past with dates', async () => {
    listWith(() => ({ data: [], nextCursor: null }))
    renderApp('/account/appointments?tab=past&from=2026-11-01&to=2026-11-07')
    expect(await screen.findByText('No appointments between Sun 1 Nov and Sat 7 Nov.')).toBeVisible()
  })
})

describe('FE-HIS-05 worst case', () => {
  it('100 past rows with a long name across five pages; the count is plural', async () => {
    const long = 'A'.repeat(60)
    listWith((p) => {
      const n = Number(p.get('cursor') ?? 0)
      const page = pastPage(20, { startIndex: n * 20, nextCursor: n < 4 ? String(n + 1) : null })
      page.data = page.data.map((a) => ({ ...a, service: { ...a.service, name: long } }))
      return page
    })
    const { user } = renderApp('/account/appointments?tab=past')
    await screen.findByRole('link', { name: 'Sun 1 Nov · 10:00 AM' })
    for (let i = 0; i < 4; i += 1) {
      await user.click(screen.getByRole('button', { name: 'Show more' }))
      await waitFor(() => expect(rows()).toHaveLength(20 * (i + 2)))
    }
    expect(screen.getByText('100 appointments')).toBeInTheDocument()
    expect(screen.getAllByText(`${long} · 1 hour · TTD 250`)).toHaveLength(100)
  }, 20_000)

  it('one row is "1 appointment"', async () => {
    listWith(() => pastPage(1))
    renderApp('/account/appointments?tab=past')
    expect(await screen.findByText('1 appointment')).toBeInTheDocument()
  })
})

describe('account navigation (F5-A)', () => {
  it('lists My appointments, Standby list, My details', async () => {
    renderApp('/account/appointments')
    const nav = await screen.findByRole('navigation', { name: 'Account' })
    expect(within(nav).getAllByRole('link').map((l) => l.textContent)).toEqual(['My appointments', 'Standby list', 'My details'])
  })
})
