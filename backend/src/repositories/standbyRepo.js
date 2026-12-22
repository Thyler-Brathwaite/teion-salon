import mongoose from 'mongoose';
import { domainError } from '../domain/domainErrors.js';
import { withBookingTxn } from './transaction.js';

const op = (operators) => mongoose.trusted(operators);

// Standby entries and the client guard that serializes the active-entry cap.
// Expiry is a query filter (removeAt > now); no sweep runs here.
export function createStandbyRepo(models, connection) {
  const { StandbyEntry, Client, Service, BookingSettings, AuditLog, Appointment, Closure, OpeningHours } = models;

  return {
    transaction: (work) => withBookingTxn(connection, work),

    // Writing the client document conflicts with a concurrent suspend or join
    guardClient: (filter, session) =>
      Client.findOneAndUpdate({ ...filter, status: 'approved', mergedIntoId: null, anonymizedAt: null }, { $inc: { bookingSeq: 1 } }, { session, returnDocument: 'after' }).lean(),

    findClient: (filter, session) => Client.findOne(filter, null, { session }).lean(),
    findClientByClerkUserId: (clerkUserId, session) => Client.findOne({ clerkUserId, mergedIntoId: null }, null, { session }).lean(),
    findService: (id, session) => Service.findById(id, null, { session }).lean(),
    loadSettings: (session) => BookingSettings.findById('booking', null, { session }).lean(),

    weeklyHours: (session) => OpeningHours.find({}, null, { session }).lean(),

    // Follow-up D: a closure covering [dayStart, dayEnd) whole (read only)
    closureCovering: (dayStart, dayEnd, session) => Closure.exists({ startAt: op({ $lte: dayStart }), endAt: op({ $gte: dayEnd }) }).session(session),
    countActive: (clientId, now, session) => StandbyEntry.countDocuments({ clientId, status: 'waiting', removeAt: op({ $gt: now }) }).session(session),

    async insert(doc, session) {
      try {
        const [created] = await StandbyEntry.create([doc], { session });
        return created.toObject();
      } catch (err) {
        if (err.code === 11000 && err.keyPattern?.clientId && err.keyPattern?.serviceId && err.keyPattern?.preferredDate) throw domainError('STANDBY_EXISTS');
        throw err;
      }
    },

    listActive: (clientId, now, session) =>
      StandbyEntry.find({ clientId, status: 'waiting', removeAt: op({ $gt: now }) }, null, { session, sort: { preferredDate: 1, _id: 1 } }).lean(),

    findAppointment: (id) => Appointment.findById(id, { salonDate: 1, startAt: 1, 'service.serviceId': 1 }).lean(),

    clientsByIds: (ids) => Client.find({ _id: op({ $in: ids }) }).lean(),

    // Owner list: oldest first, keyset on (createdAt, _id)
    listEntries({ filter, after, limit }) {
      const query = { status: filter.status };
      const and = [];
      if (filter.status === 'waiting') query.removeAt = op({ $gt: filter.now });
      // Waiting entries past removeAt are expired already, before the sweep runs
      if (filter.status === 'expired') {
        delete query.status;
        and.push({ $or: [{ status: 'expired' }, { status: 'waiting', removeAt: op({ $lte: filter.now }) }] });
      }
      if (filter.serviceId) query.serviceId = filter.serviceId;
      if (filter.preferredDate) query.preferredDate = filter.preferredDate;
      else if (filter.dateFrom || filter.dateTo) query.preferredDate = op({ ...(filter.dateFrom ? { $gte: filter.dateFrom } : {}), ...(filter.dateTo ? { $lte: filter.dateTo } : {}) });
      if (after) and.push({ $or: [{ createdAt: op({ $gt: after.at }) }, { createdAt: after.at, _id: op({ $gt: after.id }) }] });
      if (and.length) query.$and = and;
      return StandbyEntry.find(query, null, { sort: { createdAt: 1, _id: 1 }, ...(limit ? { limit } : {}) }).lean();
    },

    // Sweep: waiting entries past removeAt become expired (idempotent)
    async expireOverdue(now) {
      const result = await StandbyEntry.updateMany({ status: 'waiting', removeAt: op({ $lte: now }) }, { status: 'expired' });
      return result.modifiedCount;
    },

    findEntry: (filter, session) => StandbyEntry.findOne(filter, null, { session }).lean(),

    // Anonymize: waiting entries end, and every entry loses its free-text note
    async removeWaitingForClient(clientId, session) {
      await StandbyEntry.updateMany({ clientId, status: 'waiting' }, { status: 'removed' }, { session });
      await StandbyEntry.updateMany({ clientId }, { note: '' }, { session });
    },

    markRemoved: (id, session, clientId = null) => StandbyEntry.findOneAndUpdate({ _id: id, ...(clientId ? { clientId } : {}), status: 'waiting' }, { status: 'removed' }, { session, returnDocument: 'after' }).lean(),

    insertAudit: (row, session) => AuditLog.create([row], { session }),
  };
}
