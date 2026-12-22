import { teionServicesFixture } from './services.js'
// Owner (admin) bodies (04 §8.2, §10; backend serializers toAdmin*), true to the booking rules (FE-RSP-11).
// "Now" in every admin test: Wed 4 Nov 2026, 10:30 AM Trinidad (UTC−4). Hours: Mon, Wed–Sat 9–5.
// Today (Wed 4 Nov): Shani 9:00–11:00 (wig, in progress), a buffer to 11:15, free 11:15–1:30,
// Ria 1:30–3:30 (colour), a buffer to 3:45, free 3:45–5:00.
// Thu 5 Nov: Keisha 10:00–10:45 (hair care) + buffer to 11:00; a hold 2:00–3:15 (until 10:52 AM today,
// beyond the 12 h notice when it was made, OD-17); closed 3:30–5:00 ("Training").
// Mon 2 Nov: Keisha 2:00–3:00 PM, still confirmed: it needs an outcome.
export const ADMIN_NOW = new Date('2026-11-04T14:30:00Z')
export const TZ = 'America/Port_of_Spain'
export const TODAY = '2026-11-04'
export const TOMORROW = '2026-11-05'

const MIN = 60_000
const H = 60 * MIN
const iso = (ms) => new Date(ms).toISOString()
// Trinidad has no daylight saving: local = UTC − 4 h
export const at = (date, hhmm) => new Date(Date.parse(`${date}T${hhmm}:00.000Z`) + 4 * 3_600_000).toISOString()

const svc = (slug, name, durationMinutes, priceCents, displayOrder, extra = {}) => ({
  id: `svc-${slug}`,
  slug,
  kind: 'service',
  name,
  description: '',
  durationMinutes,
  bufferAfterMinutes: 15,
  priceCents,
  currency: 'TTD',
  active: true,
  archivedAt: null,
  displayOrder,
  version: 1,
  ...extra,
})

export function adminServicesFixture() {
  return {
    data: [
      svc('hair-styling', 'Hair Styling', 60, 25000, 0),
      svc('wig-installation', 'Wig Installation', 120, 60000, 1),
      svc('makeup', 'Makeup', 60, 30000, 2),
      svc('hair-color', 'Hair Color', 120, 45000, 3),
      svc('hair-care', 'Hair Care', 45, 15000, 4),
      svc('hair-makeover', 'Hair Makeovers', 180, 80000, 5),
      svc('consultation', 'Consultation', 30, 0, 6, { kind: 'consultation', bufferAfterMinutes: 0 }),
      svc('old-perm', 'Old Perm', 90, 30000, 7, { active: false, archivedAt: '2026-10-20T12:00:00.000Z' }),
    ],
  }
}

// Pricing part 2 (P2-N): Teion's 24 in the admin shape, Keratin root touch-up hidden, and two archived
// old placeholders (no group, fixed prices)
export function teionAdminServicesFixture() {
  const rows = teionServicesFixture().data.map((s, i) => ({
    ...s,
    slug: s.id.slice(4),
    bufferAfterMinutes: s.kind === 'consultation' ? 10 : 15,
    active: s.id !== 'svc-keratin-root-touch-up',
    archivedAt: null,
    displayOrder: (i + 1) * 10,
    version: 3,
  }))
  const old = (slug, name, displayOrder) => ({
    ...svc(slug, name, 60, 25000, displayOrder, { active: false, archivedAt: '2026-11-21T12:00:00.000Z', version: 2 }),
    group: null,
    shortestMinutes: null,
    priceType: 'fixed',
    consultation: 'none',
    questions: [],
    extrasNote: '',
  })
  return { data: [old('hair-styling', 'Hair Styling', 0), old('makeup', 'Makeup', 2), ...rows] }
}

const serviceById = (id) => adminServicesFixture().data.find((s) => s.id === id) ?? teionServicesFixture().data.find((s) => s.id === id)

const client = (id, firstName, lastName, phone, email, extra = {}) => ({
  id,
  clerkLinked: Boolean(email),
  firstName,
  lastName,
  phone,
  email,
  status: 'approved',
  tier: 'returning',
  source: email ? 'self_signup' : 'admin_created',
  application: email ? { submittedAt: '2026-10-01T14:00:00.000Z', notes: '' } : null,
  decision: email ? { at: '2026-10-02T14:00:00.000Z', reason: '' } : null,
  joinedByLinkAt: null,
  ownerNotes: '',
  anonymizedAt: null,
  version: 1,
  createdAt: '2026-10-01T14:00:00.000Z',
  ...extra,
})

export const CLIENTS = {
  shani: client('client-shani', 'Shani', 'Persad', '+18687520000', 'shani@example.com', { tier: 'new' }),
  ria: client('client-ria', 'Ria', 'Baptiste', '+18685550123', 'ria@example.com'),
  keisha: client('client-keisha', 'Keisha', 'Mohammed', '+18685550177', 'keisha@example.com'),
  dana: client('client-dana', 'Dana', 'Ali', '+18685550190', null, { tier: 'new' }),
  tara: client('client-tara', 'Tara', 'Singh', '+18685550145', 'tara@example.com', {
    status: 'pending',
    tier: 'new',
    application: { submittedAt: '2026-11-02T13:00:00.000Z', notes: '' },
    decision: null,
  }),
}

// The admin appointment shape: the customer shape plus the owner's fields (backend toAdminAppointment).
export function adminAppointment({ id, clientKey, serviceId, startAt, status = 'confirmed', createdAt = '2026-10-28T14:00:00.000Z', ...rest }) {
  const service = serviceById(serviceId)
  const c = CLIENTS[clientKey]
  const start = Date.parse(startAt)
  const end = start + service.durationMinutes * MIN
  const local = new Date(start - 4 * H).toISOString()
  return {
    id,
    status,
    service: { id: service.id, name: service.name, durationMinutes: service.durationMinutes, priceCents: service.priceCents, currency: 'TTD', kind: service.kind },
    startAt: iso(start),
    endAt: iso(end),
    salonDate: local.slice(0, 10),
    localTime: local.slice(11, 16),
    timezone: TZ,
    canCancel: false,
    cancellableUntil: null,
    cancellation: null,
    createdAt,
    client: { id: c.id, firstName: c.firstName, lastName: c.lastName, phone: c.phone, email: c.email, tier: c.tier },
    bufferAfterMinutes: service.bufferAfterMinutes,
    blockEndAt: iso(end + service.bufferAfterMinutes * MIN),
    source: 'customer',
    createdBy: { actorType: 'client' },
    policyOverrides: [],
    ownerNotes: '',
    clientNotes: null,
    rescheduleHistory: [],
    outcome: null,
    standbyEntryId: null,
    version: 1,
    ...rest,
  }
}

export const APPTS = {
  shani: () => adminAppointment({ id: 'appt-shani', clientKey: 'shani', serviceId: 'svc-wig-installation', startAt: at(TODAY, '09:00') }),
  ria: () =>
    adminAppointment({
      id: 'appt-ria',
      clientKey: 'ria',
      serviceId: 'svc-hair-color',
      startAt: at(TODAY, '13:30'),
      source: 'admin',
      createdBy: { actorType: 'owner' },
      clientNotes: 'Same shade as last time, please.',
    }),
  keishaTomorrow: () => adminAppointment({ id: 'appt-keisha-thu', clientKey: 'keisha', serviceId: 'svc-hair-care', startAt: at(TOMORROW, '10:00') }),
  keishaMonday: () =>
    adminAppointment({ id: 'appt-keisha-mon', clientKey: 'keisha', serviceId: 'svc-hair-styling', startAt: at('2026-11-02', '14:00'), createdAt: '2026-10-20T14:00:00.000Z' }),
}

// GET /admin/appointments for a query (URLSearchParams): the day's list, or the needs-outcome list.
export function adminAppointmentsFor(params) {
  const all = [APPTS.keishaMonday(), APPTS.shani(), APPTS.ria(), APPTS.keishaTomorrow()]
  const from = params.get('from')
  const to = params.get('to')
  const status = params.get('status')
  let data = all.filter((a) => (!from || a.salonDate >= from) && (!to || a.salonDate <= to) && (!status || a.status === status))
  if ((params.get('sort') ?? 'start_desc') === 'start_desc') data = data.reverse()
  return { data, nextCursor: null }
}

export function holdFixture(overrides = {}) {
  return {
    id: 'hold-1',
    startAt: at(TOMORROW, '14:00'),
    blockEndAt: at(TOMORROW, '15:15'),
    serviceId: 'svc-hair-styling',
    status: 'active',
    expiresAt: '2026-11-04T14:52:00.000Z',
    extendedOnce: false,
    ...overrides,
  }
}

export function closureFixture(overrides = {}) {
  return {
    id: 'closure-1',
    startAt: at(TOMORROW, '15:30'),
    endAt: at(TOMORROW, '17:00'),
    publicLabel: 'Training',
    reason: 'Colour course',
    createdAt: '2026-10-25T12:00:00.000Z',
    ...overrides,
  }
}

export function closuresFor(params) {
  const from = params.get('from') ?? TODAY
  const to = params.get('to') ?? '9999-12-31'
  const c = closureFixture()
  const day = c.startAt.slice(0, 10)
  return { data: day >= from && day <= to ? [c] : [] }
}

const OPEN = [{ start: '09:00', end: '17:00' }]
export function openingHoursFixture() {
  return {
    days: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, intervals: weekday === 0 || weekday === 2 ? [] : OPEN })),
    version: 3,
  }
}

export function summaryFixture(overrides = {}) {
  return { date: TODAY, applicationsWaiting: 1, needsOutcome: 1, failedEmails: 1, activeHolds: 1, problemsUnseen: 4, holidaysToDecide: [], ...overrides }
}

export function notificationFixture(overrides = {}) {
  return {
    id: 'ntf-1',
    eventType: 'appointment.created',
    recipient: { kind: 'client', email: 'ria@example.com' },
    status: 'dead',
    attempts: 5,
    nextAttemptAt: null,
    lastError: 'rejected',
    sentAt: null,
    createdAt: '2026-11-03T14:00:00.000Z',
    ...overrides,
  }
}

export function clientsFor(params) {
  const q = (params.get('q') ?? '').toLowerCase()
  const status = params.get('status')
  const digits = q.replace(/\D/g, '')
  const data = Object.values(CLIENTS).filter(
    (c) =>
      (!status || c.status === status) &&
      (!q || `${c.firstName} ${c.lastName}`.toLowerCase().startsWith(q) || c.lastName.toLowerCase().startsWith(q) || (digits && c.phone.includes(digits))),
  )
  return { data, nextCursor: null }
}

// GET /admin/availability/day, worked out from the fixture day the way the backend's adminDayView does:
// every 15 minutes 06:00–21:45, every reason a start is blocked (past, notice 12 h, hours, overlaps).
export function adminDayFixture(date, serviceIds = 'svc-hair-styling', { now = ADMIN_NOW, lengthMinutes = null } = {}) {
  // Several services are one block (P1-I): their summed length, or Teion's, and the largest gap
  const list = (Array.isArray(serviceIds) ? serviceIds : [serviceIds]).map(serviceById)
  const service = {
    id: list[0].id,
    durationMinutes: lengthMinutes ?? list.reduce((sum, s) => sum + s.durationMinutes, 0),
    bufferAfterMinutes: Math.max(...list.map((s) => s.bufferAfterMinutes ?? 15)),
  }
  const block = (service.durationMinutes + service.bufferAfterMinutes) * MIN
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay()
  const open = weekday === 0 || weekday === 2 ? [] : [[Date.parse(at(date, '09:00')), Date.parse(at(date, '17:00'))]]
  const appts = Object.values(APPTS).map((f) => f())
  const blockers = [
    ...appts.map((a) => ({ s: Date.parse(a.startAt), e: Date.parse(a.blockEndAt), ref: { appointmentId: a.id } })),
    { s: Date.parse(holdFixture().startAt), e: Date.parse(holdFixture().blockEndAt), ref: { holdId: 'hold-1' } },
    { s: Date.parse(closureFixture().startAt), e: Date.parse(closureFixture().endAt), ref: { closureId: 'closure-1', publicLabel: 'Training' } },
  ]
  const starts = []
  for (let m = 6 * 60; m <= 21 * 60 + 45; m += 15) {
    const hhmm = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
    const s = Date.parse(at(date, hhmm))
    const blockedBy = []
    if (s <= now.getTime()) blockedBy.push({ code: 'SLOT_IN_PAST', overridable: false })
    else if (s < now.getTime() + 12 * H) blockedBy.push({ code: 'INSUFFICIENT_NOTICE', overridable: true })
    if (!open.some(([os, oe]) => os <= s && s + block <= oe)) blockedBy.push({ code: 'OUTSIDE_OPENING_HOURS', overridable: true })
    for (const b of blockers) if (s < b.e && b.s < s + block) blockedBy.push({ code: 'SLOT_UNAVAILABLE', overridable: false, ...b.ref })
    starts.push({ startAt: iso(s), localTime: hhmm, blockedBy })
  }
  return { date, timezone: TZ, service: { id: service.id, durationMinutes: service.durationMinutes, bufferAfterMinutes: service.bufferAfterMinutes }, starts }
}

// GET /admin/availability/next: the free starts on the 30-minute increment from now.
export function nextOpeningsFixture(serviceIds = 'svc-hair-styling', count = 6, { lengthMinutes = null } = {}) {
  const out = []
  for (const date of [TOMORROW, '2026-11-06', '2026-11-07']) {
    for (const s of adminDayFixture(date, serviceIds, { lengthMinutes }).starts) {
      if (s.blockedBy.length === 0 && (s.localTime.endsWith('00') || s.localTime.endsWith('30'))) out.push({ startAt: s.startAt, localTime: s.localTime, date })
      if (out.length === count) return { timezone: TZ, starts: out }
    }
  }
  return { timezone: TZ, starts: out }
}

export function auditFixture(entityId = 'appt-ria') {
  return {
    data: [
      { id: 'aud-2', at: '2026-11-01T15:00:00.000Z', actor: { type: 'owner' }, action: 'appointment.notes_updated', entityType: 'appointment', entityId, changes: { fields: ['ownerNotes'] }, requestId: 'r2' },
      { id: 'aud-1', at: '2026-10-28T14:00:00.000Z', actor: { type: 'owner' }, action: 'appointment.create', entityType: 'appointment', entityId, changes: {}, requestId: 'r1' },
    ],
    nextCursor: null,
  }
}

// ---- F7b (04 §11) ----
// Freed today: Dana's Sat 7 Nov 11:00 Hair Styling, cancelled at 9:00 AM today (beyond the 12 h notice,
// so it can be held, OD-17). Ria and Keisha wait on standby for that day and service.
export const SAT = '2026-11-07'
export const CANCELLED = {
  danaSat: () =>
    adminAppointment({
      id: 'appt-dana-sat',
      clientKey: 'dana',
      serviceId: 'svc-hair-styling',
      startAt: at(SAT, '11:00'),
      status: 'cancelled',
      cancellation: { at: '2026-11-04T13:00:00.000Z', byActorType: 'owner', reason: 'Called to cancel', late: false },
    }),
}

export function freedFixture(overrides = {}) {
  return {
    data: [
      {
        appointmentId: 'appt-dana-sat',
        service: { id: 'svc-hair-styling', name: 'Hair Styling' },
        startAt: at(SAT, '11:00'),
        endAt: at(SAT, '12:00'),
        salonDate: SAT,
        cancelledAt: '2026-11-04T13:00:00.000Z',
        stillFree: true,
        canHold: true,
        candidates: 2,
        hold: null,
        ...overrides,
      },
    ],
  }
}

export function standbyEntry({ id, clientKey, serviceId = 'svc-hair-styling', preferredDate = SAT, partOfDay = 'any', note = '', createdAt = '2026-10-30T14:00:00.000Z', ...rest }) {
  const c = CLIENTS[clientKey]
  const service = serviceById(serviceId)
  // Removed from the list at 00:00 salon time 48 h before the day (04 §8.2)
  const removeAt = new Date(Date.parse(`${preferredDate}T04:00:00.000Z`) - 48 * H).toISOString()
  return {
    id,
    serviceId,
    serviceName: service.name,
    preferredDate,
    partOfDay,
    removeAt,
    status: 'waiting',
    note,
    createdAt,
    addedBy: 'client',
    appointmentId: null,
    client: { id: c.id, firstName: c.firstName, lastName: c.lastName, phone: c.phone, status: c.status },
    ...rest,
  }
}

export const STANDBY = {
  riaSat: () => standbyEntry({ id: 'sb-ria-sat', clientKey: 'ria', partOfDay: 'morning', note: 'Any time before noon', createdAt: '2026-10-29T14:00:00.000Z' }),
  keishaSat: () => standbyEntry({ id: 'sb-keisha-sat', clientKey: 'keisha', createdAt: '2026-10-31T14:00:00.000Z' }),
  shaniFri: () => standbyEntry({ id: 'sb-shani-fri', clientKey: 'shani', serviceId: 'svc-makeup', preferredDate: '2026-11-06', partOfDay: 'afternoon' }),
}

// GET /admin/standby: waiting entries, oldest first (by day, then added)
export function standbyFor(params) {
  const serviceId = params.get('serviceId')
  const from = params.get('dateFrom')
  const to = params.get('dateTo')
  const data = [STANDBY.riaSat(), STANDBY.keishaSat(), STANDBY.shaniFri()]
    .filter((e) => (!serviceId || e.serviceId === serviceId) && (!from || e.preferredDate >= from) && (!to || e.preferredDate <= to))
    .sort((a, b) => a.preferredDate.localeCompare(b.preferredDate) || a.createdAt.localeCompare(b.createdAt))
  return { data, nextCursor: null }
}

export const candidatesFixture = () => ({ data: [STANDBY.riaSat(), STANDBY.keishaSat()] })

// GET /admin/clients/:id
export function clientDetailFixture(id, overrides = {}) {
  const c = Object.values(CLIENTS).find((x) => x.id === id)
  return c ? { client: { ...c, ...overrides }, possibleMatches: [] } : null
}

// GET /admin/clients/:id/appointments (scope upcoming|past)
export function clientHistoryFor(id, params) {
  const scope = params.get('scope') ?? 'upcoming'
  const all = [APPTS.keishaMonday(), APPTS.shani(), APPTS.ria(), APPTS.keishaTomorrow()].filter((a) => a.client.id === id)
  const now = ADMIN_NOW.getTime()
  const data = all.filter((a) => (scope === 'past' ? Date.parse(a.endAt) <= now : Date.parse(a.endAt) > now))
  return { data, nextCursor: null }
}

// GET /admin/problems: two email causes, three kinds of site problem (one seen, one back since)
export function problemsFixture(overrides = {}) {
  const email = (id, lastError, createdAt) => ({ id, eventType: 'appointment.created', recipientKind: 'client', lastError, attempts: 6, createdAt })
  return {
    emailGroups: [
      { cause: 'address', count: 14, lastAt: '2026-11-04T14:10:00.000Z', latest: [email('ntf-a1', 'permanent 422', '2026-11-04T14:10:00.000Z'), email('ntf-a2', 'permanent 422', '2026-11-03T20:00:00.000Z')] },
      { cause: 'key', count: 1, lastAt: '2026-11-03T13:00:00.000Z', latest: [email('ntf-k1', 'transient 401', '2026-11-03T13:00:00.000Z')] },
    ],
    problems: [
      { id: 'prb-1', kind: 'server_error', area: 'POST /api/v1/me/appointments', errName: 'TypeError', errCode: null, count: 37, people: 9, firstSeenAt: '2026-11-03T12:00:00.000Z', lastSeenAt: '2026-11-04T14:00:00.000Z', seenAt: null, lastRequestId: 'req-abc-123' },
      { id: 'prb-2', kind: 'unavailable', area: 'GET /api/v1/availability/day', errName: 'MongoServerSelectionError', errCode: 'SERVICE_UNAVAILABLE', count: 3, people: 2, firstSeenAt: '2026-11-04T09:00:00.000Z', lastSeenAt: '2026-11-04T12:00:00.000Z', seenAt: '2026-11-04T10:00:00.000Z', lastRequestId: 'req-def-456' },
      { id: 'prb-3', kind: 'job_failed', area: 'standby-sweep', errName: 'MongoNetworkError', errCode: null, count: 1, people: 0, firstSeenAt: '2026-11-02T08:00:00.000Z', lastSeenAt: '2026-11-02T08:00:00.000Z', seenAt: '2026-11-02T09:00:00.000Z', lastRequestId: null },
    ],
    unseen: 4,
    ...overrides,
  }
}

// ---- F7c part 1 (Schedule, Activity) ----
// Booking settings at the seed values (12 h notice, 30-minute starts, 15-minute gap, 3 months, 3 upcoming,
// 48 h / 48 h cancelling, standby leaves 48 h before, 3 entries, 20-minute holds).
export function bookingSettingsFixture(overrides = {}) {
  return {
    timezone: TZ,
    slotGranularityMinutes: 15,
    startIncrementMinutes: 30,
    minNoticeMinutes: 720,
    horizonMonths: 3,
    maxUpcomingPerClient: 3,
    defaultBufferMinutes: 15,
    cancellationPolicy: { afterBookingHours: 48, beforeAppointmentHours: 48, lateBehavior: 'block' },
    standbyRemoveBeforeHours: 48,
    maxActiveStandbyPerClient: 3,
    ownerHoldMinutes: 20,
    salonPhone: '(868) 752-3174',
    remindersEnabled: true,
    version: 2,
    ...overrides,
  }
}

// New-client windows: Mon 2 Nov – Sun 15 Nov, open, 12 of 20 places taken; Tue 1 Dec – Mon 14 Dec, off, empty.
// Salon days: opens 00:00 on the first day, closes 00:00 after the last.
export const WINDOWS = {
  now: () => ({ id: 'win-nov', opensAt: at('2026-11-02', '00:00'), closesAt: at('2026-11-16', '00:00'), maxClients: 20, clientCount: 12, active: true, note: 'November intake', version: 3 }),
  later: () => ({ id: 'win-dec', opensAt: at('2026-12-01', '00:00'), closesAt: at('2026-12-15', '00:00'), maxClients: 20, clientCount: 0, active: false, note: '', version: 1 }),
}
export const windowsFixture = () => ({ data: [WINDOWS.now(), WINDOWS.later()] })

// The Activity log: newest first, every kind of item, with the subjects B6d adds (F7C1-J).
const nameOf = (k) => ({ firstName: CLIENTS[k].firstName, lastName: CLIENTS[k].lastName })
const auditRow = (id, atIso, actorType, action, entityType, entityId, changes = {}, subject = null) => ({
  id,
  at: atIso,
  actor: { type: actorType },
  action,
  entityType,
  entityId,
  changes,
  requestId: `req-${id}`,
  subject,
})
export function activityRows() {
  return [
    auditRow('act-9', at(TODAY, '10:10'), 'owner', 'appointment.cancel', 'appointment', 'appt-dana-sat', { status: ['confirmed', 'cancelled'] }, { client: nameOf('dana'), startAt: at(SAT, '11:00'), serviceName: 'Hair Styling' }),
    auditRow('act-8', at(TODAY, '09:40'), 'owner', 'client.approve', 'client', 'client-shani', { status: ['pending', 'approved'] }, { client: nameOf('shani') }),
    auditRow('act-7', at(TODAY, '09:05'), 'owner', 'client.update', 'client', 'client-dana', { fields: ['email', 'phone'] }, { client: nameOf('dana') }),
    auditRow('act-6', at(TODAY, '08:50'), 'client', 'appointment.create', 'appointment', 'appt-keisha-thu', {}, { client: nameOf('keisha'), startAt: at(TOMORROW, '10:00'), serviceName: 'Hair Care' }),
    auditRow('act-5', at(TODAY, '08:30'), 'system', 'standby.expired', 'standby', 'sb-old', { status: ['waiting', 'expired'] }, null),
    auditRow('act-4', at('2026-11-03', '17:20'), 'owner', 'closure.create', 'closure', 'closure-1', { startAt: [null, at(TOMORROW, '15:30')], endAt: [null, at(TOMORROW, '17:00')] }, null),
    auditRow('act-3', at('2026-11-03', '16:00'), 'owner', 'openingHours.updated', 'openingHours', null, { days: ['changed'] }, null),
    auditRow('act-2', at('2026-11-03', '15:00'), 'owner', 'hold.create', 'hold', 'hold-1', { status: [null, 'active'] }, { startAt: at(TOMORROW, '14:00'), serviceName: 'Hair Styling' }),
    auditRow('act-1', at('2026-11-03', '14:00'), 'owner', 'window.create', 'new_client_window', 'win-nov', { opensAt: [null, at('2026-11-02', '00:00')], closesAt: [null, at('2026-11-16', '00:00')] }, null),
  ]
}

// GET /admin/audit for the Activity page: filters by entityType and salon days; pages of `limit`, the cursor
// being the index of the next row
export function activityFor(params) {
  const type = params.get('entityType')
  const from = params.get('from')
  const to = params.get('to')
  const limit = Number(params.get('limit') ?? 50)
  const start = Number(params.get('cursor') ?? 0)
  const day = (isoAt) => new Date(Date.parse(isoAt) - 4 * H).toISOString().slice(0, 10)
  const rows = activityRows().filter((r) => (!type || r.entityType === type) && (!from || day(r.at) >= from) && (!to || day(r.at) <= to))
  return { data: rows.slice(start, start + limit), nextCursor: start + limit < rows.length ? String(start + limit) : null }
}

// GET /admin/regulars-link's link (04 §19): on, for 30 days from ADMIN_NOW
export const regularsLinkFixture = (extra = {}) => ({ code: '0123456789abcdef0123456789abcdef', works: true, expiresAt: '2026-12-04T14:30:00.000Z', ...extra })
