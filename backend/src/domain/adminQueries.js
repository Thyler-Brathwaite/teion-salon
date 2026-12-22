import { decodeCursor, encodeCursor, filterHashOf } from '../lib/cursor.js';
import { addDays, salonDateOf, startOfSalonDay } from './time.js';

// The owner's read-only views (B6B-I/J/K). from/to are salon-local days, inclusive.
export const CLOSURES_LIMIT = 200;
const SUBJECT_TYPES = ['appointment', 'client', 'standby', 'hold', 'service'];

export function createAdminQueries({ repos, clock, problemsUnseen, holidaysToDecide }) {
  const db = repos.adminReads;
  const zoneOf = async () => (await repos.booking.loadContext()).settings.timezone;

  // B6B-I: closures overlapping the days, from today by default
  async function listClosures({ from, to }) {
    const zone = await zoneOf();
    const start = startOfSalonDay(from ?? salonDateOf(clock.now(), zone), zone);
    const end = to ? startOfSalonDay(addDays(to, 1), zone) : null;
    return db.closuresBetween({ from: start, to: end, limit: CLOSURES_LIMIT });
  }

  // B6B-J: newest first, with a cursor tied to the filters
  async function listAudit({ query }) {
    const zone = await zoneOf();
    const { entityType, entityId, from, to, limit, cursor } = query;
    const filterHash = filterHashOf({ audit: true, entityType: entityType ?? null, entityId: entityId ?? null, from: from ?? null, to: to ?? null });
    const rows = await db.auditPage({
      entityType,
      entityId,
      from: from ? startOfSalonDay(from, zone) : null,
      to: to ? startOfSalonDay(addDays(to, 1), zone) : null,
      after: cursor ? decodeCursor(cursor, filterHash) : null,
      limit: limit + 1,
    });
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    const subjects = await subjectsOf(page);
    const data = page.map((row) => ({ ...row, subject: subjects.get(`${row.entityType}:${row.entityId}`) ?? null }));
    return { data, nextCursor: rows.length > limit ? encodeCursor({ at: last.at, id: String(last._id) }, filterHash) : null };
  }

  // F7C1-J: who or what each row is about, read in one batch for the page (closures, windows,
  // settings, hours, emails and problems have none: their changes say enough)
  async function subjectsOf(rows) {
    const ids = {};
    for (const { entityType, entityId } of rows) {
      if (!SUBJECT_TYPES.includes(entityType) || !entityId) continue;
      (ids[entityType] ??= new Set()).add(String(entityId));
    }
    if (!Object.keys(ids).length) return new Map();
    return db.subjectsFor(Object.fromEntries(Object.entries(ids).map(([type, set]) => [type, [...set]])));
  }

  // B6B-K: the counts for Today
  async function summary() {
    const now = clock.now();
    const zone = await zoneOf();
    const counts = await db.todayCounts(now);
    return {
      date: salonDateOf(now, zone),
      ...counts,
      problemsUnseen: problemsUnseen ? await problemsUnseen() : 0,
      // Public holidays with bookings, waiting for Close the day or Keep open
      holidaysToDecide: holidaysToDecide ? await holidaysToDecide() : [],
    };
  }

  return { listClosures, listAudit, summary };
}
