import { combine } from './serviceGroups.js';
import { adminDayView, dayAvailability, monthAvailability } from './availabilityService.js';
import { domainError } from './domainErrors.js';
import { addDays, salonDateOf, startOfSalonDay } from './time.js';

// Next openings look at most this many salon days ahead (B6B-M)
export const NEXT_OPENINGS_DAYS = 14;

// Reads what the pure B2 availability functions need. The day view is never
// cached (07 CH-7); the month view is cached per instance for cacheMs and
// invalidated by the booking service after every committed write (onWrite).

const UNKNOWN_SERVICE = { active: false };

const nextMonth = (month) => {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};

export function createAvailabilityQueries({ repos, clock, cacheMs = 30_000 }) {
  const db = repos.booking;
  const monthCache = new Map(); // `${serviceId}:${month}` -> { at, value }

  async function inputs(serviceId, from, to) {
    const { settings, weeklyHours } = await db.loadContext();
    const service = (await db.findService(serviceId)) ?? UNKNOWN_SERVICE;
    const { reservations, closures } = await db.reservationsBetween(from(settings.timezone), to(settings.timezone));
    return { settings, weeklyHours, service, reservations, closures };
  }

  async function day({ serviceId, date, audience = 'customer' }) {
    const now = clock.now();
    const facts = await inputs(serviceId, (zone) => startOfSalonDay(date, zone), (zone) => startOfSalonDay(addDays(date, 1), zone));
    return dayAvailability({ date, ...facts, now, audience });
  }

  // month is YYYY-MM (the route checks the format)
  async function month({ serviceId, month: m }) {
    const now = clock.now();
    const key = `${serviceId}:${m}`;
    const cached = monthCache.get(key);
    if (cached && now.getTime() - cached.at < cacheMs) return cached.value;

    const facts = await inputs(serviceId, (zone) => startOfSalonDay(`${m}-01`, zone), (zone) => startOfSalonDay(`${nextMonth(m)}-01`, zone));
    const value = monthAvailability({ month: m, ...facts, now });
    monthCache.set(key, { at: now.getTime(), value });
    return value;
  }

  // salonDates: the days a write touched (old and new on a reschedule; first and
  // last on a closure). Every month from the earliest to the latest is dropped.
  // Without dates, the whole cache is dropped.
  function invalidate({ salonDates } = {}) {
    const dates = (salonDates ?? []).filter(Boolean).sort();
    if (!dates.length) return monthCache.clear();
    const months = new Set();
    for (let m = dates[0].slice(0, 7); m <= dates.at(-1).slice(0, 7); m = nextMonth(m)) months.add(m);
    for (const key of monthCache.keys()) if (months.has(key.slice(key.indexOf(':') + 1))) monthCache.delete(key);
  }

  // The owner's views (B6B-E, B6B-M): never cached; any service that exists, archived included
  async function ownerFacts(serviceIds, fromDate, days, lengthMinutes = null) {
    const { settings, weeklyHours } = await db.loadContext();
    const services = [];
    for (const id of serviceIds) {
      const found = await db.findService(id);
      if (!found) throw domainError('NOT_FOUND');
      services.push(found);
    }
    // Several services and a set length are one block (P1-I); archived services still answer here
    const service = { ...services[0], ...combine(services, lengthMinutes) };
    const zone = settings.timezone;
    const blockers = await db.blockersBetween(startOfSalonDay(fromDate, zone), startOfSalonDay(addDays(fromDate, days), zone));
    return { settings, weeklyHours, service, ...blockers };
  }

  async function adminDay({ serviceId, serviceIds = [serviceId], lengthMinutes = null, date }) {
    const facts = await ownerFacts(serviceIds, date, 1, lengthMinutes);
    return { ...adminDayView({ date, ...facts, now: clock.now() }), service: facts.service };
  }

  // The soonest free starts on the salon's start increment (the customer grid), from `from` (default now) over
  // at most NEXT_OPENINGS_DAYS salon days, at most `count`, in time order
  async function nextOpenings({ serviceId, serviceIds = [serviceId], lengthMinutes = null, from, count }) {
    const now = clock.now();
    const start = from && from > now ? from : now;
    const { settings } = await db.loadContext();
    const firstDate = salonDateOf(start, settings.timezone);
    const facts = await ownerFacts(serviceIds, firstDate, NEXT_OPENINGS_DAYS, lengthMinutes);
    const stepMs = settings.startIncrementMinutes * 60_000;
    const found = [];
    for (let i = 0; i < NEXT_OPENINGS_DAYS && found.length < count; i += 1) {
      const date = addDays(firstDate, i);
      for (const s of adminDayView({ date, ...facts, now }).starts) {
        if (found.length >= count) break;
        if (s.startAt < start || s.blockedBy.length || s.startAt.getTime() % stepMs !== 0) continue;
        found.push({ startAt: s.startAt, localTime: s.localTime, date });
      }
    }
    return { timezone: settings.timezone, starts: found };
  }

  return { day, month, invalidate, adminDay, nextOpenings };
}
