// F7c part 1, Task 6: the New-client windows tab (FE-ADM-22; plan 2026-11-11, F7C1-I).
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_NOW, WINDOWS, at } from '../support/fixtures/admin.js'
import { meFixture } from '../support/fixtures/me.js'
import { pinDate } from '../support/clock.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { renderApp } from '../support/renderApp.jsx'
import { API, apiCalls, server } from '../support/server.js'
import { setWide } from '../support/viewport.js'

beforeEach(() => {
  setTestSession({ user: { id: 'user_owner' } })
  server.use(http.get(`${API}/me`, () => HttpResponse.json(meFixture({ isOwner: true }))))
  setWide()
})
afterEach(() => vi.useRealTimers())

const calls = (method) => apiCalls.filter((c) => c.method === method && c.path.startsWith('/api/v1/admin/new-client-windows'))
const dialog = () => within(screen.getByRole('dialog'))
const setDate = (input, value) => fireEvent.change(input, { target: { value } })
const rows = () => within(screen.getByRole('list', { name: 'New-client windows' })).getAllByRole('listitem')
const TAKEN = "Places are taken, so it can't be deleted. Turn it off instead."

async function openWindows() {
  pinDate(ADMIN_NOW)
  const app = renderApp('/admin/schedule?tab=windows')
  await screen.findByRole('heading', { level: 1, name: 'Schedule' })
  await screen.findByRole('list', { name: 'New-client windows' })
  return app
}

describe('FE-ADM-22: new-client windows', () => {
  it('22a: newest first; days, "12 of 20 places", On or Off, the note; the fill bar is hidden from screen readers', async () => {
    await openWindows()
    const [dec, nov] = rows()
    expect(dec).toHaveTextContent('Tue 1 Dec – Mon 14 Dec')
    expect(dec).toHaveTextContent('0 of 20 places')
    expect(dec).toHaveTextContent('Off')
    expect(nov).toHaveTextContent('Mon 2 Nov – Sun 15 Nov')
    expect(nov).toHaveTextContent('12 of 20 places')
    expect(nov).toHaveTextContent('On')
    expect(nov).toHaveTextContent('November intake')
    const bar = nov.querySelector('.window-fill')
    expect(bar).toHaveAttribute('aria-hidden', 'true')
  })

  it('22a: a window made in Postman with other times shows its times', async () => {
    const odd = { ...WINDOWS.now(), opensAt: at('2026-11-02', '09:00'), closesAt: at('2026-11-15', '17:00') }
    server.use(http.get(`${API}/admin/new-client-windows`, () => HttpResponse.json({ data: [odd] })))
    await openWindows()
    expect(rows()[0]).toHaveTextContent('Mon 2 Nov, 9:00 AM – Sun 15 Nov, 5:00 PM')
  })

  it('22b: Add window sends salon days as instants, the places and On; an overlap is said in the dialog', async () => {
    const { user } = await openWindows()
    await user.click(screen.getByRole('button', { name: 'Add window' }))
    setDate(dialog().getByLabelText('Opens on'), '2026-11-16')
    setDate(dialog().getByLabelText('Closes after'), '2026-11-29')
    expect(dialog().getByRole('spinbutton', { name: 'Places' })).toHaveValue(20)
    expect(dialog().getByRole('switch', { name: 'On' })).toBeChecked()
    await user.click(dialog().getByRole('button', { name: 'Add window' }))
    await waitFor(() => expect(calls('POST')).toHaveLength(1))
    expect(calls('POST')[0].body).toEqual({ opensAt: '2026-11-16T04:00:00.000Z', closesAt: '2026-11-30T04:00:00.000Z', maxClients: 20, active: true })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    server.use(
      http.post(`${API}/admin/new-client-windows`, () =>
        HttpResponse.json(
          { error: { code: 'VALIDATION_FAILED', message: 'x', details: { fields: [{ location: 'body', path: 'opensAt', message: 'overlaps another new-client window' }] } } },
          { status: 400 },
        ),
      ),
    )
    await user.click(screen.getByRole('button', { name: 'Add window' }))
    setDate(dialog().getByLabelText('Opens on'), '2026-11-10')
    setDate(dialog().getByLabelText('Closes after'), '2026-11-20')
    await user.click(dialog().getByRole('button', { name: 'Add window' }))
    expect(await dialog().findByText('This overlaps another window.')).toBeVisible()
  })

  it('22b: closing before opening is explained and not sent', async () => {
    const { user } = await openWindows()
    await user.click(screen.getByRole('button', { name: 'Add window' }))
    setDate(dialog().getByLabelText('Opens on'), '2026-11-20')
    setDate(dialog().getByLabelText('Closes after'), '2026-11-19')
    await user.click(dialog().getByRole('button', { name: 'Add window' }))
    expect(dialog().getByText("The last day can't be before the first.")).toBeVisible()
    expect(calls('POST')).toEqual([])
  })

  it('22c: Edit sends only what changed with the version; changed elsewhere offers Reload', async () => {
    const { user } = await openWindows()
    await user.click(within(rows()[1]).getByRole('button', { name: 'Edit' }))
    expect(dialog().getByLabelText('Opens on')).toHaveValue('2026-11-02')
    expect(dialog().getByLabelText('Closes after')).toHaveValue('2026-11-15')
    const places = dialog().getByRole('spinbutton', { name: 'Places' })
    await user.clear(places)
    await user.type(places, '25')
    await user.click(dialog().getByRole('button', { name: 'Save window' }))
    await waitFor(() => expect(calls('PATCH')).toHaveLength(1))
    expect(calls('PATCH')[0]).toMatchObject({ path: '/api/v1/admin/new-client-windows/win-nov', body: { maxClients: 25, version: 3 } })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    server.use(http.patch(`${API}/admin/new-client-windows/:id`, () => HttpResponse.json({ error: { code: 'VERSION_CONFLICT', message: 'x' } }, { status: 409 })))
    await user.click(within(rows()[1]).getByRole('button', { name: 'Edit' }))
    await user.type(dialog().getByLabelText('Note'), '!')
    await user.click(dialog().getByRole('button', { name: 'Save window' }))
    expect(await dialog().findByText('Changed elsewhere. Reload to see the latest, then make your change again.')).toBeVisible()
    await user.click(dialog().getByRole('button', { name: 'Reload' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('22d: with places taken, Delete is disabled and Turn off sends active false with the version', async () => {
    const { user } = await openWindows()
    const nov = rows()[1]
    expect(within(nov).getByRole('button', { name: 'Delete' })).toBeDisabled()
    expect(within(nov).getByText(TAKEN)).toBeVisible()
    await user.click(within(nov).getByRole('button', { name: 'Turn off' }))
    await waitFor(() => expect(calls('PATCH')).toHaveLength(1))
    expect(calls('PATCH')[0]).toMatchObject({ path: '/api/v1/admin/new-client-windows/win-nov', body: { active: false, version: 3 } })
  })

  it('22d: places taken meanwhile is said on the row; an empty window deletes after a confirm', async () => {
    let refuse = true
    server.use(
      http.delete(`${API}/admin/new-client-windows/:id`, () =>
        refuse
          ? HttpResponse.json({ error: { code: 'INVALID_STATE_TRANSITION', message: 'x', details: { reason: 'window_has_clients', clientCount: 1 } } }, { status: 409 })
          : HttpResponse.json(WINDOWS.later()),
      ),
    )
    const { user } = await openWindows()
    await user.click(within(rows()[0]).getByRole('button', { name: 'Delete' }))
    expect(dialog().getByText('Delete the window Tue 1 Dec – Mon 14 Dec?')).toBeVisible()
    await user.click(dialog().getByRole('button', { name: 'Keep' }))
    expect(calls('DELETE')).toEqual([])
    await user.click(within(rows()[0]).getByRole('button', { name: 'Delete' }))
    await user.click(dialog().getByRole('button', { name: 'Delete' }))
    expect(await dialog().findByText(TAKEN)).toBeVisible()
    refuse = false
    await user.click(dialog().getByRole('button', { name: 'Keep' }))
    await user.click(within(rows()[0]).getByRole('button', { name: 'Delete' }))
    await user.click(dialog().getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(calls('DELETE')).toHaveLength(2))
    expect(calls('DELETE')[1].path).toBe('/api/v1/admin/new-client-windows/win-dec')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})
