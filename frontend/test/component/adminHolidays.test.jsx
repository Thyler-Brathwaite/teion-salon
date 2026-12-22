// Public holidays on Today › Needs you (public holidays plan, Task 5): FE-HOL-01..03.
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_NOW, summaryFixture } from '../support/fixtures/admin.js'
import { meFixture } from '../support/fixtures/me.js'
import { pinDate } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { renderApp } from '../support/renderApp.jsx'
import { API, apiCalls, server } from '../support/server.js'
import { setWide } from '../support/viewport.js'

const NEW_YEAR = { date: '2027-01-01', name: "New Year's Day", appointmentCount: 1 }

beforeEach(() => {
  setTestSession({ user: { id: 'user_owner' } })
  server.use(http.get(`${API}/me`, () => HttpResponse.json(meFixture({ isOwner: true }))))
  setWide()
})
afterEach(() => vi.useRealTimers())

// The summary answers with the holidays given, until Keep open has been posted
function withHolidays(list) {
  let kept = false
  server.use(
    http.get(`${API}/admin/summary`, () => HttpResponse.json(summaryFixture({ holidaysToDecide: kept ? [] : list }))),
    http.post(`${API}/admin/holidays/:date/keep-open`, () => {
      kept = true
      return new HttpResponse(null, { status: 204 })
    }),
  )
}

async function openToday() {
  pinDate(ADMIN_NOW)
  renderApp('/admin')
  await screen.findByRole('list', { name: 'The chair, in time order' })
}

const holidayGroup = () => screen.findByRole('region', { name: 'Public holidays' })

describe('FE-HOL-01: booked holidays wait on Needs you', () => {
  it('shows the holiday, its bookings, that it can still be booked, and both choices', async () => {
    withHolidays([NEW_YEAR])
    await openToday()
    const group = await holidayGroup()
    expect(within(group).getByText("New Year's Day · Fri 1 Jan: 1 booking")).toBeInTheDocument()
    expect(within(group).getByText('Clients can still book this day until you decide.')).toBeInTheDocument()
    expect(within(group).getByRole('button', { name: 'Close the day' })).toBeInTheDocument()
    expect(within(group).getByRole('button', { name: 'Keep open' })).toBeInTheDocument()
  })

  it('has no group when nothing waits', async () => {
    withHolidays([])
    await openToday()
    await screen.findByRole('heading', { name: 'Needs you' })
    expect(screen.queryByRole('region', { name: 'Public holidays' })).toBeNull()
  })
})

describe('FE-HOL-02: Close the day', () => {
  it('opens Add closure for that whole day with its name, and sends the holidayKey', async () => {
    withHolidays([NEW_YEAR])
    const user = userEvent.setup()
    await openToday()
    await user.click(within(await holidayGroup()).getByRole('button', { name: 'Close the day' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('radio', { name: 'Whole days' })).toBeChecked()
    expect(within(dialog).getByLabelText('First day')).toHaveValue('2027-01-01')
    expect(within(dialog).getByLabelText('Last day')).toHaveValue('2027-01-01')
    expect(within(dialog).getByLabelText(/shown on the website/i)).toHaveValue("New Year's Day")
    await user.click(within(dialog).getByRole('button', { name: 'Add closure' }))
    await waitFor(() => {
      const post = apiCalls.find((c) => c.method === 'POST' && c.path === '/api/v1/admin/closures')
      expect(post?.body).toMatchObject({ holidayKey: '2027-01-01', publicLabel: "New Year's Day" })
    })
  })
})

describe('FE-HOL-03: Keep open', () => {
  it('posts Keep open for that date and the row leaves', async () => {
    withHolidays([NEW_YEAR])
    const user = userEvent.setup()
    await openToday()
    await user.click(within(await holidayGroup()).getByRole('button', { name: 'Keep open' }))
    await waitFor(() => expect(apiCalls.some((c) => c.method === 'POST' && c.path === '/api/v1/admin/holidays/2027-01-01/keep-open')).toBe(true))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Public holidays' })).toBeNull())
  })
})
