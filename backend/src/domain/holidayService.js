import { domainError } from './domainErrors.js';
import { fixedHolidayOn, fixedHolidaysBetween } from './publicHolidays.js';
import { auditRow } from './records.js';
import { addDays, horizonEnd, salonDateOf, startOfSalonDay } from './time.js';

// Public holidays closed automatically (public holidays design, 01 §3.50). The fixed-date holidays from today
// to the booking horizon + 31 days become whole-day closures, added through BookingService as the system.
// A day is left alone when Teion keeps it open or has a closure on it; a day with bookings waits for him
// (Today › Needs you) and stays bookable until he decides (OD-36).
export const HOLIDAY_REASON = 'Public holiday, added automatically';
const LOOK_AHEAD_DAYS = 31;
// Refusals that mean "not now" for one date: another server closed it, a booking or a hold is in the way
const SKIP = new Set(['HOLIDAY_ALREADY_CLOSED', 'CLOSURE_CONFLICTS_WITH_APPOINTMENTS', 'SLOT_UNAVAILABLE']);
const SYSTEM = { type: 'system' };

export function createHolidayService({ repos, clock, booking }) {
  // { close: [{ date, name }], ask: [{ date, name, appointmentCount }] }, oldest first
  async function plan() {
    const now = clock.now();
    const { settings } = await repos.booking.loadContext();
    const zone = settings.timezone;
    const today = salonDateOf(now, zone);
    const last = addDays(salonDateOf(horizonEnd(now, zone, settings.horizonMonths), zone), LOOK_AHEAD_DAYS);
    const holidays = fixedHolidaysBetween(today, last);
    if (!holidays.length) return { close: [], ask: [] };

    const kept = new Set(settings.holidaysKeptOpen ?? []);
    const from = startOfSalonDay(holidays[0].date, zone);
    const to = startOfSalonDay(addDays(holidays.at(-1).date, 1), zone);
    const [closures, appointments] = await Promise.all([
      repos.adminReads.closuresBetween({ from, to, limit: 1000 }),
      repos.booking.overlappingAppointments(from, to),
    ]);

    const close = [];
    const ask = [];
    for (const h of holidays) {
      if (kept.has(h.date)) continue;
      const dayStart = startOfSalonDay(h.date, zone);
      const dayEnd = startOfSalonDay(addDays(h.date, 1), zone);
      if (closures.some((c) => c.startAt < dayEnd && c.endAt > dayStart)) continue;
      const appointmentCount = appointments.filter((a) => a.startAt >= dayStart && a.startAt < dayEnd).length;
      if (appointmentCount) ask.push({ ...h, appointmentCount });
      else close.push(h);
    }
    return { close, ask };
  }

  // The job: closes what plan() says to close. A date refused for a reason in SKIP is retried next run.
  async function ensureClosures() {
    const { close } = await plan();
    const { settings } = await repos.booking.loadContext();
    const closed = [];
    const skipped = [];
    for (const { date, name } of close) {
      try {
        await booking.createClosure({
          actor: SYSTEM,
          startAt: startOfSalonDay(date, settings.timezone),
          endAt: startOfSalonDay(addDays(date, 1), settings.timezone),
          publicLabel: name,
          reason: HOLIDAY_REASON,
          holidayKey: date,
          idempotency: { complete: async () => {} },
          requestId: null,
          respond: (r) => r,
        });
        closed.push(date);
      } catch (err) {
        if (!SKIP.has(err?.code)) throw err;
        skipped.push(date);
      }
    }
    return { closed, skipped };
  }

  // Today › Needs you: "Keep open". The job never closes the date afterwards; repeating it changes nothing.
  async function keepOpen({ actor, date, requestId }) {
    const now = clock.now();
    const { settings } = await repos.booking.loadContext();
    const invalid = (message) => domainError('VALIDATION_FAILED', { fields: [{ location: 'params', path: 'date', message }] });
    if (!fixedHolidayOn(date)) throw invalid('must be a fixed public holiday');
    if (date < salonDateOf(now, settings.timezone)) throw invalid('must be today or later');
    await repos.booking.transaction(async (session) => {
      await repos.booking.addHolidaysKeptOpen([date], session);
      await repos.booking.insertAudit(
        auditRow({ now, actor, action: 'holiday.keep_open', entityType: 'settings', entityId: null, changes: { holidaysKeptOpen: [null, date] }, requestId }),
        session,
      );
    });
  }

  // For the summary (Today › Needs you)
  const holidaysToDecide = async () => (await plan()).ask;

  return { plan, ensureClosures, keepOpen, holidaysToDecide };
}
