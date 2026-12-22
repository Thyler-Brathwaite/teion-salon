import { overlaps } from './claims.js';
import { domainError } from './domainErrors.js';
import { OVERRIDABLE_RULES } from './bookingRules.js';
import { openingIntervals } from './openingHours.js';
import { addDays, gridInstants, horizonEnd, salonDateOf, toInstant, toSalonLocal } from './time.js';

// Advisory availability (04 §2). Pure: the caller passes the reservations
// (confirmed appointments and owner holds) and closures that touch the period.
// The booking transaction always revalidates.

const MINUTE = 60_000;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

function assertBookable(service) {
  if (!service.active || service.archivedAt) throw domainError('SERVICE_UNAVAILABLE');
}

// Starts on the step grid whose whole block (service + buffer) fits one interval.
function fittingStarts(intervals, blockMs, stepMinutes) {
  return intervals.flatMap((interval) =>
    gridInstants(interval.startAt, interval.endAt, stepMinutes).filter((s) => s.getTime() + blockMs <= interval.endAt.getTime()),
  );
}

function offeredStarts({ date, service, settings, weeklyHours, reservations, closures, now, audience }) {
  const zone = settings.timezone;
  const step = audience === 'admin' ? settings.slotGranularityMinutes : settings.startIncrementMinutes;
  const blockMs = (service.durationMinutes + service.bufferAfterMinutes) * MINUTE;
  const earliest = now.getTime() + settings.minNoticeMinutes * MINUTE;
  const end = horizonEnd(now, zone, settings.horizonMonths);
  // Holds expire lazily: one past its expiresAt no longer blocks anything.
  const blocking = [...reservations.filter((r) => !r.expiresAt || r.expiresAt > now), ...closures];

  return fittingStarts(openingIntervals(date, weeklyHours, zone), blockMs, step).filter((startAt) => {
    if (startAt <= now || startAt.getTime() < earliest || startAt >= end) return false;
    const candidate = { startAt, endAt: new Date(startAt.getTime() + blockMs) };
    return !blocking.some((r) => overlaps(candidate, r));
  });
}

export function dayAvailability({ date, service, settings, weeklyHours, reservations = [], closures = [], now, audience = 'customer' }) {
  assertBookable(service);
  const starts = offeredStarts({ date, service, settings, weeklyHours, reservations, closures, now, audience });
  return {
    date,
    timezone: settings.timezone,
    startTimes: starts.map((startAt) => ({ startAt, localTime: toSalonLocal(startAt, settings.timezone).localTime })),
  };
}

function coveredByClosures(interval, closures) {
  let cursor = interval.startAt;
  for (const c of [...closures].sort((a, b) => a.startAt - b.startAt)) {
    if (c.startAt <= cursor && c.endAt > cursor) cursor = c.endAt;
  }
  return cursor >= interval.endAt;
}

const invalidMonth = (message) => domainError('VALIDATION_FAILED', { fields: [{ location: 'query', path: 'month', message }] });

// Day states: past | outside_window | closed | full | limited | available.
// limited = 60 % or fewer of the day's start times remain (pinned in AVL-08).
export function monthAvailability({ month, service, settings, weeklyHours, reservations = [], closures = [], now }) {
  assertBookable(service);
  if (!MONTH.test(month)) throw invalidMonth('Use the format YYYY-MM');
  const zone = settings.timezone;
  const today = salonDateOf(now, zone);
  const lastDay = salonDateOf(new Date(horizonEnd(now, zone, settings.horizonMonths).getTime() - 1), zone);
  if (month < today.slice(0, 7) || month > lastDay.slice(0, 7)) throw invalidMonth('Month is outside the booking window');

  const blockMs = (service.durationMinutes + service.bufferAfterMinutes) * MINUTE;
  const days = [];
  for (let date = `${month}-01`; date.startsWith(month); date = addDays(date, 1)) {
    days.push({ date, state: dayState(date) });
  }
  return { month, timezone: zone, days };

  function dayState(date) {
    if (date < today) return 'past';
    if (date > lastDay) return 'outside_window';
    const intervals = openingIntervals(date, weeklyHours, zone);
    if (intervals.every((i) => coveredByClosures(i, closures))) return 'closed';
    const baseline = fittingStarts(intervals, blockMs, settings.startIncrementMinutes).length;
    const remaining = offeredStarts({ date, service, settings, weeklyHours, reservations, closures, now, audience: 'customer' }).length;
    if (remaining === 0) return 'full';
    return remaining * 5 <= baseline * 3 ? 'limited' : 'available';
  }
}

// The owner's day view (B6B-E, ADM-10): every G-step start from 06:00 to 21:45 salon time, each with every
// reason it is blocked, in the booking rules' own codes. Client rules (the new-client window, the booking cap)
// aren't shown: no client is chosen yet, and the booking transaction checks them anyway. An inactive or archived
// service can still be viewed. Pure: the caller passes the appointments, holds and closures touching the day.
export const ADMIN_DAY_FIRST = '06:00';
export const ADMIN_DAY_LAST = '21:45';

export function adminDayView({ date, service, settings, weeklyHours, appointments = [], holds = [], closures = [], now }) {
  const zone = settings.timezone;
  const step = settings.slotGranularityMinutes;
  const blockMs = (service.durationMinutes + service.bufferAfterMinutes) * MINUTE;
  const earliest = now.getTime() + settings.minNoticeMinutes * MINUTE;
  const horizon = horizonEnd(now, zone, settings.horizonMonths);
  const intervals = openingIntervals(date, weeklyHours, zone);
  const first = toInstant(date, ADMIN_DAY_FIRST, zone);
  const last = toInstant(date, ADMIN_DAY_LAST, zone);
  const rule = (code) => ({ code, overridable: OVERRIDABLE_RULES.has(code) });

  // Everything that holds time, by start; holds past their expiry block nothing (they expire lazily)
  const blockers = [
    ...appointments.map((a) => ({ startAt: a.startAt, endAt: a.blockEndAt, ref: { appointmentId: String(a._id) } })),
    ...holds.filter((h) => !h.expiresAt || h.expiresAt > now).map((h) => ({ startAt: h.startAt, endAt: h.blockEndAt, ref: { holdId: String(h._id) } })),
    ...closures.map((c) => ({ startAt: c.startAt, endAt: c.endAt, ref: { closureId: String(c._id), publicLabel: c.publicLabel ?? '' } })),
  ].sort((a, b) => a.startAt - b.startAt);

  const starts = gridInstants(first, new Date(last.getTime() + step * MINUTE), step).map((startAt) => {
    const candidate = { startAt, endAt: new Date(startAt.getTime() + blockMs) };
    const blockedBy = [];
    const past = startAt <= now;
    if (past) blockedBy.push(rule('SLOT_IN_PAST'));
    else if (startAt.getTime() < earliest) blockedBy.push(rule('INSUFFICIENT_NOTICE'));
    if (startAt >= horizon) blockedBy.push(rule('OUTSIDE_BOOKING_HORIZON'));
    if (!intervals.some((i) => i.startAt <= startAt && candidate.endAt <= i.endAt)) blockedBy.push(rule('OUTSIDE_OPENING_HOURS'));
    for (const b of blockers) if (overlaps(candidate, b)) blockedBy.push({ ...rule('SLOT_UNAVAILABLE'), ...b.ref });
    return { startAt, localTime: toSalonLocal(startAt, zone).localTime, blockedBy };
  });
  return { date, timezone: zone, starts };
}
