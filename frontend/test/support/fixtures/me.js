// GET /me body (04 §8.2; backend getMe + toCustomerClient + eligibilityOf).
export function meFixture({ isOwner = false } = {}) {
  return {
    user: { id: 'user_ret', email: 'ret@example.com', isOwner },
    client: {
      id: 'client_ret',
      firstName: 'Rhea',
      lastName: 'Returning',
      phone: '+18685550101',
      status: 'approved',
      tier: 'returning',
      application: null,
    },
    eligibility: { canBook: true, reason: null, nextWindowOpensAt: null, upcomingCount: 0, maxUpcoming: 3 },
  }
}

const CLIENT = {
  id: 'client_new',
  firstName: 'Shani',
  lastName: 'Persad',
  phone: '+18687520000',
  status: 'approved',
  tier: 'new',
  // Friday 30 October, 10 AM Trinidad time
  application: { submittedAt: '2026-10-30T14:00:00Z' },
}
const ELIG = { canBook: false, reason: null, nextWindowOpensAt: null, upcomingCount: 0, maxUpcoming: 3 }

// What the server answers for each eligibility state (backend/src/domain/eligibility.js).
const STATES = {
  none: { client: null, eligibility: { reason: 'NO_APPLICATION' } },
  pending: { client: { status: 'pending' }, eligibility: { reason: 'PENDING' } },
  rejected: { client: { status: 'rejected' }, eligibility: { reason: 'REJECTED' } },
  suspended: { client: { status: 'suspended' }, eligibility: { reason: 'SUSPENDED' } },
  windowOpen: { client: {}, eligibility: { canBook: true } },
  windowClosed: { client: {}, eligibility: { reason: 'NEW_CLIENT_WINDOW_CLOSED', nextWindowOpensAt: '2026-11-09T13:00:00Z' } },
  windowUnset: { client: {}, eligibility: { reason: 'NEW_CLIENT_WINDOW_CLOSED' } },
  limitUpcoming: { client: { tier: 'returning' }, eligibility: { reason: 'LIMIT_REACHED', upcomingCount: 3 } },
  periodFull: { client: {}, eligibility: { reason: 'LIMIT_REACHED', upcomingCount: 0 } },
  returning: { client: { tier: 'returning' }, eligibility: { canBook: true, upcomingCount: 1 } },
}

// meAs('pending', { client: { decisionReason: 'x' } }): one state, with optional extra fields merged in.
export function meAs(state, overrides = {}) {
  const s = STATES[state]
  if (!s) throw new Error(`meAs: unknown state ${state}`)
  const client = s.client === null && !overrides.client ? null : { ...CLIENT, ...s.client, ...overrides.client }
  return {
    user: { id: 'user_new', email: 'shani@example.com', isOwner: false, ...overrides.user },
    client,
    eligibility: { ...ELIG, ...s.eligibility, ...overrides.eligibility },
  }
}
