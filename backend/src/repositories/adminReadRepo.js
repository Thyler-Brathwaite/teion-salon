import mongoose from 'mongoose';

// sanitizeFilter is on, so operators built here from server values are trusted
const op = (operators) => mongoose.trusted(operators);

// Read-only queries for the owner's screens (B6B-I/J/K): the closures list, the audit log and the Today counts.
// Writes nothing.
export function createAdminReadRepo(models) {
  const { Closure, AuditLog, Client, Appointment, Outbox, OwnerHold, StandbyEntry, Service } = models;

  return {
    // B6c (F7B-H): cancelled since `since`, starting after now, newest cancel first
    freedSince: ({ since, now, limit }) =>
      Appointment.find({ status: 'cancelled', 'cancellation.at': op({ $gte: since }), startAt: op({ $gt: now }) }, null, { sort: { 'cancellation.at': -1, _id: -1 }, limit }).lean(),

    // Live holds starting at any of these times
    activeHoldsAt: ({ startAts, now }) => OwnerHold.find({ status: 'active', expiresAt: op({ $gt: now }), startAt: op({ $in: startAts }) }).lean(),

    // Closures overlapping [from, to), oldest first
    closuresBetween: ({ from, to, limit }) => {
      const filter = { endAt: op({ $gt: from }) };
      if (to) filter.startAt = op({ $lt: to });
      return Closure.find(filter, null, { sort: { startAt: 1, _id: 1 }, limit }).lean();
    },

    // Newest first, keyset on (at, _id)
    auditPage: ({ entityType, entityId, from, to, after, limit }) => {
      const filter = {};
      if (entityType) filter.entityType = entityType;
      if (entityId) filter.entityId = entityId;
      const and = [];
      if (from) and.push({ at: op({ $gte: from }) });
      if (to) and.push({ at: op({ $lt: to }) });
      if (after) and.push({ $or: [{ at: op({ $lt: after.at }) }, { at: after.at, _id: op({ $lt: after.id }) }] });
      if (and.length) filter.$and = and;
      return AuditLog.find(filter, null, { sort: { at: -1, _id: -1 }, limit }).lean();
    },

    // F7C1-J: the audit page's subjects, keyed `${entityType}:${id}`. One read per kind of item, then one for
    // the clients and one for the services they name. Names only: never an email, a phone or a Clerk id.
    async subjectsFor({ appointment = [], client = [], standby = [], hold = [], service = [] }) {
      const byIds = (Model, ids, fields) => (ids.length ? Model.find({ _id: op({ $in: ids }) }, fields).lean() : []);
      const [appointments, entries, holds] = await Promise.all([
        byIds(Appointment, appointment, { clientId: 1, startAt: 1, 'service.name': 1 }),
        byIds(StandbyEntry, standby, { clientId: 1, serviceName: 1, preferredDate: 1 }),
        byIds(OwnerHold, hold, { startAt: 1, serviceId: 1 }),
      ]);
      const clientIds = new Set([...client, ...appointments.map((a) => String(a.clientId)), ...entries.map((e) => String(e.clientId))]);
      const serviceIds = new Set([...service, ...holds.map((h) => String(h.serviceId))]);
      const [clients, services] = await Promise.all([
        byIds(Client, [...clientIds], { firstName: 1, lastName: 1 }),
        byIds(Service, [...serviceIds], { name: 1 }),
      ]);
      const nameOf = new Map(clients.map((c) => [String(c._id), { firstName: c.firstName, lastName: c.lastName }]));
      const serviceName = new Map(services.map((s) => [String(s._id), s.name]));
      const out = new Map();
      for (const a of appointments) out.set(`appointment:${a._id}`, { client: nameOf.get(String(a.clientId)) ?? null, startAt: a.startAt.toISOString(), serviceName: a.service?.name ?? null });
      for (const e of entries) out.set(`standby:${e._id}`, { client: nameOf.get(String(e.clientId)) ?? null, serviceName: e.serviceName, preferredDate: e.preferredDate });
      for (const h of holds) out.set(`hold:${h._id}`, { startAt: h.startAt.toISOString(), serviceName: serviceName.get(String(h.serviceId)) ?? null });
      for (const id of client) if (nameOf.has(id)) out.set(`client:${id}`, { client: nameOf.get(id) });
      for (const id of service) if (serviceName.has(id)) out.set(`service:${id}`, { serviceName: serviceName.get(id) });
      return out;
    },

    async todayCounts(now) {
      const [applicationsWaiting, needsOutcome, failedEmails, activeHolds] = await Promise.all([
        Client.countDocuments({ status: 'pending', mergedIntoId: null, 'application.submittedAt': op({ $ne: null }) }),
        Appointment.countDocuments({ status: 'confirmed', endAt: op({ $lte: now }) }),
        Outbox.countDocuments({ status: 'dead' }),
        OwnerHold.countDocuments({ status: 'active', expiresAt: op({ $gt: now }) }),
      ]);
      return { applicationsWaiting, needsOutcome, failedEmails, activeHolds };
    },
  };
}
