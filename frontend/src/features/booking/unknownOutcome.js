// The last Book attempt whose outcome is unknown (network failure or timeout after the retry), kept in
// sessionStorage like its key, so a reload keeps it (owner decision 2026-11-06, F5-Q).
import { UNKNOWN_BOOKING_KEY } from '../../lib/idempotency.js'

export function rememberUnknown({ serviceId, startAt, intent }) {
  sessionStorage.setItem(UNKNOWN_BOOKING_KEY, JSON.stringify({ serviceId, startAt, intent }))
}

export function readUnknown() {
  try {
    const value = JSON.parse(sessionStorage.getItem(UNKNOWN_BOOKING_KEY) ?? 'null')
    const ok = value && typeof value.serviceId === 'string' && typeof value.startAt === 'string' && typeof value.intent === 'string'
    return ok ? value : null
  } catch {
    return null
  }
}

export function clearUnknown() {
  sessionStorage.removeItem(UNKNOWN_BOOKING_KEY)
}

// The confirmed appointment that attempt made, if it went through: same service, same instant.
export function findBooked(appointments, record) {
  const at = Date.parse(record.startAt)
  return appointments.find((a) => a.status === 'confirmed' && a.service?.id === record.serviceId && Date.parse(a.startAt) === at) ?? null
}
