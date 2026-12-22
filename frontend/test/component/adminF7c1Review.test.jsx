// F7c part 1, final review fixes (plan 2026-11-11, "After execution"): each test failed before its fix.
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_NOW, TOMORROW, WINDOWS, at, bookingSettingsFixture, openingHoursFixture } from '../support/fixtures/admin.js'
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

const calls = (method, path) => apiCalls.filter((c) => c.method === method && c.path === `/api/v1${path}`)
const dialog = () => within(screen.getByRole('dialog'))
async function open(path, ready) {
  pinDate(ADMIN_NOW)
  const app = renderApp(path)
  await screen.findByRole('heading', { level: 1 })
  await ready()
  return app
}

describe('final review, Important 1: a draft keeps the version it was edited from', () => {
  it('hours: a refetch while editing does not move the version Save sends', async () => {
    const { user, queryClient } = await open('/admin/schedule', () => screen.findByRole('group', { name: 'Monday' }))
    await user.click(within(screen.getByRole('group', { name: 'Tuesday' })).getByRole('switch', { name: 'Open on Tuesday' }))
    server.use(http.get(`${API}/admin/opening-hours`, () => HttpResponse.json({ ...openingHoursFixture(), version: 5 })))
    await queryClient.invalidateQueries({ queryKey: ['admin'] })
    await waitFor(() => expect(calls('GET', '/admin/opening-hours').length).toBeGreaterThan(1))
    await user.click(screen.getByRole('button', { name: 'Save hours' }))
    await waitFor(() => expect(calls('PUT', '/admin/opening-hours')).toHaveLength(1))
    expect(calls('PUT', '/admin/opening-hours')[0].body.version).toBe(3)
  })

  it('settings: a refetch while editing does not move the version Save sends', async () => {
    const { user, queryClient } = await open('/admin/schedule?tab=settings', () => screen.findByRole('combobox', { name: 'Minimum notice' }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Minimum notice' }), '24 hours')
    server.use(http.get(`${API}/admin/settings/booking`, () => HttpResponse.json(bookingSettingsFixture({ ownerHoldMinutes: 30, version: 7 }))))
    await queryClient.invalidateQueries({ queryKey: ['admin'] })
    await waitFor(() => expect(calls('GET', '/admin/settings/booking').length).toBeGreaterThan(1))
    await user.click(screen.getByRole('button', { name: 'Save settings' }))
    await waitFor(() => expect(calls('PUT', '/admin/settings/booking')).toHaveLength(1))
    expect(calls('PUT', '/admin/settings/booking')[0].body.version).toBe(2)
  })
})

describe('final review, Important 2: a closure over a closed or just-booked time', () => {
  it('SLOT_UNAVAILABLE without hold ids does not talk about holds', async () => {
    server.use(http.post(`${API}/admin/closures`, () => HttpResponse.json({ error: { code: 'SLOT_UNAVAILABLE', message: 'x' } }, { status: 409 })))
    const { user } = await open('/admin/schedule?tab=closures', () => screen.findByRole('button', { name: 'Add closure' }))
    await user.click(screen.getByRole('button', { name: 'Add closure' }))
    await user.click(dialog().getByRole('radio', { name: 'Part of a day' }))
    fireEvent.change(dialog().getByLabelText('Day'), { target: { value: TOMORROW } })
    await user.click(dialog().getByRole('button', { name: 'Add closure' }))
    expect(await dialog().findByText('Part of that time is already closed or was just booked. Check Closures and try again.')).toBeVisible()
    expect(dialog().queryByText(/holds/)).toBeNull()
  })
})

describe('final review, Important 3: a day with more than two periods', () => {
  it('shows every period and can join them back into one', async () => {
    const three = openingHoursFixture()
    three.days[1] = {
      weekday: 1,
      intervals: [
        { start: '08:00', end: '10:00' },
        { start: '11:00', end: '13:00' },
        { start: '14:00', end: '18:00' },
      ],
    }
    server.use(http.get(`${API}/admin/opening-hours`, () => HttpResponse.json(three)))
    const { user } = await open('/admin/schedule', () => screen.findByRole('group', { name: 'Monday' }))
    const monday = within(screen.getByRole('group', { name: 'Monday' }))
    expect(monday.getAllByRole('combobox').map((s) => s.value)).toEqual(['08:00', '10:00', '11:00', '13:00', '14:00', '18:00'])
    expect(monday.getByRole('combobox', { name: 'Opens' })).toHaveValue('08:00')
    expect(monday.getByRole('combobox', { name: 'Closes' })).toHaveValue('18:00')
    await user.click(monday.getByRole('button', { name: 'Remove break' }))
    expect(monday.getAllByRole('combobox').map((s) => s.value)).toEqual(['08:00', '18:00'])
  })
})

describe('final review, Important 4: the standby rule the website repeats', () => {
  it('Booking settings names it under Standby entries leave', async () => {
    await open('/admin/schedule?tab=settings', () => screen.findByRole('combobox', { name: 'Minimum notice' }))
    expect(screen.getByText('The website says “You leave the list automatically 2 days before the day”. If you change this, ask for that wording to be updated too.')).toBeVisible()
  })
})

describe('final review, Important 5: a one-day window with times shows its times', () => {
  it('a window made in Postman for 9:00 AM to 5:00 PM on one day reads its hours', async () => {
    const oneDay = { ...WINDOWS.now(), opensAt: at('2026-11-10', '09:00'), closesAt: at('2026-11-10', '17:00') }
    server.use(http.get(`${API}/admin/new-client-windows`, () => HttpResponse.json({ data: [oneDay] })))
    await open('/admin/schedule?tab=windows', () => screen.findByRole('list', { name: 'New-client windows' }))
    expect(screen.getByRole('listitem')).toHaveTextContent('Tue 10 Nov · 9:00 AM – 5:00 PM')
  })
})
