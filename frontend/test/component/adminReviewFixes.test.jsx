// F7a final review, Important 1–5: each reproduced before its fix.
import { screen, waitFor, within } from '@testing-library/react'
import { delay, http, HttpResponse } from 'msw'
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
const sheet = () => screen.getByRole('dialog', { name: 'Book an appointment' })
const inSheet = () => within(sheet())
const posts = () => apiCalls.filter((c) => c.method === 'POST' && c.path === '/api/v1/admin/appointments')
const err = (status, code) => HttpResponse.json({ error: { code } }, { status })

beforeEach(() => {
  asOwner()
  setWide()
  pinDate(ADMIN_NOW)
})
afterEach(() => vi.useRealTimers())

async function toCheckFromGap(user) {
  await screen.findByRole('list', { name: 'The chair, in time order' })
  await user.click(screen.getByRole('button', { name: 'Book 11:15 AM' }))
  await user.type(inSheet().getByRole('combobox', { name: "Who's calling?" }), 'Ria')
  await user.click(await inSheet().findByRole('option', { name: /^Ria Baptiste/ }))
  await user.click(await inSheet().findByRole('checkbox', { name: /^Hair Styling/ }))
  await user.click(inSheet().getByRole('button', { name: 'Continue' }))
}

describe('Important 1: the cancel dialog inside the laptop panel', () => {
  it('Keep closes only the cancel dialog; the panel stays', async () => {
    const { router, user } = renderApp('/admin')
    await screen.findByRole('list', { name: 'The chair, in time order' })
    await user.click(screen.getByRole('link', { name: /Ria B\./ }))
    const panel = await screen.findByRole('dialog', { name: 'Ria Baptiste · Hair Color' })
    await user.click(within(panel).getByRole('button', { name: 'Cancel appointment' }))
    const confirm = screen.getByRole('dialog', { name: 'Cancel this appointment?' })
    await user.click(within(confirm).getByRole('button', { name: 'Keep it' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Cancel this appointment?' })).not.toBeInTheDocument())
    expect(router.state.location.pathname).toBe('/admin/appointments/appt-ria')
    expect(screen.getByRole('dialog', { name: 'Ria Baptiste · Hair Color' })).toBeInTheDocument()
  })
})

describe('Important 2: an override booking after a dropped connection', () => {
  it('Book again resends the same body with its overrides and the same key', { timeout: 20_000 }, async () => {
    let drop = false
    server.use(
      http.post(`${API}/admin/appointments`, async ({ request }) => {
        const body = await request.json()
        if (!body.overrides) return err(422, 'INSUFFICIENT_NOTICE')
        if (drop) return HttpResponse.error()
        return HttpResponse.json({ ...APPTS.ria(), id: 'appt-new', startAt: body.startAt }, { status: 201 })
      }),
    )
    const { user } = renderApp('/admin')
    await toCheckFromGap(user)
    await user.click(inSheet().getByRole('button', { name: 'Book' }))
    await user.type(await inSheet().findByRole('textbox', { name: 'Reason' }), 'Regular')
    drop = true
    await user.click(inSheet().getByRole('button', { name: 'Book anyway' }))
    expect(await inSheet().findByText(/Can't reach the booking system/, {}, { timeout: 6000 })).toBeVisible()
    const anyway = posts().at(-1)
    drop = false
    await user.click(inSheet().getByRole('button', { name: /^Book/ }))
    await waitFor(() => expect(posts().length).toBeGreaterThan(3))
    const resend = posts().at(-1)
    await waitFor(() => expect(resend.body?.overrides).toEqual([{ rule: 'INSUFFICIENT_NOTICE', reason: 'Regular' }]))
    expect(resend.key).toBe(anyway.key)
    expect(await screen.findByText(/^Booked: Ria B\./)).toBeVisible()
  })
})

describe('Important 3: notes after the appointment changed elsewhere in this session', () => {
  it('save sends the latest version, and Reload keeps the typing', async () => {
    let version = 1
    server.use(http.get(`${API}/admin/appointments/appt-ria`, () => HttpResponse.json({ ...APPTS.ria(), version })))
    const { queryClient, user } = renderApp('/admin/appointments/appt-ria')
    await screen.findByRole('heading', { level: 1, name: 'Ria Baptiste · Hair Color' })
    version = 3
    await queryClient.invalidateQueries({ queryKey: ['admin'] })
    await waitFor(() => expect(apiCalls.filter((c) => c.path === '/api/v1/admin/appointments/appt-ria').length).toBeGreaterThan(1))
    const notes = screen.getByRole('textbox', { name: 'Your notes' })
    await user.type(notes, 'Bring photos')
    await user.click(screen.getByRole('button', { name: 'Save notes' }))
    await waitFor(() => expect(apiCalls.find((c) => c.method === 'PATCH')?.body).toEqual({ ownerNotes: 'Bring photos', version: 3 }))

    server.use(http.patch(`${API}/admin/appointments/:id`, () => err(409, 'VERSION_CONFLICT')))
    await user.type(notes, ', and the swatch')
    await user.click(screen.getByRole('button', { name: 'Save notes' }))
    await user.click(await screen.findByRole('button', { name: 'Reload' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Reload' })).not.toBeInTheDocument())
    expect(notes).toHaveValue('Bring photos, and the swatch')
  })
})

describe('Important 4: an answer that arrives after the sheet was closed', () => {
  it('a late refusal is said in a toast', async () => {
    server.use(
      http.post(`${API}/admin/appointments`, async () => {
        await delay(300)
        return err(409, 'SLOT_UNAVAILABLE')
      }),
    )
    const { user } = renderApp('/admin')
    await toCheckFromGap(user)
    await user.click(inSheet().getByRole('button', { name: 'Book' }))
    await user.click(inSheet().getByRole('button', { name: 'Close' }))
    expect(await screen.findByText('Not booked: That time was just taken.')).toBeVisible()
  })

  it('a late success never closes or empties a sheet opened again since', async () => {
    server.use(
      http.post(`${API}/admin/appointments`, async ({ request }) => {
        const body = await request.json()
        await delay(400)
        return HttpResponse.json({ ...APPTS.ria(), id: 'appt-new', startAt: body.startAt }, { status: 201 })
      }),
    )
    const { user } = renderApp('/admin')
    await toCheckFromGap(user)
    await user.click(inSheet().getByRole('button', { name: 'Book' }))
    await user.click(inSheet().getByRole('button', { name: 'Close' }))
    await user.click(screen.getByRole('button', { name: 'Book 3:45 PM' }))
    expect(await screen.findByText(/^Booked: Ria B\./)).toBeVisible()
    expect(sheet()).toBeVisible()
    expect(inSheet().getByText('Wed 4 Nov, 3:45 PM')).toBeVisible()
  })
})

describe('Important 5: two rows answered out of order', () => {
  it("a slow refusal on the first row still shows after the second row's click", async () => {
    server.use(
      http.post(`${API}/admin/appointments/appt-keisha-mon/complete`, async () => {
        await delay(300)
        return err(409, 'INVALID_STATE_TRANSITION')
      }),
    )
    const { user } = renderApp('/admin')
    await screen.findByRole('list', { name: 'The chair, in time order' })
    const group = () => screen.getByRole('region', { name: /^Needs an outcome/ })
    const [first, second] = within(group()).getAllByRole('listitem')
    await user.click(within(first).getByRole('button', { name: 'Completed' }))
    await user.click(within(second).getByRole('button', { name: 'Completed' }))
    expect(await within(first).findByRole('alert')).toHaveTextContent('This item has already changed.')
  })
})
