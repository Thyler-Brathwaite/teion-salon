import { salonDateOf, startOfSalonDay } from './time.js';

export const FREED_LIMIT = 10;

// B6c (F7B-H): "Freed today with standby clients". Today's cancellations that start later,
// each with whether the time is still free for its service (the admin day view: not booked
// again and not closed; a hold of Teion's still counts as free), its waiting standby
// candidates and Teion's live hold, if any. canHold says whether "Hold while I call" may be offered: still
// free, not held yet, and inside the rules a hold must meet (the server decides, not the screen).
export function createFreedQueries({ repos, clock, availability, standby }) {
  const db = repos.adminReads;

  // A hold can't start outside the hours or the horizon; it may start within the notice (OD-17 B)
  const HOLD_RULES = new Set(['OUTSIDE_OPENING_HOURS', 'OUTSIDE_BOOKING_HORIZON']);

  async function freeness(appointment) {
    try {
      const day = await availability.adminDay({ serviceId: String(appointment.service.serviceId), date: appointment.salonDate });
      const start = day.starts.find((s) => s.startAt.getTime() === appointment.startAt.getTime());
      const free = Boolean(start) && !start.blockedBy.some((b) => b.appointmentId || b.closureId || b.code === 'SLOT_IN_PAST');
      return { free, holdable: free && !start.blockedBy.some((b) => HOLD_RULES.has(b.code)) };
    } catch {
      return { free: false, holdable: false }; // the service is gone, or the day can't be read
    }
  }

  async function list() {
    const now = clock.now();
    const zone = (await repos.booking.loadContext()).settings.timezone;
    const rows = await db.freedSince({ since: startOfSalonDay(salonDateOf(now, zone), zone), now, limit: FREED_LIMIT });
    const holds = rows.length ? await db.activeHoldsAt({ startAts: rows.map((r) => r.startAt), now }) : [];
    return Promise.all(
      rows.map(async (a) => {
        const { free, holdable } = await freeness(a);
        const hold = holds.find((h) => h.startAt.getTime() === a.startAt.getTime()) ?? null;
        return { appointment: a, stillFree: free, canHold: holdable && !hold, candidates: (await standby.candidatesFor({ appointmentId: a._id })).length, hold };
      }),
    );
  }

  return { list };
}
