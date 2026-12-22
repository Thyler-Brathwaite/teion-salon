import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import {
  ADMIN_NOW,
  APPTS,
  adminAppointmentsFor,
  adminDayFixture,
  adminServicesFixture,
  activityFor,
  auditFixture,
  bookingSettingsFixture,
  windowsFixture,
  clientsFor,
  closuresFor,
  holdFixture,
  nextOpeningsFixture,
  notificationFixture,
  openingHoursFixture,
  summaryFixture,
  CANCELLED,
  candidatesFixture,
  clientDetailFixture,
  clientHistoryFor,
  freedFixture,
  problemsFixture,
  standbyFor,
  STANDBY,
} from './fixtures/admin.js'
import { dayFixture, monthFixture } from './fixtures/availability.js'
import { appointmentFixture, pastPage, wigFixture } from './fixtures/appointments.js'
import { meFixture } from './fixtures/me.js'
import { salonFixture } from './fixtures/salon.js'
import { servicesFixture, servicesOfKind } from './fixtures/services.js'

export const API = 'http://api.test/api/v1'

const params = (request) => new URL(request.url).searchParams
const notFound = () => HttpResponse.json({ error: { code: 'NOT_FOUND', message: 'Not found.' } }, { status: 404 })

// The owner's routes (04 §10), answered from fixtures/admin.js; writes answer the shapes the backend does.
export function adminHandlers() {
  const byId = (id) =>
    [...Object.values(APPTS), ...Object.values(CANCELLED)]
      .map((f) => f())
      .find((a) => a.id === id)
  return [
    http.get(`${API}/admin/summary`, () => HttpResponse.json(summaryFixture())),
    http.get(`${API}/admin/appointments`, ({ request }) => HttpResponse.json(adminAppointmentsFor(params(request)))),
    http.get(`${API}/admin/appointments/:id`, ({ params: p }) => (byId(p.id) ? HttpResponse.json(byId(p.id)) : notFound())),
    http.patch(`${API}/admin/appointments/:id`, async ({ request, params: p }) => {
      const body = await request.json()
      return HttpResponse.json({ ...byId(p.id), ownerNotes: body.ownerNotes, version: body.version + 1 })
    }),
    http.post(`${API}/admin/appointments`, async ({ request }) => {
      const body = await request.json()
      return HttpResponse.json({ ...APPTS.ria(), id: 'appt-new', startAt: body.startAt, source: 'admin' }, { status: 201 })
    }),
    http.post(`${API}/admin/appointments/:id/cancel`, ({ params: p }) =>
      HttpResponse.json({ ...byId(p.id), status: 'cancelled', cancellation: { at: ADMIN_NOW.toISOString(), by: 'owner' } })),
    http.post(`${API}/admin/appointments/:id/reschedule`, async ({ request, params: p }) => {
      const body = await request.json()
      const old = byId(p.id)
      return HttpResponse.json({
        ...old,
        startAt: body.startAt,
        rescheduleHistory: [{ at: ADMIN_NOW.toISOString(), byActorType: 'owner', fromStartAt: old.startAt, toStartAt: body.startAt }],
      })
    }),
    http.post(`${API}/admin/appointments/:id/complete`, ({ params: p }) => HttpResponse.json({ ...byId(p.id), status: 'completed' })),
    http.post(`${API}/admin/appointments/:id/no-show`, ({ params: p }) => HttpResponse.json({ ...byId(p.id), status: 'no_show' })),
    http.get(`${API}/admin/availability/day`, ({ request }) =>
      HttpResponse.json(
        adminDayFixture(params(request).get('date'), params(request).get('serviceIds')?.split(',') ?? params(request).get('serviceId'), {
          lengthMinutes: params(request).get('lengthMinutes') ? Number(params(request).get('lengthMinutes')) : null,
        }),
      )),
    http.get(`${API}/admin/availability/next`, ({ request }) =>
      HttpResponse.json(
        nextOpeningsFixture(params(request).get('serviceIds')?.split(',') ?? params(request).get('serviceId'), Number(params(request).get('count') ?? 6), {
          lengthMinutes: params(request).get('lengthMinutes') ? Number(params(request).get('lengthMinutes')) : null,
        }),
      )),
    http.get(`${API}/admin/services`, () => HttpResponse.json(adminServicesFixture())),
    http.get(`${API}/admin/clients`, ({ request }) => HttpResponse.json(clientsFor(params(request)))),
    http.post(`${API}/admin/clients`, async ({ request }) => {
      const body = await request.json()
      return HttpResponse.json(
        {
          id: 'client-walkin',
          clerkLinked: false,
          email: null,
          phone: null,
          status: 'approved',
          source: 'admin_created',
          application: null,
          decision: null,
          ownerNotes: '',
          anonymizedAt: null,
          version: 1,
          createdAt: ADMIN_NOW.toISOString(),
          ...body,
        },
        { status: 201 },
      )
    }),
    http.post(`${API}/admin/clients/:id/approve`, ({ params: p }) => HttpResponse.json({ id: p.id, status: 'approved' })),
    http.get(`${API}/admin/holds`, () => HttpResponse.json({ data: [holdFixture()], nextCursor: null })),
    http.post(`${API}/admin/holds/:id/release`, () => HttpResponse.json({ hold: holdFixture({ status: 'released' }) })),
    http.get(`${API}/admin/closures`, ({ request }) => HttpResponse.json(closuresFor(params(request)))),
    http.get(`${API}/admin/opening-hours`, () => HttpResponse.json(openingHoursFixture())),
    http.get(`${API}/admin/notifications`, () => HttpResponse.json({ data: [notificationFixture()], nextCursor: null })),
    http.post(`${API}/admin/notifications/:id/retry`, () => HttpResponse.json(notificationFixture({ status: 'pending' }))),
    // An appointment's trail (F7a) when asked by entityId; otherwise the Activity log (F7c part 1)
    http.get(`${API}/admin/audit`, ({ request }) => {
      const q = params(request)
      return HttpResponse.json(q.get('entityId') ? auditFixture(q.get('entityId')) : activityFor(q))
    }),
    // F7c part 1: Schedule
    http.put(`${API}/admin/opening-hours`, async ({ request }) => {
      const { days, version } = await request.json()
      return HttpResponse.json({ days, version: version + 1, appointmentsOutsideNewHours: [] })
    }),
    http.get(`${API}/admin/settings/booking`, () => HttpResponse.json(bookingSettingsFixture())),
    http.put(`${API}/admin/settings/booking`, async ({ request }) => {
      const { version, ...fields } = await request.json()
      return HttpResponse.json(bookingSettingsFixture({ ...fields, version: version + 1 }))
    }),
    http.post(`${API}/admin/closures`, async ({ request }) =>
      HttpResponse.json({ id: 'closure-new', reason: '', publicLabel: '', ...(await request.json()), createdAt: ADMIN_NOW.toISOString() }, { status: 201 }),
    ),
    http.delete(`${API}/admin/closures/:id`, () => new HttpResponse(null, { status: 204 })),
    http.get(`${API}/admin/new-client-windows`, () => HttpResponse.json(windowsFixture())),
    http.post(`${API}/admin/new-client-windows`, async ({ request }) =>
      HttpResponse.json({ id: 'win-new', note: '', clientCount: 0, version: 0, ...(await request.json()) }, { status: 201 }),
    ),
    http.patch(`${API}/admin/new-client-windows/:id`, async ({ request, params: p }) => {
      const { version, ...fields } = await request.json()
      const found = windowsFixture().data.find((w) => w.id === p.id)
      return found ? HttpResponse.json({ ...found, ...fields, version: version + 1 }) : notFound()
    }),
    http.delete(`${API}/admin/new-client-windows/:id`, ({ params: p }) => {
      const found = windowsFixture().data.find((w) => w.id === p.id)
      if (!found) return notFound()
      if (found.clientCount > 0) {
        return HttpResponse.json(
          { error: { code: 'INVALID_STATE_TRANSITION', message: 'Not allowed.', details: { reason: 'window_has_clients', clientCount: found.clientCount } } },
          { status: 409 },
        )
      }
      return HttpResponse.json(found)
    }),
    // F7b (04 §11)
    http.get(`${API}/admin/regulars-link`, () => HttpResponse.json({ link: null })),
    http.get(`${API}/admin/problems`, () => HttpResponse.json(problemsFixture())),
    http.post(`${API}/admin/problems/:id/seen`, ({ params: p }) => {
      const row = problemsFixture().problems.find((x) => x.id === p.id)
      return row ? HttpResponse.json({ ...row, seenAt: ADMIN_NOW.toISOString() }) : notFound()
    }),
    http.post(`${API}/admin/notifications/retry`, async ({ request }) => {
      const { cause } = await request.json()
      const group = problemsFixture().emailGroups.find((g) => g.cause === cause)
      return HttpResponse.json({ retried: group?.count ?? 0, remaining: 0 })
    }),
    http.get(`${API}/admin/freed`, () => HttpResponse.json(freedFixture())),
    http.get(`${API}/admin/clients/:id`, ({ params: p }) => (clientDetailFixture(p.id) ? HttpResponse.json(clientDetailFixture(p.id)) : notFound())),
    http.get(`${API}/admin/clients/:id/appointments`, ({ request, params: p }) => HttpResponse.json(clientHistoryFor(p.id, params(request)))),
    http.patch(`${API}/admin/clients/:id`, async ({ request, params: p }) => {
      const { version, ...fields } = await request.json()
      const found = clientDetailFixture(p.id)
      return found ? HttpResponse.json({ ...found.client, ...fields, version: version + 1 }) : notFound()
    }),
    http.post(`${API}/admin/clients/:id/reject`, ({ params: p }) => HttpResponse.json({ ...clientDetailFixture(p.id)?.client, status: 'rejected' })),
    http.post(`${API}/admin/clients/:id/status`, async ({ request, params: p }) => {
      const { status } = await request.json()
      return HttpResponse.json({ ...clientDetailFixture(p.id)?.client, status, ...(status === 'suspended' ? { upcomingAppointments: clientHistoryFor(p.id, new URLSearchParams()).data } : {}) })
    }),
    http.post(`${API}/admin/clients/:id/tier`, async ({ request, params: p }) => HttpResponse.json({ ...clientDetailFixture(p.id)?.client, tier: (await request.json()).tier })),
    http.post(`${API}/admin/clients/:id/link`, ({ params: p }) => HttpResponse.json(clientDetailFixture(p.id)?.client)),
    http.get(`${API}/admin/standby`, ({ request }) => HttpResponse.json(standbyFor(params(request)))),
    http.get(`${API}/admin/appointments/:id/standby-candidates`, () => HttpResponse.json(candidatesFixture())),
    http.post(`${API}/admin/standby`, async ({ request }) => {
      const body = await request.json()
      return HttpResponse.json({ ...STANDBY.keishaSat(), id: 'sb-new', addedBy: 'owner', ...body }, { status: 201 })
    }),
    http.delete(`${API}/admin/standby/:id`, ({ params: p }) => HttpResponse.json({ ...STANDBY.riaSat(), id: p.id, status: 'removed' })),
    http.post(`${API}/admin/holds`, async ({ request }) => {
      const body = await request.json()
      return HttpResponse.json({ hold: holdFixture({ id: 'hold-new', startAt: body.startAt, serviceId: body.serviceId, expiresAt: '2026-11-04T14:50:00.000Z' }) }, { status: 201 })
    }),
    http.post(`${API}/admin/holds/:id/extend`, ({ params: p }) => HttpResponse.json({ hold: holdFixture({ id: p.id, expiresAt: '2026-11-04T15:10:00.000Z', extendedOnce: true }) })),
  ]
}

export const defaultHandlers = [
  http.get(`${API}/me`, () => HttpResponse.json(meFixture())),
  http.get(`${API}/salon`, () => HttpResponse.json(salonFixture())),
  http.get(`${API}/services`, ({ request }) =>
    HttpResponse.json(servicesOfKind(new URL(request.url).searchParams.get('kind'), servicesFixture()))),
  http.get(`${API}/availability/month`, ({ request }) =>
    HttpResponse.json(monthFixture(new URL(request.url).searchParams.get('month')))),
  http.get(`${API}/availability/day`, ({ request }) =>
    HttpResponse.json(dayFixture(new URL(request.url).searchParams.get('date')))),
  http.get(`${API}/me/appointments`, ({ request }) =>
    HttpResponse.json(
      new URL(request.url).searchParams.get('scope') === 'past'
        ? pastPage(3)
        : { data: [appointmentFixture(), wigFixture()], nextCursor: null },
    )),
  http.get(`${API}/me/standby`, () => HttpResponse.json({ data: [] })),
  ...adminHandlers(),
]

export const server = setupServer(...defaultHandlers)

// Every request MSW sees, as { method, path }; emptied before each test.
export const requests = []
// The same requests with their query, Idempotency-Key and JSON body ({ method, path, query, key, body }).
// requests keeps its two-field shape because older tests compare it whole.
export const apiCalls = []
server.events.on('request:start', ({ request }) => {
  const url = new URL(request.url)
  requests.push({ method: request.method, path: url.pathname })
  const call = { method: request.method, path: url.pathname, query: Object.fromEntries(url.searchParams), key: request.headers.get('Idempotency-Key'), body: undefined }
  apiCalls.push(call)
  if (request.method !== 'GET') {
    request
      .clone()
      .text()
      .then(
        (t) => {
          call.body = t ? JSON.parse(t) : undefined
        },
        () => {},
      )
  }
})
