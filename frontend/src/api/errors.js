// One table for every error the API (or the client itself) can produce.
// Sources: 04 §4 (codes and statuses), 10 §7 (behaviours), 12 §8 (customer wording).
import { SITE } from '../seo/site.js'

export class ApiError extends Error {
  constructor({ status, code, message = '', details, requestId, retryAfter } = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
    this.requestId = requestId
    this.retryAfter = retryAfter
  }
}

export const GENERIC_ERROR = 'Something went wrong on our side. Please try again in a minute.'

const CALL_TO_CANCEL = `This appointment can no longer be cancelled online. Please call ${SITE.phoneDisplay} and we'll cancel it for you.`
const SLOT_TAKEN = 'That time was just booked. Please pick another.'
const SIGN_IN_AGAIN = 'Please sign in again to continue.'
const NO_ACCESS = "You don't have access to this page."
const NOT_FOUND = "We couldn't find that."
const CANT_REACH = "Can't reach the booking system right now. Check your connection and try again."
const PICK_ANOTHER_TIME = 'That time is not available. Please pick another.'

// Entries: [key, status, behaviour, customer, admin]
const ROWS = [
  ['NETWORK_ERROR', 0, 'retry-same-key', CANT_REACH, CANT_REACH],
  ['TIMEOUT', 0, 'retry-same-key', CANT_REACH, CANT_REACH],
  ['VALIDATION_FAILED', 400, 'fields', 'Please check the highlighted fields.', 'Please check the highlighted fields.'],
  ['WEBHOOK_SIGNATURE_INVALID', 400, 'none', null, null],
  ['UNAUTHENTICATED', 401, 'sign-in', SIGN_IN_AGAIN, SIGN_IN_AGAIN],
  ['FORBIDDEN', 403, 'forbidden', null, NO_ACCESS],
  ['CLIENT_NOT_APPROVED', 403, 'refresh-me', 'Your account is not approved for booking yet.', null],
  [
    'NEW_CLIENT_WINDOW_CLOSED',
    403,
    'refresh-me',
    'New-client bookings are not open right now.',
    'The new-client window is closed. You can override it with a reason.',
  ],
  // Pricing part 1 (P1-F): Teion books this service after a consultation
  [
    'CONSULTATION_REQUIRED',
    403,
    'consultation',
    'This service starts with a consultation. Please book a consultation first.',
    'This service starts with a consultation.',
  ],
  ['NOT_FOUND', 404, 'not-found', NOT_FOUND, NOT_FOUND],
  ['SLOT_UNAVAILABLE', 409, 'slot-conflict', SLOT_TAKEN, SLOT_TAKEN],
  [
    'APPLICATION_EXISTS',
    409,
    'show-status',
    'You have already applied. Here is where it stands.',
    null,
  ],
  [
    'INVALID_STATE_TRANSITION',
    409,
    'refresh-item',
    'This appointment has already changed. Showing the latest.',
    'This item has already changed. Showing the latest.',
  ],
  [
    'VERSION_CONFLICT',
    409,
    'reload',
    null,
    'Changed elsewhere. Reload to see the latest.',
  ],
  ['STANDBY_EXISTS', 409, 'show-existing', "You're already on the list for that day.", null],
  [
    'CLOSURE_CONFLICTS_WITH_APPOINTMENTS',
    409,
    'list-conflicts',
    null,
    'Some appointments fall inside that closure. Resolve them first.',
  ],
  // Owner only; found when FE-API-11 began reading the server's own list (2026-12-22)
  ['HOLIDAY_ALREADY_CLOSED', 409, 'refresh-item', null, 'That holiday is already closed. Showing the latest.'],
  ['SERVICE_IN_USE', 409, 'none', null, 'That service is still in use. Archive it instead.'],
  ['REQUEST_IN_PROGRESS', 409, 'countdown', 'Still confirming your booking…', 'Still confirming…'],
  [
    'LIMIT_REACHED',
    409,
    'limit',
    "You've reached a booking limit.",
    'A limit has been reached. You may override it where allowed.',
  ],
  [
    'HOLD_NOT_ACTIVE',
    409,
    'refresh-availability',
    null,
    'The hold ended. The time may be taken; check availability.',
  ],
  ['SLOT_IN_PAST', 422, 'refresh-availability', PICK_ANOTHER_TIME, PICK_ANOTHER_TIME],
  [
    'INSUFFICIENT_NOTICE',
    422,
    'refresh-availability',
    "Bookings need a little more notice than that. For sooner, please call.",
    'That is inside the minimum notice. You can override it with a reason.',
  ],
  ['OUTSIDE_BOOKING_HORIZON', 422, 'refresh-availability', PICK_ANOTHER_TIME, PICK_ANOTHER_TIME],
  ['OUTSIDE_OPENING_HOURS', 422, 'refresh-availability', PICK_ANOTHER_TIME, PICK_ANOTHER_TIME],
  ['SLOT_MISALIGNED', 422, 'refresh-availability', PICK_ANOTHER_TIME, PICK_ANOTHER_TIME],
  [
    '422 SERVICE_UNAVAILABLE',
    422,
    'refresh-services',
    "That service isn't available online any more.",
    "That service isn't available online any more.",
  ],
  // The regulars' link (01 §3.58): the form stays, and the next press is an ordinary application
  ['JOIN_LINK_OFF', 422, 'none', "This link isn't working any more. You can still send your details, and Teion will approve you.", null],
  ['CANCELLATION_WINDOW_CLOSED', 422, 'call-to-cancel', CALL_TO_CANCEL, null],
  [
    'STANDBY_TOO_LATE',
    422,
    'none',
    'That day is less than 2 days away. Book directly or call.',
    null,
  ],
  // Follow-up D (BE-G): standby for a day a closure covers whole
  ['DAY_CLOSED', 422, 'none', "Teion's Salon is closed that day. Choose another day.", "The salon is closed all that day. Choose another day."],
  ['IDEMPOTENCY_KEY_REUSED', 422, 'new-key', GENERIC_ERROR, GENERIC_ERROR],
  ['RATE_LIMITED', 429, 'countdown', 'Too many tries. Please wait a moment and try again.', null],
  [
    'BOOKING_BUSY_RETRY',
    503,
    'retry-same-key',
    'The diary is busy. Trying again…',
    'The diary is busy. Trying again…',
  ],
  ['503 SERVICE_UNAVAILABLE', 503, 'retry-later', GENERIC_ERROR, GENERIC_ERROR],
  ['PAYLOAD_TOO_LARGE', 413, 'none', null, null],
  ['UNSUPPORTED_MEDIA_TYPE', 415, 'none', null, null],
  ['INTERNAL', 500, 'retry-later', GENERIC_ERROR, GENERIC_ERROR],
]

export const ERROR_TABLE = Object.fromEntries(
  ROWS.map(([key, status, behaviour, customer, admin]) => [key, { status, behaviour, customer, admin }]),
)

export function entryFor({ status, code } = {}) {
  return ERROR_TABLE[`${status} ${code}`] ?? ERROR_TABLE[code]
}

export function messageFor(error, audience = 'customer') {
  if (error?.message) return error.message
  const entry = entryFor(error ?? {})
  if (error?.code === 'RATE_LIMITED' && error.retryAfter) {
    return `Too many tries. Please wait ${error.retryAfter} seconds.`
  }
  return entry?.[audience] || entry?.customer || GENERIC_ERROR
}
