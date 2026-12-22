// Step D (01 §3.26 ideas 11–17, built 2026-11-07): booking and account feedback. The motion itself is checked
// in the browser (e2e/stepD.spec.js); here, what it hangs on: busy buttons, the row's arrow and its own Cancel,
// and a status pill that marks a change.
import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appointmentFixture, wigFixture } from '../support/fixtures/appointments.js'
import { meAs } from '../support/fixtures/me.js'
import { pinDate } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { renderApp } from '../support/renderApp.jsx'
import { API, server } from '../support/server.js'

let current
let posts
let gate
beforeEach(() => {
  pinDate()
  setTestSession({ user: { id: 'user_new' } })
  current = { 'appt-1': appointmentFixture(), 'appt-2': wigFixture() }
  posts = []
  gate = null
  server.use(
    http.get(`${API}/me`, () => HttpResponse.json(meAs('returning', { eligibility: { upcomingCount: 2 } }))),
    http.get(`${API}/me/appointments`, () => HttpResponse.json({ data: Object.values(current), nextCursor: null })),
    http.get(`${API}/me/appointments/:id`, ({ params }) => HttpResponse.json(current[params.id])),
    http.post(`${API}/me/appointments/:id/cancel`, async ({ params }) => {
      posts.push(params.id)
      if (gate) await gate
      current[params.id] = appointmentFixture({ id: params.id, status: 'cancelled', canCancel: false, cancellation: { at: '2026-11-02T12:00:00Z', by: 'client' } })
      return HttpResponse.json(current[params.id])
    }),
  )
})
afterEach(() => vi.useRealTimers())

const rows = () => screen.getAllByRole('listitem').filter((li) => li.closest('.appt-list'))
const dialog = () => screen.getByRole('dialog', { name: 'Cancel this appointment?' })

describe('idea 14: rows read as clickable', () => {
  it('each row has a decorative arrow and its place in the cascade', async () => {
    renderApp('/account/appointments')
    await screen.findByRole('link', { name: 'Thu 12 Nov · 11:00 AM' })
    rows().forEach((row, i) => {
      const arrow = row.querySelector('.appt-arrow')
      expect(arrow).toHaveAttribute('aria-hidden', 'true')
      expect(row.style.getPropertyValue('--i')).toBe(String(i))
    })
  })
})

describe('idea 15: Cancel on the row', () => {
  it('a cancellable row has its own Cancel, which opens the same sheet and cancels', async () => {
    const { user } = renderApp('/account/appointments')
    await screen.findByRole('link', { name: 'Thu 12 Nov · 11:00 AM' })
    const [first, second] = rows()
    const cancel = within(first).getByRole('button', { name: 'Cancel the appointment on Thu 12 Nov · 11:00 AM' })
    expect(within(second).queryByRole('button', { name: /^Cancel/ })).toBeNull() // inside 48 h: call instead
    await user.click(cancel)
    expect(within(dialog()).getByRole('button', { name: 'Keep appointment' })).toHaveFocus()
    await user.click(within(dialog()).getByRole('button', { name: 'Cancel appointment' }))
    await waitFor(() => expect(within(rows()[0]).getByText('Cancelled')).toBeVisible())
    expect(posts).toEqual(['appt-1'])
    expect(within(rows()[0]).queryByRole('button', { name: /^Cancel/ })).toBeNull()
    // the trigger is gone, so the focus goes to the row's own link, not the page
    expect(within(rows()[0]).getByRole('link', { name: 'Thu 12 Nov · 11:00 AM' })).toHaveFocus()
  })
})

describe('final review: a cancel shows on its row even if the list cannot refresh', () => {
  it('the row reads Cancelled and offers no Cancel, though the list refetch failed', async () => {
    const { user } = renderApp('/account/appointments')
    await screen.findByRole('link', { name: 'Thu 12 Nov · 11:00 AM' })
    server.use(http.get(`${API}/me/appointments`, () => HttpResponse.json({ error: { code: 'INTERNAL' } }, { status: 500 })))
    await user.click(within(rows()[0]).getByRole('button', { name: /^Cancel the appointment/ }))
    await user.click(within(dialog()).getByRole('button', { name: 'Cancel appointment' }))
    await waitFor(() => expect(within(rows()[0]).getByText('Cancelled')).toBeVisible())
    expect(within(rows()[0]).queryByRole('button', { name: /^Cancel the appointment/ })).toBeNull()
  })
})

describe('idea 16: the status changes in place', () => {
  it('on the list, the pill that changed is marked; the others are not', async () => {
    const { user } = renderApp('/account/appointments')
    await screen.findByRole('link', { name: 'Thu 12 Nov · 11:00 AM' })
    expect(document.querySelectorAll('.pill[data-changed]')).toHaveLength(0)
    await user.click(within(rows()[0]).getByRole('button', { name: /^Cancel the appointment/ }))
    await user.click(within(dialog()).getByRole('button', { name: 'Cancel appointment' }))
    await waitFor(() => expect(within(rows()[0]).getByText('Cancelled')).toHaveAttribute('data-changed'))
    expect(within(rows()[1]).getByText('Confirmed')).not.toHaveAttribute('data-changed')
  })

  it('on the appointment page, the pill is marked once it changes', async () => {
    const { user } = renderApp('/account/appointments/appt-1')
    const pill = await screen.findByText('Confirmed')
    expect(pill).not.toHaveAttribute('data-changed')
    await user.click(screen.getByRole('button', { name: 'Cancel appointment' }))
    await user.click(within(dialog()).getByRole('button', { name: 'Cancel appointment' }))
    expect(await screen.findByText('Cancelled')).toHaveAttribute('data-changed')
  })
})

describe('idea 11: a waiting button says so', () => {
  it('the cancel button is aria-busy while its request runs, and not after', async () => {
    let open
    gate = new Promise((resolve) => {
      open = resolve
    })
    const { user } = renderApp('/account/appointments/appt-1')
    await user.click(await screen.findByRole('button', { name: 'Cancel appointment' }))
    await user.click(within(dialog()).getByRole('button', { name: 'Cancel appointment' }))
    expect(await within(dialog()).findByRole('button', { name: 'Cancelling…' })).toHaveAttribute('aria-busy', 'true')
    open()
    expect(await screen.findByText('Cancelled')).toBeVisible()
  })
})
