import { domainError } from './domainErrors.js';
import { gridInstants, isAligned } from './time.js';

// Reservations are half-open [startAt, endAt): touching ends don't conflict (07 §3.1).
export const overlaps = (a, b) => a.startAt < b.endAt && b.startAt < a.endAt;

// The one function that turns a reservation into slotClaims keys (07 §3.2, O1).
// Two aligned reservations overlap exactly when their key sets intersect.
export function claimKeys(startAt, endAt, granularityMinutes = 15) {
  if (!(startAt < endAt)) throw new Error('claimKeys needs startAt < endAt');
  if (!isAligned(startAt, granularityMinutes) || !isAligned(endAt, granularityMinutes)) throw domainError('SLOT_MISALIGNED');
  return gridInstants(startAt, endAt, granularityMinutes);
}
