// F7b Task 9: the Book sheet: the walk-in email (FE-ADM-36, 36b), the walk-in key, and three F7a leftovers (F7B-T).
import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_NOW, APPTS } from '../support/fixtures/admin.js'
import { meFixture } from '../support/fixtures/me.js'
import { pinDate } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { renderApp } from '../support/renderApp.jsx'
import { API, apiCalls, server } from '../support/server.js'
import { setWide } from '../support/viewport.js'

const asOwner = () => {
  setTestSession({ user: { id: 'user_owner' } })
  server.use(http.get(`${API}/me`, () => HttpResponse.json(meFixture({ isOwner: true }))))
}
const sheet = () => screen.getByRole('dialog', { name: /^(Book an appointment|Move the appointment)$/ })
const inSheet = () => within(sheet())
const walkIns = () => apiCalls.filter((c) => c.method === 'POST' && c.path === '/api/v1/admin/clients')
const err = (status, code) => HttpResponse.json({ error: { code } }, { status })

beforeEach(() => {
  asOwner()
  setWide()
  pinDate(ADMIN_NOW)
  sessionStorage.clear()
})
afterEach(() => vi.useRealTimers())

async function openToday() {
  const app = renderApp('/admin')
  await screen.findByRole('list', { name: 'The chair, in time order' })
  return app
}

async function newWalkIn(user, { email = '' } = {}) {
  await user.click(screen.getByRole('button', { name: 'Book' }))
  await user.click(inSheet().getByRole('button', { name: 'New walk-in' }))
  await user.type(inSheet().getByRole('textbox', { name: 'First name' }), 'Ann')
  await user.type(inSheet().getByRole('textbox', { name: 'Last name' }), 'Lee')
  await user.type(inSheet().getByRole('textbox', { name: 'Phone' }), '868-555-1234')
  if (email) await user.type(inSheet().getByRole('textbox', { name: 'Email (optional)' }), email)
}

async function toCheck(user) {
  await user.click(await inSheet().findByRole('checkbox', { name: /^Hair Styling/ }))
  await user.click(inSheet().getByRole('button', { name: 'Continue' }))
  await user.click(await inSheet().findByRole('button', { name: 'Thu 5 Nov, 11:00 AM' }))
  return inSheet().findByRole('heading', { name: 'Check' })
}

describe('FE-ADM-36: a walk-in or caller can leave an email (owner 2026-11-08, F7B-P)', () => {
  it('the email is sent with the walk-in, and Email the client is then on', async () => {
    const { user } = await openToday()
    await newWalkIn(user, { email: 'Ann.Lee@Example.com ' })
    await user.click(inSheet().getByRole('button', { name: 'Add client' }))
    await waitFor(() => expect(walkIns()[0]?.body).toEqual({ firstName: 'Ann', lastName: 'Lee', phone: '+18685551234', email: 'ann.lee@example.com', tier: 'new' }))
    await toCheck(user)
    expect(inSheet().getByRole('checkbox', { name: 'Email the client' })).toBeChecked()
  })

  it('an email that does not read as one is refused before sending', async () => {
    const { user } = await openToday()
    await newWalkIn(user, { email: 'ann@' })
    await user.click(inSheet().getByRole('button', { name: 'Add client' }))
    expect(inSheet().getByText('Enter an email like name@example.com.')).toBeVisible()
    expect(walkIns()).toHaveLength(0)
  })

  it('without an email, Email the client stays off and says why', async () => {
    const { user } = await openToday()
    await newWalkIn(user)
    await user.click(inSheet().getByRole('button', { name: 'Add client' }))
    await waitFor(() => expect(walkIns()[0]?.body).toEqual({ firstName: 'Ann', lastName: 'Lee', phone: '+18685551234', tier: 'new' }))
    await toCheck(user)
    expect(inSheet().getByRole('checkbox', { name: 'Email the client' })).not.toBeChecked()
    expect(inSheet().getByRole('checkbox', { name: 'Email the client' })).toBeDisabled()
  })

  it('FE-ADM-36b: an email already on another client is not saved, and the sheet says so', async () => {
    server.use(
      http.post(`${API}/admin/clients`, async ({ request }) => {
        const body = await request.json()
        return HttpResponse.json({ id: 'client-walkin', clerkLinked: false, status: 'approved', source: 'admin_created', version: 1, ...body, email: null }, { status: 201 })
      }),
    )
    const { user } = await openToday()
    await newWalkIn(user, { email: 'ria@example.com' })
    await user.click(inSheet().getByRole('button', { name: 'Add client' }))
    expect(await inSheet().findByText("That email is already on another client's record, so it wasn't saved. Search for them instead.")).toBeVisible()
    await toCheck(user)
    expect(inSheet().getByRole('checkbox', { name: 'Email the client' })).not.toBeChecked()
  })
})

describe('the walk-in key (B6c, F7B-Q)', () => {
  it('a dropped connection keeps the key; Add client again reuses it; another body gets a new one', async () => {
    let calls = 0
    server.use(
      http.post(`${API}/admin/clients`, async ({ request }) => {
        calls += 1
        if (calls === 1) return HttpResponse.error()
        const body = await request.json()
        return HttpResponse.json({ id: 'client-walkin', status: 'approved', version: 1, email: null, ...body }, { status: 201 })
      }),
    )
    const { user } = await openToday()
    await newWalkIn(user)
    await user.click(inSheet().getByRole('button', { name: 'Add client' }))
    expect(await inSheet().findByRole('alert')).toBeVisible()
    await user.click(inSheet().getByRole('button', { name: 'Add client' }))
    await waitFor(() => expect(walkIns()).toHaveLength(2))
    expect(walkIns()[1].key).toBe(walkIns()[0].key)
    expect(walkIns()[0].key).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('a changed body is a new intent with a new key', async () => {
    server.use(http.post(`${API}/admin/clients`, () => HttpResponse.error()))
    const { user } = await openToday()
    await newWalkIn(user)
    await user.click(inSheet().getByRole('button', { name: 'Add client' }))
    await inSheet().findByRole('alert')
    await user.type(inSheet().getByRole('textbox', { name: 'Last name' }), 'n')
    await user.click(inSheet().getByRole('button', { name: 'Add client' }))
    await waitFor(() => expect(walkIns()).toHaveLength(2))
    expect(walkIns()[1].key).not.toBe(walkIns()[0].key)
  })
})

describe('F7B-T: three F7a leftovers', () => {
  async function completeDraft(user) {
    await user.click(screen.getByRole('button', { name: 'Book' }))
    await user.type(inSheet().getByRole('combobox', { name: "Who's calling?" }), 'Ria')
    await user.click(await inSheet().findByRole('option', { name: /^Ria Baptiste/ }))
    await toCheck(user)
    await user.click(inSheet().getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Book an appointment' })).toBeNull())
  }

  it('a complete leftover draft asks before anything is merged into it: Start over', async () => {
    const { user } = await openToday()
    await completeDraft(user)
    await user.click(screen.getByRole('button', { name: 'Book 11:15 AM' }))
    expect(inSheet().getByText('Continue the booking for Ria B.?')).toBeVisible()
    await user.click(inSheet().getByRole('button', { name: 'Start over' }))
    expect(inSheet().getByRole('combobox', { name: "Who's calling?" })).toHaveValue('')
    expect(inSheet().queryByText(/Ria Baptiste/)).toBeNull()
  })

  it('… or Continue, which keeps the leftover booking as it was', async () => {
    const { user } = await openToday()
    await completeDraft(user)
    await user.click(screen.getByRole('button', { name: 'Book' }))
    await user.click(inSheet().getByRole('button', { name: 'Continue' }))
    expect(await inSheet().findByRole('heading', { name: 'Check' })).toBeVisible()
    expect(inSheet().getByText('Ria Baptiste')).toBeVisible()
    expect(inSheet().getByText('Thu 5 Nov, 11:00 AM')).toBeVisible()
  })

  it('Change client clears an override question that was about the old booking', async () => {
    server.use(http.post(`${API}/admin/appointments`, () => err(422, 'INSUFFICIENT_NOTICE')))
    const { user } = await openToday()
    await user.click(screen.getByRole('button', { name: 'Book 11:15 AM' }))
    await user.type(inSheet().getByRole('combobox', { name: "Who's calling?" }), 'Ria')
    await user.click(await inSheet().findByRole('option', { name: /^Ria Baptiste/ }))
    await user.click(await inSheet().findByRole('checkbox', { name: /^Hair Styling/ }))
    await user.click(inSheet().getByRole('button', { name: 'Continue' }))
    await user.click(inSheet().getByRole('button', { name: 'Book' }))
    expect(await inSheet().findByText('This is inside the minimum notice.')).toBeVisible()
    // another client: the question was about Ria's booking, so it goes, and doesn't come back
    await user.click(inSheet().getByRole('button', { name: 'Change client' }))
    await user.type(inSheet().getByRole('combobox', { name: "Who's calling?" }), 'Kei')
    await user.click(await inSheet().findByRole('option', { name: /^Keisha Mohammed/ }))
    expect(await inSheet().findByRole('heading', { name: 'Check' })).toBeVisible()
    expect(inSheet().queryByText('This is inside the minimum notice.')).toBeNull()
    expect(inSheet().queryByRole('button', { name: 'Book anyway' })).toBeNull()
  })

  it('reschedule: after a time is picked, the focus goes to the Check step', async () => {
    const { user } = renderApp(`/admin/appointments/${APPTS.ria().id}`)
    await user.click(await screen.findByRole('button', { name: 'Reschedule' }))
    await user.click(await inSheet().findByRole('button', { name: 'Thu 5 Nov, 11:00 AM' }))
    await waitFor(() => expect(document.activeElement).toBe(inSheet().getByRole('heading', { name: 'Check' })))
  })
})
