// F7a Task 4: the Book sheet (FE-ADM-06, 09..13, 30, 30b, 30c, 31; F7A-H..J, F7A-N).
import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_NOW, APPTS, TODAY, TOMORROW, adminAppointmentsFor, at } from '../support/fixtures/admin.js'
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
const sheet = () => screen.getByRole('dialog', { name: 'Book an appointment' })
const inSheet = () => within(sheet())
const search = () => inSheet().getByRole('combobox', { name: "Who's calling?" })
const posts = () => apiCalls.filter((c) => c.method === 'POST' && c.path === '/api/v1/admin/appointments')
const clientQueries = () => apiCalls.filter((c) => c.method === 'GET' && c.path === '/api/v1/admin/clients' && c.query.status !== 'pending')
const err = (status, code) => HttpResponse.json({ error: { code } }, { status })

beforeEach(() => {
  asOwner()
  setWide()
  pinDate(ADMIN_NOW)
})
afterEach(() => vi.useRealTimers())

async function openToday() {
  const app = renderApp('/admin')
  await screen.findByRole('list', { name: 'The chair, in time order' })
  return app
}

async function openSheet(user) {
  await user.click(screen.getByRole('button', { name: 'Book' }))
  return sheet()
}

async function chooseClient(user, text = 'Ria', option = /^Ria Baptiste/) {
  await user.type(search(), text)
  await user.click(await inSheet().findByRole('option', { name: option }))
}

// Pricing part 1: services are ticked (1–4), then Continue
async function chooseService(user, name = /^Hair Styling/) {
  await user.click(await inSheet().findByRole('checkbox', { name }))
  await user.click(inSheet().getByRole('button', { name: 'Continue' }))
}

async function chooseOpening(user, name = 'Thu 5 Nov, 11:00 AM') {
  await user.click(await inSheet().findByRole('button', { name }))
}

describe('FE-ADM-30: where the sheet opens from', () => {
  it('+ Book opens it empty, with focus in the search', async () => {
    const { user } = await openToday()
    await openSheet(user)
    expect(search()).toHaveFocus()
    expect(search()).toHaveValue('')
    expect(sheet()).not.toHaveAttribute('data-instant')
  })

  it('a free gap opens it with that day and time', async () => {
    const { user } = await openToday()
    await user.click(screen.getByRole('button', { name: 'Book 11:15 AM' }))
    expect(inSheet().getByText('Wed 4 Nov, 11:15 AM')).toBeVisible()
    expect(search()).toHaveFocus()
  })

  it('FE-ADM-30b: N opens it and Esc closes it, both without motion', async () => {
    const { user } = await openToday()
    await user.keyboard('n')
    expect(sheet()).toHaveAttribute('data-instant')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Book an appointment' })).not.toBeInTheDocument())
    expect(document.querySelector('dialog.dialog--panel')).toHaveAttribute('data-instant')
  })

  it('FE-ADM-30c: N typed in a field types an n', async () => {
    const { user } = await openToday()
    const probe = document.createElement('input')
    probe.setAttribute('aria-label', 'Probe')
    document.body.append(probe)
    await user.type(probe, 'Ann')
    expect(probe).toHaveValue('Ann')
    expect(screen.queryByRole('dialog', { name: 'Book an appointment' })).not.toBeInTheDocument()
    probe.remove()
    await openSheet(user)
    await user.type(search(), 'Ann')
    expect(search()).toHaveValue('Ann')
  })

  it('Close keeps focus where it was; the trigger gets it back', async () => {
    const { user } = await openToday()
    const trigger = screen.getByRole('button', { name: 'Book' })
    await openSheet(user)
    await user.click(inSheet().getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(trigger).toHaveFocus())
  })
})

describe("FE-ADM-06 / FE-ADM-09: who's calling", () => {
  it('waits 300 ms, trims, and sends special characters as typed', async () => {
    const { user } = await openToday()
    await openSheet(user)
    await user.type(search(), "  O'Brien (x) ")
    expect(clientQueries()).toHaveLength(0)
    await waitFor(() => expect(clientQueries().length).toBeGreaterThan(0))
    expect(clientQueries().at(-1).query.q).toBe("O'Brien (x)")
    expect(clientQueries().map((c) => c.query.q)).not.toContain("O'")
  })

  it('caps the search at 50 characters', async () => {
    const { user } = await openToday()
    await openSheet(user)
    await user.type(search(), 'a'.repeat(60))
    await waitFor(() => expect(clientQueries().length).toBeGreaterThan(0))
    expect(clientQueries().at(-1).query.q).toBe('a'.repeat(50))
  })

  it('rows name the phone and New/Returning; choosing one folds the step', async () => {
    const { user } = await openToday()
    await openSheet(user)
    await user.type(search(), 'Ria')
    const option = await inSheet().findByRole('option', { name: 'Ria Baptiste, 868-555-0123, Returning' })
    await user.click(option)
    expect(inSheet().getByText('Ria Baptiste')).toBeVisible()
    expect(inSheet().getByRole('button', { name: 'Change client' })).toBeVisible()
    expect(inSheet().queryByRole('combobox', { name: "Who's calling?" })).not.toBeInTheDocument()
  })

  it('a client waiting for approval says so and can be approved inline, then chosen', async () => {
    const { user } = await openToday()
    await openSheet(user)
    await user.type(search(), 'Tara')
    const waiting = await inSheet().findByRole('list', { name: 'Not approved yet' })
    expect(waiting).toHaveTextContent('Tara Singh · Waiting for approval')
    expect(inSheet().queryByRole('option', { name: /^Tara/ })).not.toBeInTheDocument()
    await user.click(within(waiting).getByRole('button', { name: 'Approve Tara Singh' }))
    await waitFor(() => expect(apiCalls.some((c) => c.path === '/api/v1/admin/clients/client-tara/approve')).toBe(true))
    expect(await inSheet().findByText('Tara Singh')).toBeVisible()
    expect(inSheet().getByRole('button', { name: 'Change client' })).toBeVisible()
  })

  it('FE-ADM-09: + New walk-in creates the client (New client by default) and chooses it', async () => {
    const { user } = await openToday()
    await openSheet(user)
    await user.click(inSheet().getByRole('button', { name: 'New walk-in' }))
    await user.type(inSheet().getByRole('textbox', { name: 'First name' }), 'Ann')
    await user.type(inSheet().getByRole('textbox', { name: 'Last name' }), 'Lee')
    await user.type(inSheet().getByRole('textbox', { name: 'Phone' }), '868-555-1234')
    expect(inSheet().getByRole('radio', { name: 'New client' })).toBeChecked()
    await user.click(inSheet().getByRole('button', { name: 'Add client' }))
    await waitFor(() => expect(apiCalls.find((c) => c.method === 'POST' && c.path === '/api/v1/admin/clients')?.body).toEqual({ firstName: 'Ann', lastName: 'Lee', phone: '+18685551234', tier: 'new' }))
    expect(await inSheet().findByText('Ann Lee')).toBeVisible()
  })

  it('FE-ADM-09: a walk-in needs both names, and a phone that reads as one', async () => {
    const { user } = await openToday()
    await openSheet(user)
    await user.click(inSheet().getByRole('button', { name: 'New walk-in' }))
    await user.type(inSheet().getByRole('textbox', { name: 'Phone' }), '12')
    await user.click(inSheet().getByRole('button', { name: 'Add client' }))
    expect(inSheet().getByText('Enter a first and last name.')).toBeVisible()
    expect(inSheet().getByText('Enter a phone number like 868-555-1234.')).toBeVisible()
    expect(apiCalls.some((c) => c.method === 'POST' && c.path === '/api/v1/admin/clients')).toBe(false)
  })
})

describe('services and FE-ADM-10: when', () => {
  it('services: active ones only, with length and price', async () => {
    const { user } = await openToday()
    await openSheet(user)
    await chooseClient(user)
    expect(await inSheet().findByRole('checkbox', { name: 'Hair Styling · 1 hour · TTD 250' })).toBeVisible()
    expect(inSheet().getByRole('checkbox', { name: 'Consultation · 30 minutes · Free' })).toBeVisible()
    expect(inSheet().queryByRole('checkbox', { name: /Old Perm/ })).not.toBeInTheDocument()
  })

  it('next openings come first; choosing one goes to Check', async () => {
    const { user } = await openToday()
    await openSheet(user)
    await chooseClient(user)
    await chooseService(user)
    const openings = await inSheet().findByRole('list', { name: 'Next openings' })
    expect(within(openings).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Thu 5 Nov, 11:00 AM',
      'Thu 5 Nov, 11:30 AM',
      'Thu 5 Nov, 12:00 PM',
      'Thu 5 Nov, 12:30 PM',
      'Fri 6 Nov, 9:00 AM',
      'Fri 6 Nov, 9:30 AM',
    ])
    await chooseOpening(user)
    expect(inSheet().getByRole('heading', { name: 'Check' })).toBeVisible()
    expect(inSheet().getByText('Thu 5 Nov, 11:00 AM · Trinidad time')).toBeVisible()
  })

  it('FE-ADM-10: Pick a day shows every 15-minute start, each blocked one with its reason in words', async () => {
    const { user } = await openToday()
    await openSheet(user)
    await chooseClient(user)
    await chooseService(user)
    await user.click(await inSheet().findByRole('button', { name: 'Pick a day' }))
    await user.click(inSheet().getByRole('button', { name: /, 5 November 2026\b/ }))
    const times = await inSheet().findByRole('radiogroup', { name: 'Times on Thu 5 Nov · Trinidad time' })
    const radios = within(times).getAllByRole('radio')
    expect(radios).toHaveLength(64)
    const named = (re) => within(times).getByRole('radio', { name: re })
    expect(named(/^11:00 AM$/)).toBeEnabled()
    expect(named(/^10:00 AM Booked$/)).toBeDisabled()
    expect(named(/^2:00 PM Held$/)).toBeDisabled()
    expect(named(/^3:30 PM Closed$/)).toBeDisabled()
    expect(named(/^6:00 AM Outside hours · needs a reason$/)).toBeEnabled()
    await user.click(named(/^11:00 AM$/))
    expect(inSheet().getByRole('heading', { name: 'Check' })).toBeVisible()
  })

  it('FE-ADM-10: today shows Past and Too soon', async () => {
    const { user } = await openToday()
    await openSheet(user)
    await chooseClient(user)
    await chooseService(user)
    await user.click(await inSheet().findByRole('button', { name: 'Pick a day' }))
    await user.click(inSheet().getByRole('button', { name: /, 4 November 2026\b/ }))
    const times = await inSheet().findByRole('radiogroup', { name: 'Times on Wed 4 Nov · Trinidad time' })
    expect(within(times).getByRole('radio', { name: /^10:00 AM Past/ })).toBeDisabled()
    expect(within(times).getByRole('radio', { name: /^3:45 PM Too soon · needs a reason$/ })).toBeEnabled()
  })
})

describe('Check and FE-ADM-13', () => {
  it('books with the key, says so in a toast with View, announces it and closes', async () => {
    const { user } = await openToday()
    await openSheet(user)
    await chooseClient(user)
    await chooseService(user)
    await chooseOpening(user)
    expect(inSheet().getByRole('checkbox', { name: 'Email the client' })).toBeChecked()
    await user.click(inSheet().getByRole('button', { name: 'Book' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    await waitFor(() =>
      expect(posts()[0].body).toEqual({ clientId: 'client-ria', serviceId: 'svc-hair-styling', startAt: at(TOMORROW, '11:00'), notifyClient: true }),
    )
    expect(posts()[0].key).toMatch(/^[0-9a-f-]{36}$/)
    expect(await screen.findByText('Booked: Ria B., Thu 5 Nov, 11:00 AM')).toBeVisible()
    expect(screen.getByRole('link', { name: 'View' })).toHaveAttribute('href', '/admin/appointments/appt-new')
    expect(screen.getByText('Booked Ria B. at 11:00 AM')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Book an appointment' })).not.toBeInTheDocument())
  })

  it('FE-ADM-13: no email on file: off, disabled, said so; notes go as the owner notes', async () => {
    const { user } = await openToday()
    await openSheet(user)
    await chooseClient(user, 'Dana', /^Dana Ali/)
    await chooseService(user)
    await chooseOpening(user)
    const email = inSheet().getByRole('checkbox', { name: 'Email the client' })
    expect(email).not.toBeChecked()
    expect(email).toBeDisabled()
    expect(inSheet().getByText('No email on file')).toBeVisible()
    await user.type(inSheet().getByRole('textbox', { name: 'Notes (only you see them)' }), 'Walk-in,{Enter}pays cash')
    await user.click(inSheet().getByRole('button', { name: 'Book' }))
    await waitFor(() => expect(posts()[0]?.body).toMatchObject({ clientId: 'client-dana', notifyClient: false, ownerNotes: 'Walk-in, pays cash' }))
  })

  it('the booked block lands on the strip once', async () => {
    let booked = false
    server.use(
      http.post(`${API}/admin/appointments`, async ({ request }) => {
        const body = await request.json()
        booked = true
        return HttpResponse.json({ ...APPTS.ria(), id: 'appt-new', startAt: body.startAt, endAt: at(TODAY, '16:45'), blockEndAt: at(TODAY, '17:00') }, { status: 201 })
      }),
      http.get(`${API}/admin/appointments`, ({ request }) => {
        const body = adminAppointmentsFor(new URL(request.url).searchParams)
        if (booked && new URL(request.url).searchParams.get('from') === TODAY) {
          body.data = [...body.data, { ...APPTS.ria(), id: 'appt-new', startAt: at(TODAY, '15:45'), endAt: at(TODAY, '16:45'), blockEndAt: at(TODAY, '17:00') }]
        }
        return HttpResponse.json(body)
      }),
    )
    const { user } = await openToday()
    await user.click(screen.getByRole('button', { name: 'Book 3:45 PM' }))
    await chooseClient(user)
    await chooseService(user)
    await user.click(inSheet().getByRole('button', { name: 'Book' }))
    await waitFor(() => expect(document.querySelector('[data-kind="appointment"][data-landed]')).not.toBeNull())
    expect(document.querySelectorAll('[data-landed]')).toHaveLength(1)
  })
})

describe('FE-ADM-11 / 11b / 12: refusals', () => {
  async function toCheck() {
    const app = renderApp('/admin')
    await screen.findByRole('list', { name: 'The chair, in time order' })
    await app.user.click(screen.getByRole('button', { name: 'Book 11:15 AM' }))
    await chooseClient(app.user)
    await chooseService(app.user)
    return app
  }

  it('FE-ADM-11: an overridable rule names itself, needs a reason, and resends with overrides and a new key', async () => {
    server.use(
      http.post(`${API}/admin/appointments`, async ({ request }) => {
        const body = await request.json()
        if (!body.overrides) return err(422, 'INSUFFICIENT_NOTICE')
        return HttpResponse.json({ ...APPTS.ria(), id: 'appt-new', startAt: body.startAt }, { status: 201 })
      }),
    )
    const { user } = renderApp('/admin')
    await screen.findByRole('list', { name: 'The chair, in time order' })
    await user.click(screen.getByRole('button', { name: 'Book 11:15 AM' }))
    await chooseClient(user)
    await chooseService(user)
    await user.click(inSheet().getByRole('button', { name: 'Book' }))
    expect(await inSheet().findByText('This is inside the minimum notice.')).toBeVisible()
    await user.click(inSheet().getByRole('button', { name: 'Book anyway' }))
    expect(inSheet().getByText('Give a reason, up to 300 characters.')).toBeVisible()
    expect(posts()).toHaveLength(1)
    await user.type(inSheet().getByRole('textbox', { name: 'Reason' }), 'A regular, fitting her in')
    await user.click(inSheet().getByRole('button', { name: 'Book anyway' }))
    await waitFor(() => expect(posts()).toHaveLength(2))
    await waitFor(() => expect(posts()[1].body.overrides).toEqual([{ rule: 'INSUFFICIENT_NOTICE', reason: 'A regular, fitting her in' }]))
    expect(posts()[1].key).not.toBe(posts()[0].key)
    expect(await screen.findByText(/^Booked: Ria B\./)).toBeVisible()
  })

  it('FE-ADM-11b: a second rule adds to the first', async () => {
    server.use(
      http.post(`${API}/admin/appointments`, async ({ request }) => {
        const body = await request.json()
        const rules = (body.overrides ?? []).map((o) => o.rule)
        if (!rules.includes('INSUFFICIENT_NOTICE')) return err(422, 'INSUFFICIENT_NOTICE')
        if (!rules.includes('NEW_CLIENT_WINDOW_CLOSED')) return err(403, 'NEW_CLIENT_WINDOW_CLOSED')
        return HttpResponse.json({ ...APPTS.ria(), id: 'appt-new', startAt: body.startAt }, { status: 201 })
      }),
    )
    const { user } = await toCheck()
    await user.click(inSheet().getByRole('button', { name: 'Book' }))
    await user.type(await inSheet().findByRole('textbox', { name: 'Reason' }), 'Regular')
    await user.click(inSheet().getByRole('button', { name: 'Book anyway' }))
    expect(await inSheet().findByText('New-client bookings are closed right now.')).toBeVisible()
    await user.type(inSheet().getByRole('textbox', { name: 'Reason' }), 'Referred by Ria')
    await user.click(inSheet().getByRole('button', { name: 'Book anyway' }))
    await waitFor(() => expect(posts()).toHaveLength(3))
    await waitFor(() =>
      expect(posts()[2].body.overrides).toEqual([
        { rule: 'INSUFFICIENT_NOTICE', reason: 'Regular' },
        { rule: 'NEW_CLIENT_WINDOW_CLOSED', reason: 'Referred by Ria' },
      ]),
    )
    expect(new Set(posts().map((p) => p.key)).size).toBe(3)
  })

  it('FE-ADM-12: a taken time keeps client and service, refreshes the openings and offers no override', async () => {
    server.use(http.post(`${API}/admin/appointments`, () => err(409, 'SLOT_UNAVAILABLE')))
    const { user } = renderApp('/admin')
    await screen.findByRole('list', { name: 'The chair, in time order' })
    await user.click(screen.getByRole('button', { name: 'Book 11:15 AM' }))
    await chooseClient(user)
    await chooseService(user)
    const before = apiCalls.filter((c) => c.path === '/api/v1/admin/availability/next').length
    await user.click(inSheet().getByRole('button', { name: 'Book' }))
    expect(await inSheet().findByText('That time was just taken.')).toBeVisible()
    expect(inSheet().queryByRole('button', { name: 'Book anyway' })).not.toBeInTheDocument()
    expect(inSheet().getByText('Ria Baptiste')).toBeVisible()
    expect(inSheet().getByText('Hair Styling · 1 hour · TTD 250')).toBeVisible()
    expect(await inSheet().findByRole('list', { name: 'Next openings' })).toBeVisible()
    await waitFor(() => expect(apiCalls.filter((c) => c.path === '/api/v1/admin/availability/next').length).toBeGreaterThan(before))
  })

  it('FE-ADM-12: a past time is never overridable', async () => {
    server.use(http.post(`${API}/admin/appointments`, () => err(422, 'SLOT_IN_PAST')))
    const { user } = renderApp('/admin')
    await screen.findByRole('list', { name: 'The chair, in time order' })
    await user.click(screen.getByRole('button', { name: 'Book 11:15 AM' }))
    await chooseClient(user)
    await chooseService(user)
    await user.click(inSheet().getByRole('button', { name: 'Book' }))
    expect(await inSheet().findByText('That time is not available. Please pick another.')).toBeVisible()
    expect(inSheet().queryByRole('button', { name: 'Book anyway' })).not.toBeInTheDocument()
  })

  it('a client who is not approved gets its own sentence, no override', async () => {
    server.use(http.post(`${API}/admin/appointments`, () => err(403, 'CLIENT_NOT_APPROVED')))
    const { user } = await toCheck()
    await user.click(inSheet().getByRole('button', { name: 'Book' }))
    expect(await inSheet().findByText("This client isn't approved for booking yet. Approve them first.")).toBeVisible()
    expect(inSheet().queryByRole('button', { name: 'Book anyway' })).not.toBeInTheDocument()
  })
})

describe('FE-ADM-31: the draft and the key', () => {
  it('closing keeps the draft; Clear empties it', async () => {
    const { user } = await openToday()
    await openSheet(user)
    await chooseClient(user)
    await chooseService(user)
    await user.click(inSheet().getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Book an appointment' })).not.toBeInTheDocument())
    await openSheet(user)
    expect(inSheet().getByText('Ria Baptiste')).toBeVisible()
    expect(inSheet().getByText('Hair Styling · 1 hour · TTD 250')).toBeVisible()
    await user.click(inSheet().getByRole('button', { name: 'Clear' }))
    expect(search()).toHaveValue('')
    expect(inSheet().queryByText('Ria Baptiste')).not.toBeInTheDocument()
  })

  it('a dropped connection retries once, and Book again reuses the key; a changed body gets a new one', { timeout: 20_000 }, async () => {
    server.use(http.post(`${API}/admin/appointments`, () => HttpResponse.error()))
    const { user } = await openToday()
    await openSheet(user)
    await chooseClient(user)
    await chooseService(user)
    await chooseOpening(user)
    await user.click(inSheet().getByRole('button', { name: 'Book' }))
    expect(await inSheet().findByText(/Can't reach the booking system/, {}, { timeout: 6000 })).toBeVisible()
    expect(posts()).toHaveLength(2)
    await user.click(inSheet().getByRole('button', { name: 'Book' }))
    await waitFor(() => expect(posts()).toHaveLength(4), { timeout: 6000 })
    expect(new Set(posts().map((p) => p.key)).size).toBe(1)
    await user.type(inSheet().getByRole('textbox', { name: 'Notes (only you see them)' }), 'x')
    await user.click(inSheet().getByRole('button', { name: 'Book' }))
    await waitFor(() => expect(posts().length).toBeGreaterThanOrEqual(5), { timeout: 6000 })
    expect(posts()[4].key).not.toBe(posts()[0].key)
  })
})
