import { consultationRefusal } from './serviceGroups.js';
import { decodeCursor, encodeCursor, filterHashOf } from '../lib/cursor.js';
import { domainError } from './domainErrors.js';
import { auditRow } from './records.js';
import { DateTime } from 'luxon';
import { openingIntervals } from './openingHours.js';
import { addDays, horizonEnd, salonDateOf, startOfSalonDay } from './time.js';

const HOUR = 3_600_000;

// Standby entries: joining, listing and leaving. The client document is written
// first (the guard), so the active-entry cap serializes like the booking cap.
export function createStandbyService({ repos, clock, hooks = {} }) {
  const db = repos.standby;

  async function rejectClient(actor, filter, session) {
    const existing = await db.findClient(filter, session);
    if (!existing || existing.mergedIntoId || (actor.type === 'owner' && existing.anonymizedAt)) throw actor.type === 'owner' ? domainError('NOT_FOUND') : domainError('CLIENT_NOT_APPROVED', { status: null });
    throw domainError('CLIENT_NOT_APPROVED', { status: existing.status });
  }

  async function join({ actor, clientFilter, serviceId, preferredDate, partOfDay = 'any', note = '', idempotency, requestId, respond }) {
    const now = clock.now();
    return db.transaction(async (session) => {
      await hooks.beforeStandbyGuard?.();
      const client = await db.guardClient(clientFilter, session);
      if (!client) await rejectClient(actor, clientFilter, session);

      const service = await db.findService(serviceId, session);
      if (!service || !service.active || service.archivedAt) throw domainError('SERVICE_UNAVAILABLE');

      const settings = await db.loadSettings(session);
      if (actor.type !== 'owner') {
        const refusal = consultationRefusal({ service, salonPhone: settings.salonPhone });
        if (refusal) throw refusal;
      }
      const zone = settings.timezone;
      if (preferredDate < salonDateOf(now, zone)) {
        throw domainError('VALIDATION_FAILED', { fields: [{ location: 'body', path: 'preferredDate', message: 'The preferred date is in the past' }] });
      }
      const dayStart = startOfSalonDay(preferredDate, zone);
      const removeAt = new Date(dayStart.getTime() - settings.standbyRemoveBeforeHours * HOUR);
      if (removeAt <= now) throw domainError('STANDBY_TOO_LATE');
      if (dayStart >= horizonEnd(now, zone, settings.horizonMonths)) throw domainError('OUTSIDE_BOOKING_HORIZON');
      // A weekday Teion never opens is as closed as a holiday: nothing can free up on it (SBY-17)
      if (!openingIntervals(preferredDate, await db.weeklyHours(session), zone).length) throw domainError('DAY_CLOSED');
      if (await db.closureCovering(dayStart, startOfSalonDay(addDays(preferredDate, 1), zone), session)) throw domainError('DAY_CLOSED');

      if ((await db.countActive(client._id, now, session)) >= settings.maxActiveStandbyPerClient) throw domainError('LIMIT_REACHED', { limit: 'max_standby' });

      const addedBy = actor.type === 'owner' ? 'owner' : 'client';
      const entry = await db.insert(
        { clientId: client._id, serviceId: service._id, serviceName: service.name, preferredDate, partOfDay, removeAt, status: 'waiting', addedBy, note, createdAt: now, updatedAt: now },
        session,
      );
      if (actor.type === 'owner') {
        await db.insertAudit(
          auditRow({ now, actor, action: 'standby.owner_add', entityType: 'standby', entityId: entry._id, changes: { clientId: String(client._id), serviceId: String(service._id), preferredDate, partOfDay }, requestId }),
          session,
        );
      }
      const body = respond({ entry, client });
      await idempotency.complete(201, body, session);
      return { entry, body };
    });
  }

  async function listOwn({ clerkUserId }) {
    const now = clock.now();
    const client = await db.findClientByClerkUserId(clerkUserId);
    if (!client) return [];
    return db.listActive(client._id, now);
  }

  // Customers are matched by clerkUserId (entry must be theirs); the owner may
  // remove any entry by id.
  async function leave({ actor, clerkUserId, entryId, requestId }) {
    const now = clock.now();
    return db.transaction(async (session) => {
      let entry;
      if (actor.type === 'owner') {
        entry = await db.findEntry({ _id: entryId }, session);
      } else {
        const client = await db.findClientByClerkUserId(clerkUserId, session);
        entry = client ? await db.findEntry({ _id: entryId, clientId: client._id }, session) : null;
      }
      if (!entry) throw domainError('NOT_FOUND');
      const removed = await db.markRemoved(entry._id, session, actor.type === 'owner' ? null : entry.clientId);
      if (!removed) throw domainError('INVALID_STATE_TRANSITION');
      if (actor.type === 'owner') {
        await db.insertAudit(auditRow({ now, actor, action: 'standby.owner_remove', entityType: 'standby', entityId: entry._id, changes: { status: ['waiting', 'removed'] }, requestId }), session);
      }
      return removed;
    });
  }

  async function attachClients(entries) {
    const ids = [...new Set(entries.map((e) => String(e.clientId)))];
    const clients = ids.length ? await db.clientsByIds(ids) : [];
    const byId = new Map(clients.map((c) => [String(c._id), c]));
    return entries.map((entry) => ({ entry, client: byId.get(String(entry.clientId)) ?? null }));
  }

  // Owner list (04 §8): waiting entries must still be live (removeAt > now)
  async function listAdmin({ query }) {
    const now = clock.now();
    const { serviceId, dateFrom, dateTo, status = 'waiting', limit, cursor } = query;
    const filterHash = filterHashOf({ serviceId: serviceId ?? null, dateFrom: dateFrom ?? null, dateTo: dateTo ?? null, status });
    const after = cursor ? decodeCursor(cursor, filterHash) : null;
    const rows = await db.listEntries({ filter: { status, now, serviceId, dateFrom, dateTo }, after, limit: limit + 1 });
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    const nextCursor = rows.length > limit ? encodeCursor({ at: last.createdAt, id: String(last._id) }, filterHash) : null;
    // A waiting entry past removeAt is shown as expired even before the sweep
    const shown = page.map((e) => (e.status === 'waiting' && e.removeAt <= now ? { ...e, status: 'expired' } : e));
    return { data: await attachClients(shown), nextCursor };
  }

  // Who to phone when this appointment's slot frees up: same service and day, and a part of the day that fits
  // the slot (a start before 12:00 salon time is morning; an entry for any time always fits)
  async function candidatesFor({ appointmentId }) {
    const appointment = await db.findAppointment(appointmentId);
    if (!appointment) throw domainError('NOT_FOUND');
    const settings = await db.loadSettings();
    const hour = DateTime.fromJSDate(appointment.startAt, { zone: settings.timezone }).hour;
    const slotPart = hour < 12 ? 'morning' : 'afternoon';
    const rows = await db.listEntries({ filter: { status: 'waiting', now: clock.now(), serviceId: String(appointment.service.serviceId), preferredDate: appointment.salonDate } });
    return attachClients(rows.filter((e) => [slotPart, 'any'].includes(e.partOfDay ?? 'any')));
  }

  const sweep = async () => ({ expired: await db.expireOverdue(clock.now()) });

  return { sweep, join, listOwn, leave, listAdmin, candidatesFor, attachClients };
}
