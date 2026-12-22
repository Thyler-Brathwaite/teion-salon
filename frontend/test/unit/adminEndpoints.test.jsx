// F7a Task 1: each admin hook asks exactly its route and query; writes send their key where the route
// takes one, and every write invalidates ['admin'] (F7A-D, F7A-I).
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AppProviders from '../../src/AppProviders.jsx'
import * as admin from '../../src/api/endpoints/admin.js'
import { queryKeys } from '../../src/api/queryKeys.js'
import { createQueryClient } from '../../src/api/queryClient.js'
import { setTestSession } from '../support/fakeSession.jsx'
import { apiCalls } from '../support/server.js'

let queryClient
const router = { navigate: vi.fn(), state: { location: { pathname: '/admin', search: '' } } }
const wrapper = ({ children }) => (
  <AppProviders router={router} queryClient={queryClient}>
    {children}
  </AppProviders>
)
const run = (hook) => renderHook(hook, { wrapper })
const last = () => apiCalls.at(-1)

beforeEach(() => {
  queryClient = createQueryClient()
  setTestSession({ user: { id: 'user_owner' } })
})
afterEach(() => queryClient.clear())

describe('admin reads', () => {
  const cases = [
    ['summary', () => admin.useAdminSummary(), '/admin/summary', {}],
    [
      'appointments',
      () => admin.useAdminAppointments({ from: '2026-11-04', to: '2026-11-04', sort: 'start_asc', limit: 100 }),
      '/admin/appointments',
      { from: '2026-11-04', to: '2026-11-04', sort: 'start_asc', limit: '100' },
    ],
    ['one appointment', () => admin.useAdminAppointment('appt-ria'), '/admin/appointments/appt-ria', {}],
    [
      'day view',
      () => admin.useAdminDay('svc-hair-styling', '2026-11-05'),
      '/admin/availability/day',
      { serviceId: 'svc-hair-styling', date: '2026-11-05' },
    ],
    ['next openings', () => admin.useNextOpenings('svc-hair-styling'), '/admin/availability/next', { serviceId: 'svc-hair-styling', count: '6' }],
    ['services', () => admin.useAdminServices(), '/admin/services', {}],
    ['clients', () => admin.useAdminClients({ q: 'sha', status: 'pending' }), '/admin/clients', { q: 'sha', status: 'pending' }],
    ['active holds', () => admin.useActiveHolds(), '/admin/holds', { active: 'true' }],
    ['closures', () => admin.useClosures('2026-11-04', '2026-11-05'), '/admin/closures', { from: '2026-11-04', to: '2026-11-05' }],
    ['opening hours', () => admin.useOpeningHours(), '/admin/opening-hours', {}],
    ['audit trail', () => admin.useAppointmentAudit('appt-ria'), '/admin/audit', { entityType: 'appointment', entityId: 'appt-ria' }],
    // F7b (04 §11)
    ['problems', () => admin.useProblems(), '/admin/problems', {}],
    ['freed today', () => admin.useFreed(), '/admin/freed', {}],
    ['one client', () => admin.useClient('client-ria'), '/admin/clients/client-ria', {}],
    ['client history', () => admin.useClientHistory('client-ria', 'past'), '/admin/clients/client-ria/appointments', { scope: 'past', limit: '20' }],
    ['standby', () => admin.useStandby({ serviceId: 'svc-hair-styling', dateFrom: '2026-11-04' }), '/admin/standby', { status: 'waiting', serviceId: 'svc-hair-styling', dateFrom: '2026-11-04', limit: '100' }],
    ['standby candidates', () => admin.useStandbyCandidates('appt-dana-sat'), '/admin/appointments/appt-dana-sat/standby-candidates', {}],
    // F7c part 1
    ['booking settings', () => admin.useBookingSettings(), '/admin/settings/booking', {}],
    ['new-client windows', () => admin.useWindows(), '/admin/new-client-windows', {}],
    ['activity', () => admin.useAuditPages({ type: 'closure', from: '2026-11-01', to: '2026-11-04' }), '/admin/audit', { entityType: 'closure', from: '2026-11-01', to: '2026-11-04', limit: '50' }],
    ['activity, unfiltered', () => admin.useAuditPages({}), '/admin/audit', { limit: '50' }],
  ]

  it.each(cases)('%s asks exactly its route and query', async (_name, hook, path, query) => {
    const { result } = run(hook)
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(apiCalls).toHaveLength(1)
    expect(last()).toMatchObject({ method: 'GET', path: `/api/v1${path}`, query })
    expect(Object.keys(last().query).sort()).toEqual(Object.keys(query).sort())
  })

  it('keeps every key under ["admin"]', () => {
    for (const key of Object.values(queryKeys.admin)) {
      const k = typeof key === 'function' ? key('x', 'y') : key
      expect(k[0]).toBe('admin')
    }
  })

  it('pages the appointments list by the server cursor', async () => {
    const { result } = run(() => admin.useAdminAppointments({ sort: 'start_desc' }, { infinite: true }))
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data.pages[0].data.length).toBeGreaterThan(0)
    expect(last().query).toEqual({ sort: 'start_desc', limit: '20' })
  })

  it('the day view for several services and a length (P1-I)', async () => {
    const { result } = run(() => admin.useAdminDay(['svc-sew-in-leave-out', 'svc-colour-short'], '2026-11-05', { lengthMinutes: 600 }))
    await waitFor(() => expect(result.current.isFetched).toBe(true))
    expect(last()).toMatchObject({ path: '/api/v1/admin/availability/day', query: { serviceIds: 'svc-sew-in-leave-out,svc-colour-short', date: '2026-11-05', lengthMinutes: '600' } })
    expect(queryKeys.admin.day(['svc-sew-in-leave-out', 'svc-colour-short'], '2026-11-05', 600)).toEqual(['admin', 'day', 'svc-sew-in-leave-out,svc-colour-short', '2026-11-05', 600])
    // One service and no length: the query and key are as before
    run(() => admin.useAdminDay(['svc-cut-short'], '2026-11-05'))
    await waitFor(() => expect(last().query).toEqual({ serviceId: 'svc-cut-short', date: '2026-11-05' }))
    expect(queryKeys.admin.day(['svc-cut-short'], '2026-11-05')).toEqual(['admin', 'day', 'svc-cut-short', '2026-11-05', null])
  })

  it('skips the day view and next openings until a service is chosen', async () => {
    run(() => admin.useAdminDay(null, '2026-11-05'))
    run(() => admin.useNextOpenings(null))
    await new Promise((r) => setTimeout(r, 20))
    expect(apiCalls).toEqual([])
  })
})

describe('admin writes', () => {
  const writes = [
    ['owner notes', () => admin.useUpdateOwnerNotes(), { id: 'appt-ria', ownerNotes: 'Likes tea', version: 1 }, 'PATCH', '/admin/appointments/appt-ria', { ownerNotes: 'Likes tea', version: 1 }, null],
    // B6c (F7B-Q): adding a walk-in takes a key
    ['walk-in', () => admin.useCreateWalkIn(), { body: { firstName: 'Ann', lastName: 'Lee', tier: 'new' }, idempotencyKey: 'k-walk' }, 'POST', '/admin/clients', { firstName: 'Ann', lastName: 'Lee', tier: 'new' }, 'k-walk'],
    ['approve', () => admin.useApproveClient(), 'client-tara', 'POST', '/admin/clients/client-tara/approve', {}, null],
    [
      'book',
      () => admin.useOwnerBook(),
      { body: { clientId: 'client-ria', serviceId: 'svc-hair-styling', startAt: '2026-11-05T15:00:00.000Z', notifyClient: true }, idempotencyKey: 'k-book' },
      'POST',
      '/admin/appointments',
      { clientId: 'client-ria', serviceId: 'svc-hair-styling', startAt: '2026-11-05T15:00:00.000Z', notifyClient: true },
      'k-book',
    ],
    [
      'reschedule',
      () => admin.useReschedule(),
      { id: 'appt-ria', body: { startAt: '2026-11-05T15:00:00.000Z', notifyClient: false }, idempotencyKey: 'k-move' },
      'POST',
      '/admin/appointments/appt-ria/reschedule',
      { startAt: '2026-11-05T15:00:00.000Z', notifyClient: false },
      'k-move',
    ],
    [
      'cancel',
      () => admin.useOwnerCancel(),
      { id: 'appt-ria', body: { reason: 'Unwell', notifyClient: true }, idempotencyKey: 'k-cancel' },
      'POST',
      '/admin/appointments/appt-ria/cancel',
      { reason: 'Unwell', notifyClient: true },
      'k-cancel',
    ],
    ['completed', () => admin.useMarkOutcome(), { id: 'appt-keisha-mon', outcome: 'complete' }, 'POST', '/admin/appointments/appt-keisha-mon/complete', {}, null],
    ['no-show', () => admin.useMarkOutcome(), { id: 'appt-keisha-mon', outcome: 'no-show' }, 'POST', '/admin/appointments/appt-keisha-mon/no-show', {}, null],
    ['release a hold', () => admin.useReleaseHold(), 'hold-1', 'POST', '/admin/holds/hold-1/release', {}, null],
    ['retry an email', () => admin.useRetryEmail(), 'ntf-1', 'POST', '/admin/notifications/ntf-1/retry', {}, null],
    // F7b (04 §11)
    ['mark a problem seen', () => admin.useMarkSeen(), 'prb-1', 'POST', '/admin/problems/prb-1/seen', {}, null],
    ['retry all of a cause', () => admin.useRetryEmailsByCause(), 'address', 'POST', '/admin/notifications/retry', { cause: 'address' }, null],
    ['edit a client', () => admin.useUpdateClient(), { id: 'client-dana', fields: { email: 'dana@example.com' }, version: 1 }, 'PATCH', '/admin/clients/client-dana', { email: 'dana@example.com', version: 1 }, null],
    ['suspend a client', () => admin.useClientStatus(), { id: 'client-ria', status: 'suspended', reason: 'Missed three' }, 'POST', '/admin/clients/client-ria/status', { status: 'suspended', reason: 'Missed three' }, null],
    ['change tier', () => admin.useClientTier(), { id: 'client-dana', tier: 'returning' }, 'POST', '/admin/clients/client-dana/tier', { tier: 'returning' }, null],
    ['reject with a reason', () => admin.useRejectClient(), { id: 'client-tara', reason: 'Not taking new' }, 'POST', '/admin/clients/client-tara/reject', { reason: 'Not taking new' }, null],
    ['reject without one', () => admin.useRejectClient(), { id: 'client-tara', reason: '' }, 'POST', '/admin/clients/client-tara/reject', {}, null],
    ['link a walk-in', () => admin.useLinkClient(), { id: 'client-ria', fromClientId: 'client-dana' }, 'POST', '/admin/clients/client-ria/link', { fromClientId: 'client-dana' }, null],
    [
      'add to standby',
      () => admin.useAddStandby(),
      { body: { clientId: 'client-ria', serviceId: 'svc-makeup', preferredDate: '2026-11-07', partOfDay: 'any' }, idempotencyKey: 'k-sb' },
      'POST',
      '/admin/standby',
      { clientId: 'client-ria', serviceId: 'svc-makeup', preferredDate: '2026-11-07', partOfDay: 'any' },
      'k-sb',
    ],
    ['remove from standby', () => admin.useRemoveStandby(), 'sb-ria-sat', 'DELETE', '/admin/standby/sb-ria-sat', undefined, null],
    [
      'hold while I call',
      () => admin.useCreateHold(),
      { body: { serviceId: 'svc-hair-styling', startAt: '2026-11-07T15:00:00.000Z', standbyEntryId: 'sb-ria-sat' }, idempotencyKey: 'k-hold' },
      'POST',
      '/admin/holds',
      { serviceId: 'svc-hair-styling', startAt: '2026-11-07T15:00:00.000Z', standbyEntryId: 'sb-ria-sat' },
      'k-hold',
    ],
    ['extend a hold', () => admin.useExtendHold(), 'hold-1', 'POST', '/admin/holds/hold-1/extend', {}, null],
    // F7c part 1
    [
      'save opening hours',
      () => admin.useSaveOpeningHours(),
      { days: [{ weekday: 1, intervals: [{ start: '09:00', end: '17:00' }] }], version: 3 },
      'PUT',
      '/admin/opening-hours',
      { days: [{ weekday: 1, intervals: [{ start: '09:00', end: '17:00' }] }], version: 3 },
      null,
    ],
    ['save booking settings', () => admin.useSaveBookingSettings(), { minNoticeMinutes: 1440, version: 2 }, 'PUT', '/admin/settings/booking', { minNoticeMinutes: 1440, version: 2 }, null],
    [
      'add a closure',
      () => admin.useCreateClosure(),
      { body: { startAt: '2026-11-12T04:00:00.000Z', endAt: '2026-11-13T04:00:00.000Z', publicLabel: 'Public holiday' }, idempotencyKey: 'k-closure' },
      'POST',
      '/admin/closures',
      { startAt: '2026-11-12T04:00:00.000Z', endAt: '2026-11-13T04:00:00.000Z', publicLabel: 'Public holiday' },
      'k-closure',
    ],
    ['reopen a closure', () => admin.useDeleteClosure(), 'closure-1', 'DELETE', '/admin/closures/closure-1', undefined, null],
    [
      'add a window',
      () => admin.useCreateWindow(),
      { opensAt: '2026-11-16T04:00:00.000Z', closesAt: '2026-11-30T04:00:00.000Z', maxClients: 20, active: true },
      'POST',
      '/admin/new-client-windows',
      { opensAt: '2026-11-16T04:00:00.000Z', closesAt: '2026-11-30T04:00:00.000Z', maxClients: 20, active: true },
      null,
    ],
    ['edit a window', () => admin.useUpdateWindow(), { id: 'win-nov', fields: { maxClients: 25 }, version: 3 }, 'PATCH', '/admin/new-client-windows/win-nov', { maxClients: 25, version: 3 }, null],
    ['delete a window', () => admin.useDeleteWindow(), 'win-dec', 'DELETE', '/admin/new-client-windows/win-dec', undefined, null],
  ]

  it.each(writes)('%s sends its route, body and key, then invalidates ["admin"]', async (_name, hook, vars, method, path, body, key) => {
    const spy = vi.spyOn(queryClient, 'invalidateQueries')
    const { result } = run(hook)
    await act(() => result.current.mutateAsync(vars))
    expect(last()).toMatchObject({ method, path: `/api/v1${path}`, key })
    await waitFor(() => expect(last().body).toEqual(body))
    expect(spy).toHaveBeenCalledWith({ queryKey: ['admin'] })
  })
})
