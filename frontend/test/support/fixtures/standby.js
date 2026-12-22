// The customer standby shape (backend toCustomerStandby, with removeAt since F5-L), at T0.
// removeAt = 00:00 Trinidad on the preferred day minus 48 h.
const T0 = '2026-11-02T12:00:00.000Z'

export function standbyFixture(overrides = {}) {
  return {
    id: 'sby-1',
    serviceId: 'svc-hair-color',
    serviceName: 'Hair Color',
    preferredDate: '2026-11-16',
    removeAt: '2026-11-14T04:00:00.000Z',
    status: 'waiting',
    note: '',
    createdAt: T0,
    ...overrides,
  }
}

// removeAt for any preferred day (Trinidad is UTC−4 all year): the day's 00:00 is 04:00Z, minus 48 h.
export function removeAtFor(preferredDate) {
  return new Date(Date.parse(`${preferredDate}T04:00:00.000Z`) - 48 * 3_600_000).toISOString()
}
