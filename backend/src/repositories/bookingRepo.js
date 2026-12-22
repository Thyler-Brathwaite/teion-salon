import mongoose from 'mongoose';
import { domainError } from '../domain/domainErrors.js';
import { withBookingTxn } from './transaction.js';

// sanitizeFilter is on (B1), so operators built here from server values are
// marked trusted; request input never reaches a filter as an operator.
const op = (operators) => mongoose.trusted(operators);

// Every read and write the BookingService needs. The only module (besides
// models.js) that touches appointments, claims, holds and closures. Writes take
// the transaction's session last.
export function createBookingRepo(models, connection) {
  const { Client, Service, Appointment, SlotClaim, OwnerHold, Closure, BookingSettings, OpeningHours, NewClientWindow, StandbyEntry, Outbox, AuditLog } = models;

  return {
    transaction: (work) => withBookingTxn(connection, work),

    // CH-2: every booking writes its client document, conditional on approval.
    // This serializes parallel bookings by one client and a concurrent suspend.
    guardClient: (filter, session) =>
      Client.findOneAndUpdate({ ...filter, mergedIntoId: null, anonymizedAt: null, status: 'approved' }, { $inc: { bookingSeq: 1 } }, { session, returnDocument: 'after' }).lean(),

    // OD-2 link, step 4: only a still-unlinked, unmerged walk-in can be merged.
    // Bumping bookingSeq conflicts with an in-flight booking's guardClient.
    async markClientMerged(sourceId, targetId, session) {
      const { matchedCount } = await Client.updateOne(
        { _id: sourceId, clerkUserId: null, mergedIntoId: null },
        { mergedIntoId: targetId, $inc: { bookingSeq: 1, version: 1 } },
        { session },
      );
      return matchedCount === 1;
    },

    // OD-2 link, steps 5-6: the source's appointments, standby entries and
    // new-client window place all move to the target.
    async moveClientRecords(sourceId, targetId, session) {
      await Appointment.updateMany({ clientId: sourceId }, { clientId: targetId }, { session });
      // The partial unique index (clientId, serviceId, preferredDate) allows one
      // waiting entry per slot, so the source's duplicates of the target's go first.
      const mine = await StandbyEntry.find({ clientId: targetId, status: 'waiting' }, { serviceId: 1, preferredDate: 1 }, { session }).lean();
      if (mine.length) {
        await StandbyEntry.updateMany(
          { clientId: sourceId, status: 'waiting', $or: mine.map((e) => ({ serviceId: e.serviceId, preferredDate: e.preferredDate })) },
          { status: 'removed' },
          { session },
        );
      }
      await StandbyEntry.updateMany({ clientId: sourceId }, { clientId: targetId }, { session });
      await NewClientWindow.updateMany({ clientIds: sourceId }, [
        { $set: { clientIds: { $setUnion: [{ $setDifference: ['$clientIds', [sourceId]] }, [targetId]] } } },
        { $set: { clientCount: { $size: '$clientIds' } } },
      ], { session, updatePipeline: true });
    },

    // OD-2 link, step 7: frees the source's unique email, then fills the target.
    async mergeClientFields(source, target, fields, session) {
      await Client.updateOne({ _id: source._id }, { email: null }, { session });
      await Client.updateOne({ _id: target._id }, { ...fields, $inc: { version: 1, bookingSeq: 1 } }, { session });
      return Client.findById(target._id, null, { session }).lean();
    },

    findClient: (filter, session) => Client.findOne(filter, null, { session }).lean(),

    // Sequential on purpose: parallel operations on one transaction session fail
    // when they are the transaction's first ("start a new transaction at the
    // active transaction number").
    async loadContext(session) {
      const settings = await BookingSettings.findById('booking', null, { session }).lean();
      const weeklyHours = await OpeningHours.find({}, null, { session }).lean();
      return { settings, weeklyHours };
    },

    findService: (id, session) => Service.findById(id, null, { session }).lean(),

    // Public reads (GET /services, GET /salon). A closure's private reason is
    // never projected.
    listActiveServices: ({ kind = null } = {}) =>
      Service.find({ active: true, archivedAt: null, ...(kind ? { kind } : {}) })
        .sort({ displayOrder: 1, _id: 1 })
        .lean(),
    closuresOverlapping: (from, to) =>
      Closure.find({ startAt: op({ $lt: to }), endAt: op({ $gt: from }) }, { startAt: 1, endAt: 1, publicLabel: 1 })
        .sort({ startAt: 1 })
        .limit(50)
        .lean(),

    // Whether a new-tier client may book right now (02 §2.9), and whether the
    // open window has a place for them: they already hold one, or it isn't full.
    async openWindowFacts(now, session, clientId = null) {
      const open = await NewClientWindow.findOne({ active: true, opensAt: op({ $lte: now }), closesAt: op({ $gt: now }) }, null, { session, sort: { opensAt: 1 } }).lean();
      if (open) {
        const holdsPlace = clientId != null && open.clientIds.some((id) => String(id) === String(clientId));
        return { open: true, nextWindowOpensAt: null, windowId: open._id, hasPlace: holdsPlace || open.clientCount < open.maxClients };
      }
      const next = await NewClientWindow.findOne({ active: true, opensAt: op({ $gt: now }) }, { opensAt: 1 }, { session, sort: { opensAt: 1 } }).lean();
      return { open: false, nextWindowOpensAt: next?.opensAt ?? null, windowId: null, hasPlace: false };
    },

    // The only writers of a window's clientIds/clientCount (besides the OD-2
    // link). Taking a place: true with no write if the client already holds
    // one; otherwise conditional on a free place, so a concurrent last place
    // goes to one booking only (NCW-05).
    async takeWindowPlace({ windowId, clientId }, session) {
      const window = await NewClientWindow.findById(windowId, { clientIds: 1 }, { session }).lean();
      if (!window) return false;
      if (window.clientIds.some((id) => String(id) === String(clientId))) return true;
      const { modifiedCount } = await NewClientWindow.updateOne(
        { _id: windowId, clientIds: op({ $ne: clientId }), $expr: op({ $lt: ['$clientCount', '$maxClients'] }) },
        { $addToSet: { clientIds: clientId }, $inc: { clientCount: 1 } },
        { session },
      );
      return modifiedCount === 1;
    },

    // CH-2 serialization point for releasing a place: conflicts with any
    // in-flight booking's guardClient write, so a rebook that kept the place
    // without writing the window can't be missed by the release check.
    touchClient: (clientId, session) => Client.updateOne({ _id: clientId }, { $inc: { bookingSeq: 1 } }, { session }),

    // Frees the place once none of the client's appointments in that window is
    // still live (completed and no-show keep it). Ignores active and dates.
    async releaseWindowPlaceIfUnused({ windowId, clientId }, session) {
      const used = await Appointment.exists({ newClientWindowId: windowId, clientId, status: op({ $ne: 'cancelled' }) }).session(session);
      if (used) return false;
      const { modifiedCount } = await NewClientWindow.updateOne({ _id: windowId, clientIds: clientId }, { $pull: { clientIds: clientId }, $inc: { clientCount: -1 } }, { session });
      return modifiedCount === 1;
    },

    // The cap counts confirmed appointments that haven't started (03 §4)
    countUpcoming: (clientId, now, session) => Appointment.countDocuments({ clientId, status: 'confirmed', startAt: op({ $gt: now }) }).session(session),

    // Erasure (02 §4): the free text on the client's appointments. The version
    // moves so an owner edit made before it can't write a note back.
    async eraseAppointmentText(clientId, session) {
      await Appointment.updateMany({ clientId }, { ownerNotes: '', clientNotes: '', $inc: { version: 1 } }, { session });
      await Appointment.updateMany({ clientId, 'cancellation.reason': op({ $nin: ['', null] }) }, { 'cancellation.reason': '' }, { session });
    },

    // Same set as countUpcoming, oldest first
    findUpcoming: (clientId, now, session) => Appointment.find({ clientId, status: 'confirmed', startAt: op({ $gt: now }) }, null, { session, sort: { startAt: 1 } }).lean(),

    async insertAppointment(doc, session) {
      const [created] = await Appointment.create([doc], { session });
      return created.toObject();
    },

    findAppointment: (filter, session) => Appointment.findOne(filter, null, { session }).lean(),

    // History pages: keyset on (sortField, _id) in the sort direction (1 = oldest
    // first, -1 = newest first); sortField is startAt, or createdAt for the owner's
    // "most recently booked" (B6B-B). The filter is neutral (see domain/history.js);
    // the operators are built here.
    listAppointments({ filter, sort, sortField = 'startAt', after, limit }) {
      const { clientId, clientIds, serviceId, status, endAtAfter, endAtUpTo, startFrom, startBefore } = filter;
      const query = {};
      if (clientId) query.clientId = clientId;
      if (serviceId) query['service.serviceId'] = serviceId;
      if (status) query.status = status;
      const and = [];
      if (endAtAfter) and.push({ endAt: op({ $gt: endAtAfter }) });
      if (endAtUpTo) and.push({ endAt: op({ $lte: endAtUpTo }) });
      if (startFrom) and.push({ startAt: op({ $gte: startFrom }) });
      if (startBefore) and.push({ startAt: op({ $lt: startBefore }) });
      if (clientIds) and.push({ clientId: op({ $in: clientIds }) });
      if (after) {
        const cmp = sort === 1 ? '$gt' : '$lt';
        and.push({ $or: [{ [sortField]: op({ [cmp]: after.at }) }, { [sortField]: after.at, _id: op({ [cmp]: after.id }) }] });
      }
      if (and.length) query.$and = and;
      return Appointment.find(query, null, { sort: { [sortField]: sort, _id: sort }, limit }).lean();
    },

    // The clients behind a page of the owner's list, by id
    findClientsByIds: (ids) => Client.find({ _id: op({ $in: ids }) }).lean(),

    async insertClaims(keys, holderType, holderId, expiresAt, session) {
      const docs = keys.map((slotStart) => ({ resourceId: 'teion', slotStart, holderType, holderId, expiresAt }));
      try {
        await SlotClaim.insertMany(docs, { session, ordered: true });
      } catch (err) {
        if (err.code === 11000) throw domainError('SLOT_UNAVAILABLE');
        throw err;
      }
    },

    // Booking a standby candidate: the entry must be the client's, still waiting
    // and not past removeAt (expiry is enforced by the filter, 02 §2.10).
    async bookStandbyEntry({ entryId, clientId, appointmentId, now }, session) {
      const result = await StandbyEntry.updateOne(
        { _id: entryId, clientId, status: 'waiting', removeAt: op({ $gt: now }) },
        { status: 'booked', appointmentId },
        { session },
      );
      return result.matchedCount === 1;
    },

    // Conditional on the status the caller read, so a concurrent change makes it
    // match nothing (null) instead of overwriting (O2).
    updateAppointment: (filter, update, session) =>
      Appointment.findOneAndUpdate(filter, { ...update, $inc: { version: 1 } }, { session, returnDocument: 'after' }).lean(),

    setClientTier: (clientId, tier, session) => Client.findOneAndUpdate({ _id: clientId }, { tier, $inc: { version: 1 } }, { session, returnDocument: 'after' }).lean(),

    releaseClaims: (holderType, holderId, session) => SlotClaim.deleteMany({ holderType, holderId }, { session }),

    // Confirmed appointments whose reservation [startAt, blockEndAt) overlaps the range
    overlappingAppointments: (startAt, endAt, session) =>
      Appointment.find({ status: 'confirmed', startAt: op({ $lt: endAt }), blockEndAt: op({ $gt: startAt }) }, { _id: 1, startAt: 1 }, { session, sort: { startAt: 1 } }).lean(),

    // Owner-hold claims in the range, read before a claim insert (03 §4): expired
    // ones are removed (and their holds marked expired) in this transaction;
    // the ids of holds still active are returned for details.holdIds.
    async clearExpiredHoldClaims(startAt, endAt, now, session) {
      const claims = await SlotClaim.find({ resourceId: 'teion', holderType: 'owner_hold', slotStart: op({ $gte: startAt, $lt: endAt }) }, null, { session }).lean();
      const expired = [...new Set(claims.filter((c) => c.expiresAt <= now).map((c) => String(c.holderId)))];
      const active = [...new Set(claims.filter((c) => c.expiresAt > now).map((c) => String(c.holderId)))];
      if (expired.length) {
        await SlotClaim.deleteMany({ holderType: 'owner_hold', holderId: op({ $in: expired }) }, { session });
        await OwnerHold.updateMany({ _id: op({ $in: expired }), status: 'active' }, { status: 'expired' }, { session });
      }
      return { activeHoldIds: active };
    },

    // Sweep: active holds past expiresAt become expired and their claims go, in
    // the caller's transaction. A hold converted meanwhile write-conflicts (O3).
    async expireHolds(now, session) {
      const holds = await OwnerHold.find({ status: 'active', expiresAt: op({ $lte: now }) }, null, { session }).lean();
      if (!holds.length) return [];
      const ids = holds.map((h) => h._id);
      await OwnerHold.updateMany({ status: 'active', expiresAt: op({ $lte: now }), _id: op({ $in: ids }) }, { status: 'expired' }, { session });
      await SlotClaim.deleteMany({ holderType: 'owner_hold', holderId: op({ $in: ids }) }, { session });
      return holds;
    },

    async insertHold(doc, session) {
      const [created] = await OwnerHold.create([doc], { session });
      return created.toObject();
    },

    findHold: (id, session) => OwnerHold.findById(id, null, { session }).lean(),

    // Expiry is enforced by the filter everywhere (no sweep is needed for correctness)
    listActiveHolds: (now) => OwnerHold.find({ status: 'active', expiresAt: op({ $gt: now }) }, null, { sort: { startAt: 1, _id: 1 } }).lean(),

    // Each transition is conditional on the state the hold must be in, so a
    // concurrent expiry, release or conversion makes it match nothing (null).
    convertHold: ({ holdId, appointmentId, now }, session) =>
      OwnerHold.findOneAndUpdate({ _id: holdId, status: 'active', expiresAt: op({ $gt: now }) }, { status: 'converted', appointmentId }, { session, returnDocument: 'after' }).lean(),

    releaseHold: (holdId, session) => OwnerHold.findOneAndUpdate({ _id: holdId, status: 'active' }, { status: 'released' }, { session, returnDocument: 'after' }).lean(),

    async extendHold({ hold, now, minutes }, session) {
      const expiresAt = new Date(hold.expiresAt.getTime() + minutes * 60_000);
      const updated = await OwnerHold.findOneAndUpdate(
        { _id: hold._id, status: 'active', extendedOnce: false, expiresAt: op({ $eq: hold.expiresAt, $gt: now }) },
        { expiresAt, extendedOnce: true },
        { session, returnDocument: 'after' },
      ).lean();
      if (updated) await SlotClaim.updateMany({ holderType: 'owner_hold', holderId: hold._id }, { expiresAt }, { session });
      return updated;
    },

    // Conversion (HLD-02): the hold's claims inside the appointment's block are
    // re-pointed in place (same _ids, so the slot is never unclaimed), the rest
    // are deleted. Returns the granules already claimed, in ms.
    async repointHoldClaims({ holdId, appointmentId, startAt, blockEndAt }, session) {
      const claims = await SlotClaim.find({ holderType: 'owner_hold', holderId: holdId }, null, { session }).lean();
      const inside = claims.filter((c) => c.slotStart >= startAt && c.slotStart < blockEndAt);
      const outside = claims.filter((c) => !inside.includes(c));
      if (inside.length) {
        await SlotClaim.updateMany({ _id: op({ $in: inside.map((c) => c._id) }) }, { holderType: 'appointment', holderId: appointmentId, expiresAt: null }, { session });
      }
      if (outside.length) await SlotClaim.deleteMany({ _id: op({ $in: outside.map((c) => c._id) }) }, { session });
      return new Set(inside.map((c) => c.slotStart.getTime()));
    },

    // Advisory reads for availability (no transaction): everything that blocks
    // time in [from, to). Holds come with expiresAt; expired ones are ignored by
    // the pure availability functions.
    async reservationsBetween(from, to) {
      const overlapping = (endField) => ({ startAt: op({ $lt: to }), [endField]: op({ $gt: from }) });
      const appointments = await Appointment.find({ status: 'confirmed', ...overlapping('blockEndAt') }, { startAt: 1, blockEndAt: 1 }).lean();
      const holds = await OwnerHold.find({ status: 'active', ...overlapping('blockEndAt') }, { startAt: 1, blockEndAt: 1, expiresAt: 1 }).lean();
      const closures = await Closure.find(overlapping('endAt'), { startAt: 1, endAt: 1 }).lean();
      return {
        reservations: [
          ...appointments.map((a) => ({ startAt: a.startAt, endAt: a.blockEndAt })),
          ...holds.map((h) => ({ startAt: h.startAt, endAt: h.blockEndAt, expiresAt: h.expiresAt })),
        ],
        closures: closures.map((c) => ({ startAt: c.startAt, endAt: c.endAt })),
      };
    },

    // The owner's day view (B6B-E): the same reads with their ids, so each blocked start can name what blocks it
    async blockersBetween(from, to) {
      const overlapping = (endField) => ({ startAt: op({ $lt: to }), [endField]: op({ $gt: from }) });
      return {
        appointments: await Appointment.find({ status: 'confirmed', ...overlapping('blockEndAt') }, { startAt: 1, blockEndAt: 1 }).lean(),
        holds: await OwnerHold.find({ status: 'active', ...overlapping('blockEndAt') }, { startAt: 1, blockEndAt: 1, expiresAt: 1 }).lean(),
        closures: await Closure.find(overlapping('endAt'), { startAt: 1, endAt: 1, publicLabel: 1 }).lean(),
      };
    },

    async insertClosure(doc, session) {
      try {
        const [created] = await Closure.create([doc], { session });
        return created.toObject();
      } catch (err) {
        if (err.code === 11000 && err.keyPattern?.holidayKey) throw domainError('HOLIDAY_ALREADY_CLOSED');
        throw err;
      }
    },

    // Public holidays: dates Teion keeps open, never closed by the job again
    addHolidaysKeptOpen: (dates, session) => BookingSettings.updateOne({ _id: 'booking' }, { $addToSet: { holidaysKeptOpen: { $each: dates } } }, { session }),

    deleteClosure: (id, session) => Closure.findOneAndDelete({ _id: id }, { session }).lean(),

    // Follow-up D: waiting standby entries for days a closure covers whole become removed; returns them
    async removeStandbyForDates(dates, now, session) {
      if (!dates.length) return [];
      const entries = await StandbyEntry.find({ status: 'waiting', preferredDate: op({ $in: dates }) }, { _id: 1 }, { session }).lean();
      if (!entries.length) return [];
      await StandbyEntry.updateMany({ _id: op({ $in: entries.map((e) => e._id) }), status: 'waiting' }, { status: 'removed', updatedAt: now }, { session });
      return entries;
    },

    insertOutbox: (rows, session) => (rows.length ? Outbox.insertMany(rows, { session }) : Promise.resolve()),

    insertAudit: (row, session) => AuditLog.create([row], { session }),
  };
}
