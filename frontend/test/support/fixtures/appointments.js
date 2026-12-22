// The customer appointment shape (04 §8.2, backend toCustomerAppointment), at T0.
// cancellableUntil = min(createdAt + 48 h, startAt − 48 h), as the policy says (FE-RSP-11).
const H = 3_600_000
const T0 = '2026-11-02T12:00:00.000Z'

export function appointmentFixture(overrides = {}) {
  const service = {
    id: 'svc-hair-styling',
    name: 'Hair Styling',
    durationMinutes: 60,
    priceCents: 25000,
    currency: 'TTD',
    kind: 'service',
    ...overrides.service,
  }
  const startAt = overrides.startAt ?? '2026-11-12T15:00:00.000Z'
  const createdAt = overrides.createdAt ?? T0
  const until = Math.min(Date.parse(createdAt) + 48 * H, Date.parse(startAt) - 48 * H)
  const canCancel = overrides.canCancel ?? until > Date.parse(T0)
  return {
    id: 'appt-1',
    status: 'confirmed',
    notes: null,
    salonDate: new Date(Date.parse(startAt) - 4 * H).toISOString().slice(0, 10),
    localTime: new Date(Date.parse(startAt) - 4 * H).toISOString().slice(11, 16),
    timezone: 'America/Port_of_Spain',
    cancellation: null,
    ...overrides,
    service,
    startAt,
    endAt: new Date(Date.parse(startAt) + service.durationMinutes * 60_000).toISOString(),
    createdAt,
    canCancel,
    cancellableUntil: canCancel ? new Date(until).toISOString() : null,
  }
}

// Sat 21 Nov, 9:00 AM; booked Sat 31 Oct, 8:00 AM, so its online window closed at T0 (min(created + 48 h, start − 48 h) = T0).
export function wigFixture(overrides = {}) {
  return appointmentFixture({
    id: 'appt-2',
    startAt: '2026-11-21T13:00:00.000Z',
    createdAt: '2026-10-31T12:00:00.000Z',
    ...overrides,
    service: { id: 'svc-wig-installation', name: 'Wig Installation', durationMinutes: 120, priceCents: 60000, ...overrides.service },
  })
}

// A page of completed appointments one day apart, descending from Sun 1 Nov 10:00 AM (ids past-{i}).
export function pastPage(count, { startIndex = 0, nextCursor = null } = {}) {
  const data = Array.from({ length: count }, (_, k) => {
    const i = startIndex + k
    const startAt = new Date(Date.parse('2026-11-01T14:00:00.000Z') - i * 86_400_000).toISOString()
    const createdAt = new Date(Date.parse(startAt) - 10 * 86_400_000).toISOString()
    return appointmentFixture({ id: `past-${i}`, status: 'completed', startAt, createdAt, canCancel: false })
  })
  return { data, nextCursor }
}

// Pricing part 1 (P1-L): appointments in the new shape. A sew-in with its bundles; a consultation
// for two groups in one visit; and a visit Teion booked with two services (Sat 14 Nov 9:00–2:00).
const SEW_IN = { id: 'svc-sew-in-leave-out', name: 'Sew-in with leave-out', durationMinutes: 120, priceCents: 70000, currency: 'TTD', kind: 'service', group: 'extensions', priceType: 'from', shortestMinutes: null }
const COLOUR = { id: 'svc-colour-short', name: 'Short hair colour', durationMinutes: 180, priceCents: 42000, currency: 'TTD', kind: 'service', group: 'colour', priceType: 'from', shortestMinutes: 120 }
const CONSULT = { id: 'svc-consultation', name: 'Consultation', durationMinutes: 20, priceCents: 15000, currency: 'TTD', kind: 'consultation', group: null, priceType: 'fixed', shortestMinutes: null }

export function sewInFixture(overrides = {}) {
  const a = appointmentFixture({ id: 'appt-sew', ...overrides, service: SEW_IN })
  return { ...a, services: [SEW_IN], hair: { bundles: 4 }, consultFor: null }
}

export function consultForFixture(consultFor = { groups: ['extensions', 'colour'], oneVisit: 'yes', serviceId: null }, overrides = {}) {
  const a = appointmentFixture({ id: 'appt-consult', ...overrides, service: CONSULT })
  return { ...a, services: [CONSULT], hair: null, consultFor }
}

export function combinedFixture(overrides = {}) {
  const startAt = '2026-11-14T13:00:00.000Z'
  const a = appointmentFixture({ id: 'appt-combined', startAt, ...overrides, service: SEW_IN })
  return { ...a, endAt: new Date(Date.parse(startAt) + 300 * 60_000).toISOString(), services: [SEW_IN, COLOUR], hair: null, consultFor: null }
}
