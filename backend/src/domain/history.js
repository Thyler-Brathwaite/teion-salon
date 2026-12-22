import { filterHashOf, decodeCursor, encodeCursor } from '../lib/cursor.js';
import { addDays, startOfSalonDay } from './time.js';

// Appointment history query (04 §8). `upcoming` is anything not yet over
// (endAt > now, so one in progress counts), oldest first; `past` is everything
// that has ended, newest first. from/to are salon-local days, inclusive, on startAt.
export function historyQuery({ clientId, query, now, zone }) {
  const { scope, from, to, status, limit, cursor } = query;
  const filterHash = filterHashOf({ clientId: String(clientId), scope, from: from ?? null, to: to ?? null, status: status ?? null });
  const upcoming = scope === 'upcoming';

  const filter = { clientId, [upcoming ? 'endAtAfter' : 'endAtUpTo']: now };
  if (status) filter.status = status;
  if (from) filter.startFrom = startOfSalonDay(from, zone);
  if (to) filter.startBefore = startOfSalonDay(addDays(to, 1), zone);

  return {
    filter,
    sort: upcoming ? 1 : -1,
    after: cursor ? decodeCursor(cursor, filterHash) : null,
    limit,
    filterHash,
  };
}

// Rows come back with limit + 1; the extra one only says there is another page.
// sortField: the field the keyset runs on (startAt, or createdAt for the owner's "most recently booked").
export function pageOf(rows, { limit, filterHash, sortField = 'startAt' }) {
  const data = rows.slice(0, limit);
  const last = data[data.length - 1];
  const nextCursor = rows.length > limit ? encodeCursor({ at: last[sortField], id: String(last._id) }, filterHash) : null;
  return { data, nextCursor };
}

const OWNER_SORTS = {
  start_desc: { field: 'startAt', direction: -1 },
  start_asc: { field: 'startAt', direction: 1 },
  booked_desc: { field: 'createdAt', direction: -1 },
};

// The owner's appointments list (B6B-B). clientIds is the search's match (null: no search). The cursor is
// keyed on the sort's field and the id, and its hash covers every filter and the sort, so a cursor can't be
// reused with another query.
export function ownerListQuery({ query, clientIds = null, zone }) {
  const { from, to, status, serviceId, clientId, q, sort, limit, cursor } = query;
  const order = OWNER_SORTS[sort];
  const filterHash = filterHashOf({ owner: true, from: from ?? null, to: to ?? null, status: status ?? null, serviceId: serviceId ?? null, clientId: clientId ?? null, q: q ?? null, sort });
  const filter = {};
  if (clientId) filter.clientId = clientId;
  if (clientIds) filter.clientIds = clientIds;
  if (status) filter.status = status;
  if (serviceId) filter.serviceId = serviceId;
  if (from) filter.startFrom = startOfSalonDay(from, zone);
  if (to) filter.startBefore = startOfSalonDay(addDays(to, 1), zone);
  return {
    filter,
    sort: order.direction,
    sortField: order.field,
    after: cursor ? decodeCursor(cursor, filterHash) : null,
    limit,
    filterHash,
  };
}
