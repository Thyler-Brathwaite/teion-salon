import { AppError } from '../lib/errors.js';

// Business-rule errors from 04 §4. Messages are safe to show to users.
const CODES = {
  VALIDATION_FAILED: [400, 'Some of the information sent is not valid.'],
  CLIENT_NOT_APPROVED: [403, 'Your account needs to be approved before you can book.'],
  NEW_CLIENT_WINDOW_CLOSED: [403, 'New-client bookings are closed right now.'],
  CONSULTATION_REQUIRED: [403, 'This service starts with a consultation. Please book a consultation first.'],
  WEBHOOK_SIGNATURE_INVALID: [400, 'The webhook signature is not valid.'],
  NOT_FOUND: [404, 'Not found.'],
  INVALID_STATE_TRANSITION: [409, 'This record has changed. Please refresh and try again.'],
  LIMIT_REACHED: [409, 'A booking limit has been reached.'],
  SLOT_UNAVAILABLE: [409, 'That time was just booked. Please choose another time.'],
  HOLD_NOT_ACTIVE: [409, 'The hold has expired or was released. The slot may be taken; check availability.'],
  CLOSURE_CONFLICTS_WITH_APPOINTMENTS: [409, 'Appointments already fall in that time. Cancel or reschedule them first.'],
  HOLIDAY_ALREADY_CLOSED: [409, 'That holiday is already closed.'],
  SERVICE_IN_USE: [409, 'That service is still in use. Archive it instead, or wait until nothing uses it.'],
  APPLICATION_EXISTS: [409, 'An application has already been submitted.'],
  STANDBY_EXISTS: [409, 'You are already on the standby list for that service and date.'],
  VERSION_CONFLICT: [409, 'This record has changed. Please refresh and try again.'],
  REQUEST_IN_PROGRESS: [409, 'This request is still being processed. Please try again in a moment.'],
  IDEMPOTENCY_KEY_REUSED: [422, 'This request key was already used for a different request.'],
  CANCELLATION_WINDOW_CLOSED: [422, "This appointment can no longer be cancelled online. Please call us and we'll cancel it for you."],
  JOIN_LINK_OFF: [422, "This link isn't working any more. You can still send your details, and Teion will approve you."],
  BOOKING_BUSY_RETRY: [503, 'Bookings are busy right now. Please try again.'],
  STANDBY_TOO_LATE: [422, 'That date is too close to join the standby list. Please call us.'],
  DAY_CLOSED: [422, "Teion's Salon is closed that day. Choose another day."],
  SLOT_IN_PAST: [422, 'That time has already passed. Please choose another time.'],
  INSUFFICIENT_NOTICE: [422, 'That time is too soon to book online. Please call us.'],
  OUTSIDE_BOOKING_HORIZON: [422, 'That date is too far ahead to book yet.'],
  OUTSIDE_OPENING_HOURS: [422, 'That time is outside opening hours. Please choose another time.'],
  SLOT_MISALIGNED: [422, 'That start time is not available. Please choose another time.'],
  SERVICE_UNAVAILABLE: [422, 'That service is no longer available.'],
};

export function domainError(code, details) {
  const [status, message] = CODES[code];
  return new AppError(status, code, message, details);
}
