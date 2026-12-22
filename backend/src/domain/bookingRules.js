import { domainError } from './domainErrors.js';
import { openingIntervals } from './openingHours.js';
import { consultationRefusal } from './serviceGroups.js';
import { horizonEnd, isAligned, salonDateOf } from './time.js';

const MINUTE = 60_000;
const MAX_REASON_LENGTH = 300;

// Policy rules the owner may override with a reason (CLAUDE.md). Past time and
// slot conflicts are never overridable, nor is anything else.
export const OVERRIDABLE_RULES = new Set([
  'NEW_CLIENT_WINDOW_CLOSED',
  'INSUFFICIENT_NOTICE',
  'OUTSIDE_BOOKING_HORIZON',
  'OUTSIDE_OPENING_HOURS',
  'LIMIT_REACHED',
]);

const invalidOverride = (index, message) =>
  domainError('VALIDATION_FAILED', { fields: [{ location: 'body', path: `overrides.${index}`, message }] });

function checkOverrides(actor, kind, overrides) {
  if (overrides.length > 0 && actor !== 'owner') throw invalidOverride(0, 'Only the owner can override booking rules');
  if (overrides.length > 0 && kind === 'hold') throw invalidOverride(0, 'A hold cannot override booking rules');
  const seen = new Set();
  overrides.forEach(({ rule, reason }, index) => {
    if (!OVERRIDABLE_RULES.has(rule)) throw invalidOverride(index, 'This rule cannot be overridden');
    if (seen.has(rule)) throw invalidOverride(index, 'Each rule can be overridden once');
    if (typeof reason !== 'string' || reason.trim() === '' || reason.length > MAX_REASON_LENGTH) {
      throw invalidOverride(index, `A reason of 1–${MAX_REASON_LENGTH} characters is required`);
    }
    seen.add(rule);
  });
}

// Rules 3–10 of 04 §3, in order; the first failure wins. Rule 11 (claims) runs
// in the booking transaction. Inputs are facts the caller has already read.
// kind 'reschedule' moves an existing appointment (its snapshot is the service),
// so it skips rules 3, 4 and 10; kind 'hold' skips rules 3, 7 and 10 (OD-17 B: a hold may start
// within the minimum notice). noticeWaived skips rule 7 for an owner booking converting its active
// hold at the same start, which the caller checks.
export function evaluateBookingRules({
  kind = 'booking',
  now,
  settings,
  weeklyHours,
  actor,
  client,
  newClientWindow,
  service,
  startAt,
  upcomingCount,
  overrides = [],
  noticeWaived = false,
}) {
  checkOverrides(actor, kind, overrides);
  const applied = [];
  const policy = (failed, code, details) => {
    if (!failed) return;
    const override = overrides.find((o) => o.rule === code);
    if (!override) throw domainError(code, details);
    applied.push(override);
  };

  const zone = settings.timezone;
  const endAt = new Date(startAt.getTime() + service.durationMinutes * MINUTE);
  const blockEndAt = new Date(endAt.getTime() + service.bufferAfterMinutes * MINUTE);
  const salonDate = salonDateOf(startAt, zone);

  // 3. Eligibility
  if (kind === 'booking') {
    if (client.status !== 'approved') throw domainError('CLIENT_NOT_APPROVED', { status: client.status });
    policy(client.tier === 'new' && !newClientWindow?.open, 'NEW_CLIENT_WINDOW_CLOSED', {
      nextWindowOpensAt: newClientWindow?.nextWindowOpensAt ?? null,
    });
  }
  // The 20-client cap counts online bookings only: the owner never takes or
  // needs a place, and a customer can't get past it (not a policy override).
  const takesWindowPlace = kind === 'booking' && actor !== 'owner' && client.tier === 'new' && Boolean(newClientWindow?.open);
  if (takesWindowPlace && !newClientWindow.hasPlace) throw domainError('LIMIT_REACHED', { limit: 'new_client_window' });

  // 4. Service
  if (kind !== 'reschedule' && (!service.active || service.archivedAt)) throw domainError('SERVICE_UNAVAILABLE');

  // 4b. A service Teion books after a consultation (P1-F): clients only, never overridable
  if (kind === 'booking' && actor !== 'owner') {
    const refusal = consultationRefusal({ service, salonPhone: settings.salonPhone });
    if (refusal) throw refusal;
  }

  // 5. Alignment: customers on the start increment, the owner on any G boundary
  const step = actor === 'owner' ? settings.slotGranularityMinutes : settings.startIncrementMinutes;
  if (!isAligned(startAt, settings.slotGranularityMinutes) || !isAligned(startAt, step)) throw domainError('SLOT_MISALIGNED');

  // 6–8. Time
  if (startAt <= now) throw domainError('SLOT_IN_PAST');
  const noticeApplies = kind !== 'hold' && !noticeWaived;
  policy(noticeApplies && startAt.getTime() < now.getTime() + settings.minNoticeMinutes * MINUTE, 'INSUFFICIENT_NOTICE');
  policy(startAt >= horizonEnd(now, zone, settings.horizonMonths), 'OUTSIDE_BOOKING_HORIZON');

  // 9. The whole block, buffer included, inside one opening interval (OD-1)
  const fits = openingIntervals(salonDate, weeklyHours, zone).some((i) => i.startAt <= startAt && blockEndAt <= i.endAt);
  policy(!fits, 'OUTSIDE_OPENING_HOURS');

  // 10. Upcoming-booking cap
  if (kind === 'booking') {
    policy(upcomingCount >= settings.maxUpcomingPerClient, 'LIMIT_REACHED', { limit: 'max_upcoming' });
  }

  return { startAt, endAt, blockEndAt, salonDate, policyOverrides: applied, takesWindowPlace };
}
