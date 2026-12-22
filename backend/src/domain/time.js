import { DateTime } from 'luxon';

// Instants are JS Dates (UTC). Salon-local dates ('YYYY-MM-DD') and wall times
// ('HH:mm') are only ever converted through the IANA zone, never a fixed offset.

const MINUTE = 60_000;

const local = (instant, zone) => DateTime.fromJSDate(instant, { zone });

// A wall time that falls in a DST gap moves forward; an ambiguous one (fall-back)
// resolves to the earlier instant. Callers that list starts step through real
// instants with gridInstants, so both halves of a repeated hour are still offered.
export function toInstant(salonDate, localTime, zone) {
  const dt = DateTime.fromISO(`${salonDate}T${localTime}`, { zone });
  // Luxon picks between the two readings of a repeated hour by today's offset,
  // so choose the earlier one explicitly; the result must not depend on today.
  const readings = dt.getPossibleOffsets();
  return (readings.length > 1 ? DateTime.min(...readings) : dt).toJSDate();
}

export function toSalonLocal(instant, zone) {
  const dt = local(instant, zone);
  return { salonDate: dt.toISODate(), localTime: dt.toFormat('HH:mm') };
}

export const salonDateOf = (instant, zone) => local(instant, zone).toISODate();

export const startOfSalonDay = (salonDate, zone) => DateTime.fromISO(salonDate, { zone }).toJSDate();

export const addDays = (salonDate, days) => DateTime.fromISO(salonDate, { zone: 'utc' }).plus({ days }).toISODate();

// The salon days [startAt, endAt) covers from 00:00 to 24:00 (follow-up D), as ISO dates
export function wholeSalonDays(startAt, endAt, zone) {
  const days = [];
  for (let day = salonDateOf(startAt, zone); startOfSalonDay(day, zone) < endAt; day = addDays(day, 1)) {
    if (startOfSalonDay(day, zone) >= startAt && startOfSalonDay(addDays(day, 1), zone) <= endAt) days.push(day);
  }
  return days;
}

// 0 = Sunday … 6 = Saturday
export const weekdayOf = (salonDate) => DateTime.fromISO(salonDate, { zone: 'utc' }).weekday % 7;

// Bookings may start up to the end of the salon-local date `months` ahead
// (month-end clamped: Nov 30 + 3 months = Feb 28). Returns the exclusive end.
export function horizonEnd(now, zone, months) {
  return local(now, zone).startOf('day').plus({ months }).plus({ days: 1 }).toJSDate();
}

export const isAligned = (instant, minutes) => instant.getTime() % (minutes * MINUTE) === 0;

// Instants on the epoch grid of `stepMinutes` with from ≤ t < to.
export function gridInstants(from, to, stepMinutes) {
  const step = stepMinutes * MINUTE;
  const out = [];
  for (let t = Math.ceil(from.getTime() / step) * step; t < to.getTime(); t += step) out.push(new Date(t));
  return out;
}
