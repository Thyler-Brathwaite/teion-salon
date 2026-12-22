// F7b Task 6: the Problems page and its nav count (FE-ADM-34; F7B-D..F; owner 2026-11-08).
import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_NOW, problemsFixture, summaryFixture } from '../support/fixtures/admin.js'
import { meFixture } from '../support/fixtures/me.js'
import { pinDate } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { renderApp } from '../support/renderApp.jsx'
import { API, apiCalls, server } from '../support/server.js'
import { setPhone, setWide } from '../support/viewport.js'

const asOwner = () => {
  setTestSession({ user: { id: 'user_owner' } })
  server.use(http.get(`${API}/me`, () => HttpResponse.json(meFixture({ isOwner: true }))))
}
const section = (name) => screen.getByRole('region', { name })
const rowsOf = (name) => within(section(name)).getAllByRole('listitem').filter((li) => li.dataset.row !== undefined)
const posted = (path) => apiCalls.find((c) => c.method === 'POST' && c.path === `/api/v1${path}`)

beforeEach(() => {
  asOwner()
  setWide()
})
afterEach(() => vi.useRealTimers())

async function openProblems() {
  pinDate(ADMIN_NOW)
  const app = renderApp('/admin/problems')
  await screen.findByRole('heading', { level: 1, name: 'Problems' })
  await screen.findByRole('region', { name: "Emails that didn't send" })
  return app
}

describe('FE-ADM-34: the Problems page', () => {
  it('one line per kind: email causes with their count and last time, then site problems not yet seen', async () => {
    await openProblems()
    const emails = rowsOf("Emails that didn't send")
    expect(emails).toHaveLength(2)
    expect(emails[0]).toHaveTextContent('The address was refused')
    expect(emails[0]).toHaveTextContent('14 emails · last 10:10 AM')
    expect(emails[1]).toHaveTextContent("The email service refused the site's key")
    expect(emails[1]).toHaveTextContent('1 email · last Tue 3 Nov, 9:00 AM')

    const site = rowsOf('Site problems')
    // prb-1 never seen; prb-2 seen, then it happened again; prb-3 seen and quiet since (folded away)
    expect(site).toHaveLength(2)
    expect(site[0]).toHaveTextContent('The site hit an error')
    expect(site[0]).toHaveTextContent('37 times by 9 people · last 10:00 AM')
    expect(site[1]).toHaveTextContent("The database couldn't be reached")
    expect(site[1]).toHaveTextContent('3 times by 2 people · last 8:00 AM')
    expect(within(section('Site problems')).getByText('Seen (1)')).toBeInTheDocument()
    expect(apiCalls.filter((c) => c.path.startsWith('/api/v1/admin/notifications'))).toEqual([])
  })

  it('Retry all retries the cause and says how many', async () => {
    const { user } = await openProblems()
    await user.click(within(rowsOf("Emails that didn't send")[0]).getByRole('button', { name: 'Retry all' }))
    await waitFor(() => expect(posted('/admin/notifications/retry')?.body).toEqual({ cause: 'address' }))
    // the toast and the screen-reader announcement both say it
    expect((await screen.findAllByText('Retrying 14 emails')).length).toBeGreaterThan(0)
  })

  it('Show details lists the latest emails of a cause (never the address), each with Retry; 409 and 404 are said on the row', async () => {
    server.use(
      http.post(`${API}/admin/notifications/ntf-a1/retry`, () => HttpResponse.json({ error: { code: 'INVALID_STATE_TRANSITION' } }, { status: 409 })),
      http.post(`${API}/admin/notifications/ntf-a2/retry`, () => HttpResponse.json({ error: { code: 'NOT_FOUND' } }, { status: 404 })),
    )
    const { user } = await openProblems()
    const row = rowsOf("Emails that didn't send")[0]
    const toggle = within(row).getByRole('button', { name: 'Show details' })
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const latest = within(row).getByRole('list', { name: 'Latest' })
    const items = within(latest).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('Booking confirmation · to the client · 10:10 AM')
    expect(row).not.toHaveTextContent('@')
    await user.click(within(items[0]).getByRole('button', { name: 'Retry' }))
    expect(await within(items[0]).findByRole('alert')).toHaveTextContent('This item has already changed. Showing the latest.')
    await user.click(within(items[1]).getByRole('button', { name: 'Retry' }))
    expect(await within(items[1]).findByRole('alert')).toHaveTextContent("We couldn't find that.")
  })

  it('Seen tucks a line away; it shows under "Seen" until it happens again', async () => {
    const { user } = await openProblems()
    await user.click(within(rowsOf('Site problems')[0]).getByRole('button', { name: 'Seen' }))
    await waitFor(() => expect(posted('/admin/problems/prb-1/seen')).toBeTruthy())
    await waitFor(() => expect(rowsOf('Site problems')).toHaveLength(1))
    expect(within(section('Site problems')).getByText('Seen (2)')).toBeInTheDocument()
  })

  it('details show where it happened, first and last time, and the request id with Copy', async () => {
    const { user } = await openProblems()
    const row = rowsOf('Site problems')[0]
    await user.click(within(row).getByRole('button', { name: 'Show details' }))
    expect(row).toHaveTextContent('POST /api/v1/me/appointments')
    expect(row).toHaveTextContent('First Tue 3 Nov, 8:00 AM')
    expect(row).toHaveTextContent('req-abc-123')
    await user.click(within(row).getByRole('button', { name: 'Copy the request id' }))
    // user-event stands in for the clipboard
    expect(await navigator.clipboard.readText()).toBe('req-abc-123')
    expect(await within(row).findByText('Copied')).toBeInTheDocument()
  })

  it('with nothing wrong: "Nothing has gone wrong."', async () => {
    server.use(http.get(`${API}/admin/problems`, () => HttpResponse.json(problemsFixture({ emailGroups: [], problems: [], unseen: 0 }))))
    pinDate(ADMIN_NOW)
    renderApp('/admin/problems')
    expect(await screen.findByText('Nothing has gone wrong.')).toBeVisible()
  })
})

describe('FE-ADM-34: the nav count', () => {
  it('the sidebar shows how many lines are new; none when there are none', async () => {
    await openProblems()
    const nav = screen.getByRole('navigation', { name: 'Admin' })
    expect(within(nav).getByRole('link', { name: /^Problems\W+4 new$/ })).toHaveAttribute('aria-current', 'page')
  })

  it('no count when nothing is new', async () => {
    server.use(http.get(`${API}/admin/summary`, () => HttpResponse.json(summaryFixture({ problemsUnseen: 0 }))))
    await openProblems()
    const nav = screen.getByRole('navigation', { name: 'Admin' })
    expect(within(nav).getByRole('link', { name: 'Problems' })).toBeInTheDocument()
  })

  it('on a phone, More carries the count and Problems is under it', async () => {
    setPhone()
    pinDate(ADMIN_NOW)
    const { user } = renderApp('/admin')
    const more = await screen.findByRole('button', { name: /^More\W+4 new$/ })
    await user.click(more)
    expect(within(screen.getByRole('navigation', { name: 'More' })).getByRole('link', { name: /^Problems\W+4 new$/ })).toHaveAttribute('href', '/admin/problems')
  })
})

// Reminders plan, Task 3 (R-G)
describe('FE-ADM-62: a failed reminder is named', () => {
  it('reads "Reminder" on Problems', async () => {
    const base = problemsFixture()
    const reminder = { ...base.emailGroups[0].latest[0], id: 'ntf-r1', eventType: 'appointment.reminder' }
    server.use(http.get(`${API}/admin/problems`, () => HttpResponse.json(problemsFixture({ emailGroups: [{ ...base.emailGroups[0], latest: [reminder] }] }))))
    const { user } = await openProblems()
    const row = rowsOf("Emails that didn't send")[0]
    await user.click(within(row).getByRole('button', { name: 'Show details' }))
    const items = within(within(row).getByRole('list', { name: 'Latest' })).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('Reminder · to the client · 10:10 AM')
  })
})
