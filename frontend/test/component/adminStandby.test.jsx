// F7b Task 8: Standby, holds and filling a freed slot (FE-ADM-14 standby part, 17, 18, 19, 26 Hold half, 38;
// F7B-K, F7B-L, F7B-O).
import { act, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_NOW, SAT, STANDBY, at } from '../support/fixtures/admin.js'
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
const posted = (path) => apiCalls.filter((c) => c.method !== 'GET' && c.path === `/api/v1${path}`)
const lastPosted = (path) => posted(path).at(-1)

beforeEach(() => {
  asOwner()
  setWide()
})
afterEach(() => vi.useRealTimers())

async function open(path, ready) {
  pinDate(ADMIN_NOW)
  const app = renderApp(path)
  await ready()
  return app
}

describe('FE-ADM-19: the Standby page (F7B-O)', () => {
  const openStandby = (path = '/admin/standby') => open(path, () => screen.findByRole('heading', { level: 1, name: 'Standby' }))
  const day = (name) => screen.getByRole('region', { name })

  it('groups waiting entries by preferred day, oldest first, with a call link, part of the day and the note', async () => {
    await openStandby()
    await screen.findByRole('region', { name: 'Fri 6 Nov' })
    const days = [...document.querySelectorAll('[data-day]')].map((r) => r.querySelector('h2').textContent)
    expect(days).toEqual(['Fri 6 Nov', 'Sat 7 Nov'])
    const sat = within(day('Sat 7 Nov')).getAllByRole('listitem')
    expect(sat.map((li) => li.querySelector('.adm-row-name').textContent)).toEqual(['Ria Baptiste · Hair Styling', 'Keisha Mohammed · Hair Styling'])
    expect(sat[0]).toHaveTextContent('Morning · Any time before noon · Added Thu 29 Oct')
    expect(within(sat[0]).getByRole('link', { name: /Call 868-555-0123/ })).toHaveAttribute('href', 'tel:+18685550123')
    expect(apiCalls.find((c) => c.path === '/api/v1/admin/standby').query).toEqual({ status: 'waiting', limit: '100' })
  })

  it('filters by service and dates in the URL', async () => {
    const { router, user } = await openStandby()
    await screen.findByRole('region', { name: 'Fri 6 Nov' })
    await user.selectOptions(screen.getByLabelText('Service'), 'svc-makeup')
    await waitFor(() => expect(router.state.location.search).toContain('serviceId=svc-makeup'))
    await user.type(screen.getByLabelText('From'), '2026-11-06')
    await waitFor(() => expect(apiCalls.filter((c) => c.path === '/api/v1/admin/standby').at(-1).query).toEqual({ status: 'waiting', limit: '100', serviceId: 'svc-makeup', dateFrom: '2026-11-06' }))
  })

  it('Remove takes the entry off at once and says so', async () => {
    const { user } = await openStandby()
    const ria = within(await screen.findByRole('region', { name: 'Sat 7 Nov' })).getAllByRole('listitem')[0]
    await user.click(within(ria).getByRole('button', { name: 'Remove Ria Baptiste' }))
    await waitFor(() => expect(lastPosted('/admin/standby/sb-ria-sat')?.method).toBe('DELETE'))
    expect((await screen.findAllByText('Removed Ria B. from the list')).length).toBeGreaterThan(0)
  })

  it('Book opens the sheet with the client, the service, the day and the entry', async () => {
    const { user } = await openStandby()
    const ria = within(await screen.findByRole('region', { name: 'Sat 7 Nov' })).getAllByRole('listitem')[0]
    await user.click(within(ria).getByRole('button', { name: 'Book Ria Baptiste' }))
    const sheet = await screen.findByRole('dialog', { name: 'Book an appointment' })
    expect(within(sheet).getByText('Ria Baptiste')).toBeInTheDocument()
    expect(within(sheet).getByText(/Hair Styling/)).toBeInTheDocument()
    expect(within(sheet).getByRole('heading', { name: 'When?' })).toBeInTheDocument()
    expect(within(sheet).getByText('From the standby list')).toBeInTheDocument()
  })
})

describe('FE-ADM-38: adding someone to the standby list', () => {
  async function fill(user, dialog) {
    await user.selectOptions(within(dialog).getByLabelText('Service'), 'svc-makeup')
    await user.type(within(dialog).getByLabelText('Day they want'), '2026-11-07')
    await user.click(within(dialog).getByRole('radio', { name: 'Afternoon' }))
    await user.type(within(dialog).getByLabelText('Note (optional)'), 'After 2')
  }

  it('from the client page: the client is fixed; the add is keyed', async () => {
    const { user } = await open('/admin/clients/client-ria', () => screen.findByRole('heading', { level: 1, name: 'Ria Baptiste' }))
    await user.click(screen.getByRole('button', { name: 'Add to standby' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add Ria Baptiste to the standby list' })
    await fill(user, dialog)
    await user.click(within(dialog).getByRole('button', { name: 'Add to the list' }))
    await waitFor(() => expect(lastPosted('/admin/standby')?.body).toEqual({ clientId: 'client-ria', serviceId: 'svc-makeup', preferredDate: '2026-11-07', partOfDay: 'afternoon', note: 'After 2' }))
    expect(lastPosted('/admin/standby').key).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('from the Standby page: search for the client first', async () => {
    const { user } = await open('/admin/standby', () => screen.findByRole('heading', { level: 1, name: 'Standby' }))
    await user.click(screen.getByRole('button', { name: 'Add for a client' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add to the standby list' })
    await user.type(within(dialog).getByRole('combobox', { name: "Who's calling?" }), 'Kei')
    await user.click(await within(dialog).findByRole('option', { name: /Keisha Mohammed/ }))
    await fill(user, dialog)
    await user.click(within(dialog).getByRole('button', { name: 'Add to the list' }))
    await waitFor(() => expect(lastPosted('/admin/standby')?.body?.clientId).toBe('client-keisha'))
  })

  it('already on the list, and the three-entry cap, are said in words', async () => {
    server.use(http.post(`${API}/admin/standby`, () => HttpResponse.json({ error: { code: 'STANDBY_EXISTS' } }, { status: 409 })))
    const { user } = await open('/admin/clients/client-ria', () => screen.findByRole('heading', { level: 1, name: 'Ria Baptiste' }))
    await user.click(screen.getByRole('button', { name: 'Add to standby' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add Ria Baptiste to the standby list' })
    await fill(user, dialog)
    await user.click(within(dialog).getByRole('button', { name: 'Add to the list' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Ria Baptiste is already on the list for that day and service.')
    server.use(http.post(`${API}/admin/standby`, () => HttpResponse.json({ error: { code: 'LIMIT_REACHED', details: { limit: 'max_standby' } } }, { status: 409 })))
    await user.click(within(dialog).getByRole('button', { name: 'Add to the list' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Ria Baptiste already has 3 days on the list.')
  })
})

describe('FE-ADM-14 / 17 / 18: filling a freed slot from the cancelled appointment (F7B-L)', () => {
  // ready once the freed answer is in (it says whether the time is still free) and the call list has loaded
  const openFreed = () =>
    open('/admin/appointments/appt-dana-sat', async () => {
      const region = await screen.findByRole('region', { name: 'Freed: Sat 7 Nov, 11:00 AM' })
      await within(region).findByText(/Still free|Booked again/)
      await within(region).findAllByRole('listitem')
    })
  const freed = () => screen.getByRole('region', { name: 'Freed: Sat 7 Nov, 11:00 AM' })

  it('names the freed time, says it is still free, and lists the standby clients oldest first with call links', async () => {
    await openFreed()
    expect(freed()).toHaveTextContent('Still free')
    const people = within(freed()).getAllByRole('listitem')
    expect(people.map((li) => li.querySelector('.adm-row-name').textContent)).toEqual(['Ria Baptiste', 'Keisha Mohammed'])
    expect(within(people[0]).getByRole('link', { name: /Call 868-555-0123/ })).toHaveAttribute('href', 'tel:+18685550123')
    expect(people[0]).toHaveTextContent('Morning · Any time before noon')
  })

  it('FE-ADM-17: Hold while I call is keyed, shows its end time; Extend works once; Release ends it', async () => {
    const { user } = await openFreed()
    await user.click(within(freed()).getByRole('button', { name: 'Hold while I call' }))
    await waitFor(() => expect(lastPosted('/admin/holds')?.body).toEqual({ serviceId: 'svc-hair-styling', startAt: at(SAT, '11:00') }))
    expect(lastPosted('/admin/holds').key).toMatch(/^[0-9a-f-]{36}$/)
    expect(await within(freed()).findByText('Held until 10:50 AM')).toBeInTheDocument()
    await user.click(within(freed()).getByRole('button', { name: 'Extend' }))
    expect(await within(freed()).findByText('Held until 11:10 AM')).toBeInTheDocument()
    expect(within(freed()).getByText('Extended once')).toBeInTheDocument()
    expect(within(freed()).queryByRole('button', { name: 'Extend' })).toBeNull()
    await user.click(within(freed()).getByRole('button', { name: 'Release' }))
    await waitFor(() => expect(lastPosted('/admin/holds/hold-new/release')).toBeTruthy())
  })

  it('FE-ADM-18: Book on a candidate after a hold sends standbyEntryId and holdId', async () => {
    const { user } = await openFreed()
    await user.click(within(freed()).getByRole('button', { name: 'Hold while I call' }))
    await within(freed()).findByText('Held until 10:50 AM')
    const ria = within(freed()).getAllByRole('listitem')[0]
    await user.click(within(ria).getByRole('button', { name: 'Book Ria Baptiste' }))
    const sheet = await screen.findByRole('dialog', { name: 'Book an appointment' })
    expect(within(sheet).getByText('Uses your hold')).toBeInTheDocument()
    await user.click(within(sheet).getByRole('button', { name: 'Book' }))
    await waitFor(() =>
      expect(lastPosted('/admin/appointments')?.body).toMatchObject({ clientId: 'client-ria', serviceId: 'svc-hair-styling', startAt: at(SAT, '11:00'), standbyEntryId: 'sb-ria-sat', holdId: 'hold-new', notifyClient: true }),
    )
  })

  it('FE-ADM-18: a hold that ran out says so, refreshes the times and keeps the client and service', async () => {
    server.use(http.post(`${API}/admin/appointments`, () => HttpResponse.json({ error: { code: 'HOLD_NOT_ACTIVE' } }, { status: 409 })))
    const { user } = await openFreed()
    await user.click(within(freed()).getByRole('button', { name: 'Hold while I call' }))
    await within(freed()).findByText('Held until 10:50 AM')
    await user.click(within(within(freed()).getAllByRole('listitem')[0]).getByRole('button', { name: 'Book Ria Baptiste' }))
    const sheet = await screen.findByRole('dialog', { name: 'Book an appointment' })
    await user.click(within(sheet).getByRole('button', { name: 'Book' }))
    expect(await within(sheet).findByText('The hold ran out. The time may have been taken.')).toBeInTheDocument()
    expect(within(sheet).getByRole('heading', { name: 'When?' })).toBeInTheDocument()
    expect(within(sheet).getByText('Ria Baptiste')).toBeInTheDocument()
  })

  it('a freed time already booked again shows no hold and says so', async () => {
    server.use(http.get(`${API}/admin/freed`, () => HttpResponse.json({ data: [{ appointmentId: 'appt-dana-sat', service: { id: 'svc-hair-styling', name: 'Hair Styling' }, startAt: at(SAT, '11:00'), endAt: at(SAT, '12:00'), salonDate: SAT, cancelledAt: '2026-11-04T13:00:00.000Z', stillFree: false, canHold: false, candidates: 2, hold: null }] })))
    await openFreed()
    expect(freed()).toHaveTextContent('Booked again')
    expect(within(freed()).queryByRole('button', { name: 'Hold while I call' })).toBeNull()
  })
})

describe('FE-ADM-26: Hold on the strip, only for freed time (F7B-K)', () => {
  it('the Saturday gap holding the freed 11:00 offers Hold; Hold sends that time and service', async () => {
    const { user } = await open(`/admin?date=${SAT}`, () => screen.findByRole('list', { name: 'The chair, in time order' }))
    const strip = screen.getByRole('list', { name: 'The chair, in time order' })
    const hold = within(strip).getByRole('button', { name: 'Hold 11:00 AM while I call' })
    await user.click(hold)
    await waitFor(() => expect(lastPosted('/admin/holds')?.body).toEqual({ serviceId: 'svc-hair-styling', startAt: at(SAT, '11:00') }))
  })

  it('today has no freed time on its strip, so no Hold there', async () => {
    await open('/admin', () => screen.findByRole('list', { name: 'The chair, in time order' }))
    const strip = screen.getByRole('list', { name: 'The chair, in time order' })
    expect(within(strip).queryByRole('button', { name: /^Hold/ })).toBeNull()
  })

  it('a hold on the strip can be extended once', async () => {
    const { user } = await open('/admin?date=2026-11-05', () => screen.findByRole('list', { name: 'The chair, in time order' }))
    const strip = screen.getByRole('list', { name: 'The chair, in time order' })
    await user.click(within(strip).getByRole('button', { name: 'Extend the hold at 2:00 PM' }))
    await waitFor(() => expect(lastPosted('/admin/holds/hold-1/extend')).toBeTruthy())
  })
})

describe('final review: a standby entry that is no longer on the list', () => {
  it('Book says so, drops the link, and the next Book books without it', async () => {
    let calls = 0
    server.use(
      http.post(`${API}/admin/appointments`, async ({ request }) => {
        calls += 1
        const body = await request.json()
        if (body.standbyEntryId) return HttpResponse.json({ error: { code: 'INVALID_STATE_TRANSITION', details: { standbyEntryId: body.standbyEntryId } } }, { status: 409 })
        return HttpResponse.json({ id: 'appt-new', status: 'confirmed', startAt: body.startAt, client: { firstName: 'Ria', lastName: 'Baptiste' } }, { status: 201 })
      }),
    )
    const { user } = await open('/admin/appointments/appt-dana-sat', async () => {
      const region = await screen.findByRole('region', { name: 'Freed: Sat 7 Nov, 11:00 AM' })
      await within(region).findByText(/Still free/)
      await within(region).findAllByRole('listitem')
    })
    const region = screen.getByRole('region', { name: 'Freed: Sat 7 Nov, 11:00 AM' })
    await user.click(within(within(region).getAllByRole('listitem')[0]).getByRole('button', { name: 'Book Ria Baptiste' }))
    const sheet = await screen.findByRole('dialog', { name: 'Book an appointment' })
    await user.click(within(sheet).getByRole('button', { name: 'Book' }))
    expect(await within(sheet).findByText('Ria Baptiste is no longer on the standby list. Book again to book without the link.')).toBeInTheDocument()
    expect(within(sheet).queryByText('From the standby list')).toBeNull()
    await user.click(within(sheet).getByRole('button', { name: 'Book' }))
    await waitFor(() => expect(calls).toBe(2))
    expect(lastPosted('/admin/appointments').body.standbyEntryId).toBeUndefined()
  })
})

// Follow-up B (BE-B): opening Standby always asks the server, keeping the old list on screen meanwhile
describe('FE-ADM-56: Standby loads fresh when opened', () => {
  it('a second visit within 30 s asks again and shows the new list, the old one staying meanwhile', async () => {
    const { router } = await open('/admin/standby', () => screen.findByRole('region', { name: 'Fri 6 Nov' }))
    await act(() => router.navigate('/admin'))
    await screen.findByRole('heading', { level: 1, name: /^Today/ })
    let release
    const gate = new Promise((r) => (release = r))
    server.use(
      http.get(`${API}/admin/standby`, async () => {
        await gate
        return HttpResponse.json({ data: [STANDBY.shaniFri()], nextCursor: null })
      }),
    )
    const before = apiCalls.filter((c) => c.path === '/api/v1/admin/standby').length
    await act(() => router.navigate('/admin/standby'))
    await waitFor(() => expect(apiCalls.filter((c) => c.path === '/api/v1/admin/standby').length).toBe(before + 1))
    expect(screen.getByRole('region', { name: 'Sat 7 Nov' })).toBeInTheDocument()
    release()
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Sat 7 Nov' })).not.toBeInTheDocument())
    expect(screen.getByRole('region', { name: 'Fri 6 Nov' })).toBeInTheDocument()
  })
})
