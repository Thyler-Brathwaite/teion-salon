// F7a Task 3: Today (FE-ADM-02, 03, 04, 26, 28, 28b, 29; F7A-D..G).
import { act, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_NOW, at } from '../support/fixtures/admin.js'
import { meFixture } from '../support/fixtures/me.js'
import { pinDate, pinTimers } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { renderApp } from '../support/renderApp.jsx'
import { API, apiCalls, server } from '../support/server.js'
import { setPhone, setWide } from '../support/viewport.js'

const asOwner = () => {
  setTestSession({ user: { id: 'user_owner' } })
  server.use(http.get(`${API}/me`, () => HttpResponse.json(meFixture({ isOwner: true }))))
}
const strip = () => screen.getByRole('list', { name: 'The chair, in time order' })
const block = (kind) => strip().querySelectorAll(`[data-kind="${kind}"]`)
const needsYou = () => screen.getByRole('region', { name: 'Needs you' })
const panel = (name) => within(needsYou()).getByRole('region', { name: new RegExp(`^${name}`) })
const empty = () => HttpResponse.json({ data: [], nextCursor: null })

beforeEach(() => {
  asOwner()
  setWide()
})
afterEach(() => vi.useRealTimers())

async function openToday(path = '/admin', now = ADMIN_NOW) {
  pinDate(now)
  const app = renderApp(path)
  await screen.findByRole('heading', { level: 1, name: /Today|day/ })
  await screen.findByRole('list', { name: 'The chair, in time order' })
  return app
}

describe('Today: the header (F7A-D)', () => {
  it('names the day, the hours in Trinidad time, and moves by a day in the URL', async () => {
    const { router, user } = await openToday()
    expect(screen.getByRole('heading', { level: 1, name: 'Today · Wed 4 Nov' })).toBeVisible()
    expect(screen.getByText('Open 9 AM – 5 PM · Trinidad time')).toBeVisible()
    await user.click(screen.getByRole('link', { name: 'Next day' }))
    expect(router.state.location.search).toBe('?date=2026-11-05')
    expect(await screen.findByRole('heading', { level: 1, name: 'Thursday 5 November' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Back to today' })).toHaveAttribute('href', '/admin')
    await user.click(screen.getByRole('link', { name: 'Previous day' }))
    expect(router.state.location.search).toBe('?date=2026-11-04')
  })

  it('asks the day list, holds, closures and hours for the day shown', async () => {
    await openToday('/admin?date=2026-11-05')
    await waitFor(() => expect(apiCalls.some((c) => c.path === '/api/v1/admin/closures')).toBe(true))
    const q = (path) => apiCalls.filter((c) => c.path === `/api/v1/admin/${path}`).map((c) => c.query)
    expect(q('appointments')).toContainEqual({ from: '2026-11-05', to: '2026-11-05', sort: 'start_asc', limit: '100' })
    expect(q('closures')).toContainEqual({ from: '2026-11-05', to: '2026-11-05' })
    expect(q('holds')).toContainEqual({ active: 'true' })
    expect(q('opening-hours')).toHaveLength(1)
  })
})

describe('FE-ADM-28: Up next', () => {
  it('the next client today, with a call link and how soon', async () => {
    await openToday()
    const up = screen.getByRole('region', { name: 'Up next' })
    expect(within(up).getByText('Ria Baptiste')).toBeVisible()
    expect(within(up).getByText('1:30 PM · Hair Color')).toBeVisible()
    expect(within(up).getByText('Starts in 3 h')).toBeVisible()
    expect(within(up).getByRole('link', { name: 'Call 868-555-0123' })).toHaveAttribute('href', 'tel:+18685550123')
  })

  it('says minutes when it is under an hour', async () => {
    await openToday('/admin', new Date(at('2026-11-04', '13:05')))
    expect(within(screen.getByRole('region', { name: 'Up next' })).getByText('Starts in 25 min')).toBeVisible()
  })

  it('sits above the strip on a phone, below it on a laptop', async () => {
    setPhone()
    await openToday()
    const up = screen.getByRole('region', { name: 'Up next' })
    expect(up.compareDocumentPosition(strip()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('FE-ADM-02 / FE-ADM-26: the chair strip', () => {
  it('today: booked, buffer and free, each in words; the legend lists only those', async () => {
    await openToday()
    const [shani, ria] = block('appointment')
    expect(within(shani).getByRole('link')).toHaveAttribute('href', '/admin/appointments/appt-shani')
    expect(shani).toHaveTextContent('Shani P.')
    expect(shani).toHaveTextContent('Wig Installation')
    expect(shani).toHaveTextContent('9:00 AM – 11:00 AM')
    expect(ria).toHaveTextContent('Ria B.')
    expect(block('buffer')[0]).toHaveTextContent('Buffer')
    const free = block('free')
    expect(free).toHaveLength(2)
    expect(free[0]).toHaveTextContent('Free 11:15 AM – 1:30 PM')
    expect(within(free[0]).getByRole('button', { name: 'Book 11:15 AM' })).toBeVisible()
    const legend = screen.getByRole('list', { name: 'Key' })
    expect(within(legend).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Booked', 'Buffer', 'Free'])
    expect(legend.querySelectorAll('.chair-mark--appointment, .chair-mark--buffer, .chair-mark--free')).toHaveLength(3)
  })

  it('a past block is marked past in words, not colour alone', async () => {
    await openToday()
    expect(block('appointment')[0]).toHaveAttribute('data-past')
    expect(block('appointment')[0]).toHaveTextContent('In progress')
  })

  it('tomorrow: the hold shows its end time and Release; the closure is hatched with its label; no Hold offered', async () => {
    const { user } = await openToday('/admin?date=2026-11-05')
    const hold = block('hold')[0]
    expect(hold).toHaveTextContent('Held · until 10:52 AM')
    expect(block('closure')[0]).toHaveTextContent('Closed 3:30 PM – 5:00 PM · Training')
    const legend = screen.getByRole('list', { name: 'Key' })
    expect(within(legend).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Booked', 'Buffer', 'Free', 'Held', 'Closed'])
    // the strip offers no Hold on this gap (it isn't freed time; Freed today's rows have their own, F7B-H)
    expect(within(strip()).queryByRole('button', { name: /^Hold/ })).not.toBeInTheDocument()
    await user.click(within(hold).getByRole('button', { name: 'Release the hold at 2:00 PM' }))
    await waitFor(() => expect(apiCalls.some((c) => c.method === 'POST' && c.path === '/api/v1/admin/holds/hold-1/release')).toBe(true))
    expect(await screen.findByText('Released the hold at 2:00 PM')).toBeInTheDocument()
  })
})

describe('FE-ADM-28 / 03 / 04: Needs you', () => {
  // F7b (F7B-G): failed emails moved to the Problems page; Freed today takes their place (adminF7bToday)
  it('in order: outcome, approval, freed time', async () => {
    await openToday()
    const titles = within(needsYou())
      .getAllByRole('heading', { level: 3 })
      .map((h) => h.textContent)
    expect(titles).toEqual(['Needs an outcome (2)', 'Waiting for approval (1)', 'Freed today with standby clients (1)'])
  })

  it('FE-ADM-03: Completed and No-show only once the start has passed; Completed sends and the row goes', async () => {
    const { user } = await openToday()
    const rows = within(panel('Needs an outcome')).getAllByRole('listitem')
    expect(rows.map((r) => r.querySelector('.adm-row-name').textContent)).toEqual(['Keisha Mohammed · Hair Styling', 'Shani Persad · Wig Installation'])
    expect(rows[0]).toHaveTextContent('Mon 2 Nov, 2:00 PM')
    expect(within(panel('Needs an outcome')).queryByText(/Ria Baptiste/)).not.toBeInTheDocument()
    await user.click(within(rows[0]).getByRole('button', { name: 'Completed' }))
    await waitFor(() => expect(apiCalls.some((c) => c.path === '/api/v1/admin/appointments/appt-keisha-mon/complete')).toBe(true))
    expect(await screen.findByText('Marked completed')).toBeInTheDocument()
    await waitFor(() => expect(within(panel('Needs an outcome')).queryByText(/Keisha/)).not.toBeInTheDocument())
  })

  it('FE-ADM-03: a 409 shows inline on the row', async () => {
    server.use(
      http.post(`${API}/admin/appointments/:id/no-show`, () => HttpResponse.json({ error: { code: 'INVALID_STATE_TRANSITION' } }, { status: 409 })),
    )
    const { user } = await openToday()
    const row = within(panel('Needs an outcome')).getAllByRole('listitem')[0]
    await user.click(within(row).getByRole('button', { name: 'No-show' }))
    expect(await within(row).findByRole('alert')).toHaveTextContent('This item has already changed. Showing the latest.')
  })

  it('FE-ADM-04: Approve sends approve; Review opens Clients; a 409 is handled', async () => {
    const { user } = await openToday()
    const row = within(panel('Waiting for approval')).getByRole('listitem')
    expect(row).toHaveTextContent('Tara Singh')
    expect(row).toHaveTextContent('Applied Mon 2 Nov')
    expect(within(row).getByRole('link', { name: 'Review' })).toHaveAttribute('href', '/admin/clients')
    expect(apiCalls.some((c) => c.path === '/api/v1/admin/clients' && c.query.status === 'pending' && c.query.limit === '5')).toBe(true)
    await user.click(within(row).getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(apiCalls.some((c) => c.method === 'POST' && c.path === '/api/v1/admin/clients/client-tara/approve')).toBe(true))
    expect(await screen.findByText('Approved Tara Singh')).toBeInTheDocument()
  })

  it('FE-ADM-04: an approval refused with 409 says so on the row', async () => {
    server.use(http.post(`${API}/admin/clients/:id/approve`, () => HttpResponse.json({ error: { code: 'INVALID_STATE_TRANSITION' } }, { status: 409 })))
    const { user } = await openToday()
    const row = within(panel('Waiting for approval')).getByRole('listitem')
    await user.click(within(row).getByRole('button', { name: 'Approve' }))
    expect(await within(row).findByRole('alert')).toHaveTextContent('This item has already changed. Showing the latest.')
  })

})

describe('FE-ADM-28b: closed, empty and after closing', () => {
  it('a closed day', async () => {
    await openToday('/admin', new Date(at('2026-11-03', '10:30')))
    expect(screen.getByText('Closed today')).toBeVisible()
    expect(block('closure')[0]).toHaveTextContent('Closed today')
    expect(block('free')).toHaveLength(0)
    expect(within(screen.getByRole('region', { name: 'Up next' })).getByText('No more clients today')).toBeVisible()
  })

  it('an empty open day, with nothing needing Teion', async () => {
    server.use(
      http.get(`${API}/admin/appointments`, empty),
      http.get(`${API}/admin/clients`, empty),
      http.get(`${API}/admin/freed`, () => HttpResponse.json({ data: [] })),
    )
    await openToday('/admin', new Date(at('2026-11-06', '10:30')))
    expect(screen.getByText('No appointments today')).toBeVisible()
    expect(block('free')[0]).toHaveTextContent('Free 10:30 AM – 5:00 PM')
    expect(within(screen.getByRole('region', { name: 'Up next' })).getByText('No more clients today')).toBeVisible()
    expect(within(needsYou()).getByText('All caught up')).toBeVisible()
  })

  it('after closing: nothing free, no one next', async () => {
    await openToday('/admin', new Date(at('2026-11-04', '18:00')))
    expect(block('free')).toHaveLength(0)
    expect(block('appointment')).toHaveLength(2)
    expect(within(screen.getByRole('region', { name: 'Up next' })).getByText('No more clients today')).toBeVisible()
  })
})

describe('FE-ADM-29: freshness without polling', () => {
  it('refetches when the window comes back once the data is stale', async () => {
    await openToday()
    await waitFor(() => expect(apiCalls.filter((c) => c.path === '/api/v1/admin/summary')).toHaveLength(1))
    vi.setSystemTime(new Date(ADMIN_NOW.getTime() + 31_000))
    act(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
      window.dispatchEvent(new Event('visibilitychange'))
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
      window.dispatchEvent(new Event('visibilitychange'))
    })
    await waitFor(() => expect(apiCalls.filter((c) => c.path === '/api/v1/admin/summary')).toHaveLength(2))
  })

  it('asks nothing in 5 minutes without focus; says how fresh it is; Refresh asks again', async () => {
    const clock = pinTimers(ADMIN_NOW)
    const { user } = renderApp('/admin', { userOptions: { advanceTimers: vi.advanceTimersByTime } })
    await screen.findByRole('list', { name: 'The chair, in time order' })
    await waitFor(() => expect(screen.getByText('Updated just now')).toBeVisible())
    const before = apiCalls.length
    await act(() => clock.advance(5 * 60_000))
    expect(apiCalls.length).toBe(before)
    expect(screen.getByText('Updated 5 min ago')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(apiCalls.length).toBeGreaterThan(before))
    await waitFor(() => expect(screen.getByText('Updated just now')).toBeVisible())
  })
})

describe('FE-TODAY-CLS-02: Up next holds its place while today loads', () => {
  it('02a: a placeholder card while the list is on its way, never "No more clients today"', async () => {
    // On a phone Up next sits above the strip; on a laptop it waits for the strip with the rest of the grid (02h)
    setPhone()
    server.use(http.get(`${API}/admin/appointments`, () => new Promise(() => {})))
    pinDate(ADMIN_NOW)
    renderApp('/admin')
    await screen.findByRole('heading', { level: 1, name: /Today/ })
    const up = await screen.findByRole('region', { name: 'Up next' })
    expect(up).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByText('No more clients today')).toBeNull()
  })

  it('02b: another day has no Up next and no placeholder', async () => {
    await openToday('/admin?date=2026-11-05')
    expect(document.querySelector('.up-next')).toBeNull()
  })

  it('02c: once the list arrives the card shows and is no longer busy', async () => {
    await openToday()
    const up = screen.getByRole('region', { name: 'Up next' })
    expect(up).not.toHaveAttribute('aria-busy')
    expect(within(up).getByText('Ria Baptiste')).toBeVisible()
  })
})

describe('FE-TODAY-CLS-02 review: on a phone Needs you never depends on the strip for good', () => {
  it('02d: a failed closures list still lets Needs you show', async () => {
    setPhone()
    server.use(http.get(`${API}/admin/closures`, () => HttpResponse.json({ error: { code: 'INTERNAL' } }, { status: 500 })))
    pinDate(ADMIN_NOW)
    renderApp('/admin')
    await screen.findByRole('heading', { level: 1, name: /Today/ })
    expect(await screen.findByRole('region', { name: 'Needs you' }, { timeout: 20000 })).toBeInTheDocument()
  }, 30000)

  it('02e: stepping to the next day keeps Needs you on screen (no unmount, no blink)', async () => {
    setPhone()
    const { user } = await openToday()
    const before = needsYou()
    await user.click(screen.getByRole('link', { name: 'Next day' }))
    expect(before.isConnected).toBe(true)
    expect(needsYou()).toBe(before)
  })
})

// The owner's check of PR #37 (2026-12-09): on a laptop the strip's placeholder is shorter than the real strip,
// so the grid under it dropped as it filled in. Now the grid waits for the strip's first answer, as on a phone.
describe('FE-TODAY-CLS-02 laptop: what sits under the strip waits for it once', () => {
  it('02f: a failed closures list still lets Needs you show', async () => {
    setWide()
    server.use(http.get(`${API}/admin/closures`, () => HttpResponse.json({ error: { code: 'INTERNAL' } }, { status: 500 })))
    pinDate(ADMIN_NOW)
    renderApp('/admin')
    await screen.findByRole('heading', { level: 1, name: /Today/ })
    expect(await screen.findByRole('region', { name: 'Needs you' }, { timeout: 20000 })).toBeInTheDocument()
  }, 30000)

  it('02g: stepping to the next day keeps Needs you on screen (no unmount, no blink)', async () => {
    setWide()
    const { user } = await openToday()
    const before = needsYou()
    await user.click(screen.getByRole('link', { name: 'Next day' }))
    expect(before.isConnected).toBe(true)
    expect(needsYou()).toBe(before)
  })

  it('02h: while the strip is on its way, nothing sits under it', async () => {
    setWide()
    server.use(http.get(`${API}/admin/holds`, () => new Promise(() => {})))
    pinDate(ADMIN_NOW)
    renderApp('/admin')
    await screen.findByRole('heading', { level: 1, name: /Today/ })
    await waitFor(() => expect(screen.getByText('Open 9 AM – 5 PM · Trinidad time')).toBeVisible())
    expect(document.querySelector('.today-grid')).toBeNull()
    expect(screen.queryByRole('region', { name: 'Needs you' })).toBeNull()
  })
})
