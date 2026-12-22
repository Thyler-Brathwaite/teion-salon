// Busy, then done (owner's pick R, 2026-12-08): an admin button that sends shows it is busy (aria-busy, which
// draws the spinner over its words) and can't be pressed twice; one that stays on screen then shows a ✓
// (data-done) for 1.2 s; a failure shows no ✓. The profile's Save changes reads "Saved ✓".
// FE-BUSY-02..05; the spinner and ✓ as drawn are checked in the browser (FE-BUSY-06, e2e/press.spec.js).
import { screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_NOW } from '../support/fixtures/admin.js'
import { meAs, meFixture } from '../support/fixtures/me.js'
import { pinDate } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { renderApp } from '../support/renderApp.jsx'
import { API, apiCalls, server } from '../support/server.js'
import { setWide } from '../support/viewport.js'

const asOwner = () => {
  setTestSession({ user: { id: 'user_owner' } })
  server.use(http.get(`${API}/me`, () => HttpResponse.json(meFixture({ isOwner: true }))))
}

// A request held open until the test lets it go
function held() {
  let release
  const gate = new Promise((ok) => { release = ok })
  return { gate, release: () => release() }
}

beforeEach(() => {
  setWide()
  pinDate(ADMIN_NOW)
})
afterEach(() => vi.useRealTimers())

describe('FE-BUSY-02/03: Save notes on an appointment', () => {
  beforeEach(asOwner)

  it('02: busy while sending, one request for two presses, then a ✓ that goes after 1.2 s', async () => {
    const hold = held()
    server.use(
      http.patch(`${API}/admin/appointments/:id`, async ({ request }) => {
        const body = await request.json()
        await hold.gate
        return HttpResponse.json({ id: 'appt-ria', ownerNotes: body.ownerNotes, version: body.version + 1 })
      }),
    )
    const { user } = renderApp('/admin/appointments/appt-ria')
    await screen.findByRole('heading', { level: 1 })
    await user.type(screen.getByRole('textbox', { name: 'Your notes' }), 'Tea')
    const save = screen.getByRole('button', { name: 'Save notes' })
    await user.click(save)
    await waitFor(() => expect(save).toHaveAttribute('aria-busy', 'true'))
    expect(save).toHaveAccessibleName('Save notes')
    await user.click(save)
    hold.release()
    await waitFor(() => expect(save).toHaveAttribute('data-done'))
    expect(save).not.toHaveAttribute('aria-busy')
    expect(apiCalls.filter((c) => c.method === 'PATCH')).toHaveLength(1)
    await waitFor(() => expect(save).not.toHaveAttribute('data-done'), { timeout: 2500 })
  })

  it('03: a refused save shows no ✓, says why, and the button works again', async () => {
    server.use(http.patch(`${API}/admin/appointments/:id`, () => HttpResponse.json({ error: { code: 'VERSION_CONFLICT' } }, { status: 409 })))
    const { user } = renderApp('/admin/appointments/appt-ria')
    await screen.findByRole('heading', { level: 1 })
    const save = screen.getByRole('button', { name: 'Save notes' })
    await user.click(save)
    expect(await screen.findByText('Changed elsewhere. Reload to see the latest.')).toBeVisible()
    expect(save).not.toHaveAttribute('data-done')
    expect(save).not.toHaveAttribute('aria-busy')
    expect(save).toBeEnabled()
  })

  it('02: Completed is busy on its own button only (the visit then leaves the screen, so no ✓)', async () => {
    const hold = held()
    server.use(
      http.post(`${API}/admin/appointments/:id/complete`, async () => {
        await hold.gate
        return HttpResponse.json({ id: 'appt-shani', status: 'completed' })
      }),
    )
    const { user } = renderApp('/admin/appointments/appt-shani')
    await screen.findByRole('heading', { level: 1 })
    const completed = screen.getByRole('button', { name: 'Completed' })
    await user.click(completed)
    await waitFor(() => expect(completed).toHaveAttribute('aria-busy', 'true'))
    expect(screen.getByRole('button', { name: 'No-show' })).not.toHaveAttribute('aria-busy')
    hold.release()
  })
})

describe('FE-BUSY-04: the pinned Save on Booking settings', () => {
  beforeEach(asOwner)

  it('busy while sending, then a ✓ on Save where it stays in the page', async () => {
    const hold = held()
    server.use(
      http.put(`${API}/admin/settings/booking`, async ({ request }) => {
        const body = await request.json()
        await hold.gate
        return HttpResponse.json({ ...body, version: 2, timezone: 'America/Port_of_Spain' })
      }),
    )
    const { user } = renderApp('/admin/schedule?tab=settings')
    await screen.findByRole('combobox', { name: 'Minimum notice' })
    await user.selectOptions(screen.getByRole('combobox', { name: 'Minimum notice' }), '24 hours')
    const save = screen.getByRole('button', { name: 'Save settings' })
    await user.click(save)
    await waitFor(() => expect(save).toHaveAttribute('aria-busy', 'true'))
    hold.release()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save settings' })).toHaveAttribute('data-done'))
  })
})

describe('FE-BUSY-05: the profile says Saved ✓', () => {
  it('reads "Saved ✓" after a save, then "Save changes" again after 1.2 s', async () => {
    setTestSession({ user: { id: 'user_new' } })
    const me = meAs('returning')
    server.use(
      http.get(`${API}/me`, () => HttpResponse.json(me)),
      http.patch(`${API}/me/profile`, async ({ request }) => HttpResponse.json({ ...me.client, ...(await request.json()) })),
    )
    const { user } = renderApp('/account/profile')
    await screen.findByLabelText('First name')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByRole('button', { name: 'Saved ✓' })).toBeVisible()
    expect(await screen.findByRole('button', { name: 'Save changes' }, { timeout: 2500 })).toBeVisible()
  })
})
