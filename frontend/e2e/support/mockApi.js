import {
  APPTS,
  CANCELLED,
  adminAppointmentsFor,
  adminDayFixture,
  adminServicesFixture,
  activityFor,
  auditFixture,
  bookingSettingsFixture,
  windowsFixture,
  candidatesFixture,
  clientDetailFixture,
  clientHistoryFor,
  freedFixture,
  problemsFixture,
  standbyFor,
  clientsFor,
  closuresFor,
  holdFixture,
  nextOpeningsFixture,
  notificationFixture,
  openingHoursFixture,
  summaryFixture,
} from '../../test/support/fixtures/admin.js'
import { appointmentFixture, pastPage, wigFixture } from '../../test/support/fixtures/appointments.js'
import { dayFixture, monthFixture } from '../../test/support/fixtures/availability.js'
import { meFixture } from '../../test/support/fixtures/me.js'
import { salonFixture } from '../../test/support/fixtures/salon.js'
import { servicesFixture, servicesOfKind } from '../../test/support/fixtures/services.js'

const API = 'http://api.test/api/v1'

// The owner's routes (F7a), from the same fixtures as the component tests. Override any of them with `extra`.
function adminAnswer(method, path, q, body) {
  const byId = (id) =>
    [...Object.values(APPTS), ...Object.values(CANCELLED)]
      .map((f) => f())
      .find((a) => a.id === id)
  const get = {
    '/summary': () => summaryFixture(),
    '/appointments': () => adminAppointmentsFor(q),
    // Several services and a length are one block (pricing part 1, P1-I)
    '/availability/day': () => adminDayFixture(q.get('date'), q.get('serviceIds')?.split(',') ?? q.get('serviceId'), { lengthMinutes: q.get('lengthMinutes') ? Number(q.get('lengthMinutes')) : null }),
    '/availability/next': () =>
      nextOpeningsFixture(q.get('serviceIds')?.split(',') ?? q.get('serviceId'), Number(q.get('count') ?? 6), { lengthMinutes: q.get('lengthMinutes') ? Number(q.get('lengthMinutes')) : null }),
    '/services': () => adminServicesFixture(),
    '/clients': () => clientsFor(q),
    '/holds': () => ({ data: [holdFixture()], nextCursor: null }),
    '/closures': () => closuresFor(q),
    '/opening-hours': () => openingHoursFixture(),
    '/notifications': () => ({ data: [notificationFixture()], nextCursor: null }),
    '/audit': () => (q.get('entityId') ? auditFixture(q.get('entityId')) : activityFor(q)),
    // F7c part 1
    '/settings/booking': () => bookingSettingsFixture(),
    '/new-client-windows': () => windowsFixture(),
    // F7b (04 §11)
    '/freed': () => freedFixture(),
    '/problems': () => problemsFixture(),
    '/standby': () => standbyFor(q),
  }
  if (method === 'GET' && get[path]) return { body: get[path]() }
  const one = /^\/appointments\/([^/]+)$/.exec(path)
  if (method === 'GET' && one) return byId(one[1]) ? { body: byId(one[1]) } : null
  const candidates = /^\/appointments\/([^/]+)\/standby-candidates$/.exec(path)
  if (method === 'GET' && candidates) return { body: candidatesFixture() }
  const clientOne = /^\/clients\/([^/]+)$/.exec(path)
  if (method === 'GET' && clientOne) return clientDetailFixture(clientOne[1]) ? { body: clientDetailFixture(clientOne[1]) } : null
  const history = /^\/clients\/([^/]+)\/appointments$/.exec(path)
  if (method === 'GET' && history) return { body: clientHistoryFor(history[1], q) }
  if (method === 'POST' && path === '/appointments') {
    return { status: 201, body: { ...APPTS.ria(), id: 'appt-new', startAt: body.startAt, source: 'admin', client: { ...APPTS.ria().client } } }
  }
  if (method === 'POST' && path === '/clients') return { status: 201, body: { id: 'client-walkin', email: null, status: 'approved', ...body } }
  return null
}

// Answers /me, /salon, /services, the availability reads, GET /me/appointments (the list),
// GET /me/appointments/:id and GET /me/standby with the given bodies (or the fixtures), and everything
// else with the NOT_FOUND envelope. `appointment` may be a function of the id; `appointments` is a
// function of the query's URLSearchParams; `standby` may be a function.
// `me` may be a function, read on every request. `extra` maps 'METHOD /api/v1/path' to
// { status, body, headers? } or to (route) => that (or null once the handler has answered the route itself).
export async function mockApi(
  page,
  {
    me = meFixture(),
    salon = salonFixture(),
    services = servicesFixture(),
    month = (m) => monthFixture(m),
    day = (d) => dayFixture(d),
    appointment = appointmentFixture(),
    appointments = (q) => (q.get('scope') === 'past' ? pastPage(3) : { data: [appointmentFixture(), wigFixture()], nextCursor: null }),
    standby = { data: [] },
    extra = {},
  } = {},
) {
  await page.route(`${API}/**`, async (route) => {
    const { pathname } = new URL(route.request().url())
    const custom = extra[`${route.request().method()} ${pathname}`]
    if (custom) {
      const r = typeof custom === 'function' ? await custom(route) : custom
      // null: the handler answered the route itself (e.g. route.abort())
      if (r == null) return undefined
      return route.fulfill({ status: r.status, headers: r.headers, contentType: 'application/json', body: JSON.stringify(r.body) })
    }
    if (pathname === '/api/v1/me') {
      const body = typeof me === 'function' ? me() : me
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    }
    if (pathname === '/api/v1/salon') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(salon) })
    }
    const q = new URL(route.request().url()).searchParams
    if (pathname === '/api/v1/availability/month') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(month(q.get('month'))) })
    }
    if (pathname === '/api/v1/availability/day') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(day(q.get('date'))) })
    }
    if (route.request().method() === 'GET' && pathname === '/api/v1/me/appointments') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(appointments(q)) })
    }
    if (route.request().method() === 'GET' && pathname.startsWith('/api/v1/me/appointments/')) {
      const id = decodeURIComponent(pathname.split('/').pop())
      const body = typeof appointment === 'function' ? appointment(id) : appointment
      if (!body) return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Not found.' } }) })
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    }
    if (route.request().method() === 'GET' && pathname === '/api/v1/me/standby') {
      const body = typeof standby === 'function' ? standby() : standby
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    }
    if (pathname === '/api/v1/services') {
      const kind = new URL(route.request().url()).searchParams.get('kind')
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(servicesOfKind(kind, services)) })
    }
    if (pathname.startsWith('/api/v1/admin/')) {
      const answer = adminAnswer(route.request().method(), pathname.slice('/api/v1/admin'.length), q, route.request().postDataJSON?.() ?? null)
      if (answer) return route.fulfill({ status: answer.status ?? 200, contentType: 'application/json', body: JSON.stringify(answer.body) })
    }
    return route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Not found' } }),
    })
  })
}

// The e2e build's fake session reads its user from localStorage (test/support/fakeSession.jsx).
export async function signInAs(page, user) {
  await page.addInitScript((u) => localStorage.setItem('teion:test-user', JSON.stringify(u)), user)
}
