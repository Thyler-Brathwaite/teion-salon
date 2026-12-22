// The booking rules Teion may override with a reason, and the words for every refusal (F7A-I, 04 §8.1).
// Overlaps, past times, unapproved clients and unavailable services are never overridable.
import { messageFor } from '../../api/errors.js'

export const OVERRIDABLE = new Set(['INSUFFICIENT_NOTICE', 'OUTSIDE_OPENING_HOURS', 'OUTSIDE_BOOKING_HORIZON', 'NEW_CLIENT_WINDOW_CLOSED', 'LIMIT_REACHED'])

export const RULE_SENTENCE = {
  INSUFFICIENT_NOTICE: 'This is inside the minimum notice.',
  OUTSIDE_OPENING_HOURS: 'This is outside the opening hours.',
  OUTSIDE_BOOKING_HORIZON: 'This is further ahead than clients can book.',
  NEW_CLIENT_WINDOW_CLOSED: 'New-client bookings are closed right now.',
  LIMIT_REACHED: 'This client has reached a booking limit.',
}

// Refusals about the time: the time is cleared and the When step shows the words
export const TIME_CODES = new Set(['SLOT_UNAVAILABLE', 'SLOT_IN_PAST', 'SLOT_MISALIGNED', 'HOLD_NOT_ACTIVE'])

const ADMIN_WORDS = {
  SLOT_UNAVAILABLE: 'That time was just taken.',
  HOLD_NOT_ACTIVE: 'The hold ran out. The time may have been taken.',
  CLIENT_NOT_APPROVED: "This client isn't approved for booking yet. Approve them first.",
}

export function refusalText(error) {
  return ADMIN_WORDS[error?.code] ?? messageFor(error, 'admin')
}

// The day view's reasons, two words each (F7A-H). A start blocked by anything Teion can't override is
// disabled and named by that; one blocked only by overridable rules can be chosen, "needs a reason".
const WORDS = {
  SLOT_IN_PAST: 'Past',
  INSUFFICIENT_NOTICE: 'Too soon',
  OUTSIDE_BOOKING_HORIZON: 'Too far ahead',
  OUTSIDE_OPENING_HOURS: 'Outside hours',
}
const wordOf = (b) => {
  if (b.code === 'SLOT_UNAVAILABLE') return b.holdId ? 'Held' : b.closureId ? 'Closed' : 'Booked'
  return WORDS[b.code] ?? 'Unavailable'
}

export function startReason(blockedBy) {
  if (!blockedBy?.length) return { text: null, selectable: true, overridden: false }
  const hard = blockedBy.find((b) => !b.overridable)
  if (hard) return { text: wordOf(hard), selectable: false, overridden: false }
  const words = [...new Set(blockedBy.map(wordOf))].join(', ')
  return { text: `${words} · needs a reason`, selectable: true, overridden: true }
}
