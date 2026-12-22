import { domainError } from './domainErrors.js';

// Transition tables from 02 §3: TABLE[from][action] = to. Missing pair → 409.

const APPOINTMENT = {
  confirmed: { cancel: 'cancelled', reschedule: 'confirmed', complete: 'completed', no_show: 'no_show' },
  cancelled: {},
  completed: { no_show: 'no_show' }, // owner correction
  no_show: { complete: 'completed' }, // owner correction
};
const APPOINTMENT_ACTIONS = new Set(['cancel', 'reschedule', 'complete', 'no_show']);

const CLIENT_STATUS = {
  null: { apply: 'pending' },
  pending: { approve: 'approved', reject: 'rejected' },
  approved: { suspend: 'suspended' },
  suspended: { reinstate: 'approved' },
  rejected: { reopen: 'pending' },
};
const CLIENT_STATUS_ACTIONS = new Set(['apply', 'approve', 'reject', 'suspend', 'reinstate', 'reopen']);

const CLIENT_TIER = {
  new: { appointment_completed: 'returning', set_returning: 'returning' },
  // Completing another appointment for a returning client is a no-op, not an error.
  returning: { appointment_completed: 'returning', set_new: 'new' },
};
const CLIENT_TIER_ACTIONS = new Set(['appointment_completed', 'set_returning', 'set_new']);

function transition(table, actions, from, action) {
  if (!Object.hasOwn(table, String(from)) || !actions.has(action)) {
    throw new Error(`Unknown state or action: ${from} + ${action}`);
  }
  const to = table[String(from)][action];
  if (!to) throw domainError('INVALID_STATE_TRANSITION', { from, action });
  return to;
}

export const nextAppointmentStatus = (from, action) => transition(APPOINTMENT, APPOINTMENT_ACTIONS, from, action);
export const nextClientStatus = (from, action) => transition(CLIENT_STATUS, CLIENT_STATUS_ACTIONS, from, action);
export const nextClientTier = (from, action) => transition(CLIENT_TIER, CLIENT_TIER_ACTIONS, from, action);
