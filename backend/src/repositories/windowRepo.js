import mongoose from 'mongoose';
import { withBookingTxn } from './transaction.js';

// sanitizeFilter is on, so operators built here from server values are trusted
const op = (operators) => mongoose.trusted(operators);

// Owner CRUD of new-client windows. Writes only the window's own fields:
// clientIds/clientCount belong to bookingRepo (single writer, 07 §1.4) and
// start from the schema defaults on create.
export function createWindowRepo(models, connection) {
  const { NewClientWindow, BookingSettings, AuditLog } = models;

  return {
    transaction: (work) => withBookingTxn(connection, work),

    list: (session) => NewClientWindow.find({}, null, { session, sort: { opensAt: 1, _id: 1 } }).lean(),

    findById: (id, session) => NewClientWindow.findById(id, null, { session }).lean(),

    // Any other window (active or not) sharing time with [opensAt, closesAt)
    findOverlapping: ({ opensAt, closesAt, excludeId = null }, session) =>
      NewClientWindow.findOne(
        { ...(excludeId ? { _id: op({ $ne: excludeId }) } : {}), opensAt: op({ $lt: closesAt }), closesAt: op({ $gt: opensAt }) },
        { _id: 1 },
        { session },
      ).lean(),

    async insert({ opensAt, closesAt, maxClients, active, note }, session) {
      const [created] = await NewClientWindow.create([{ opensAt, closesAt, maxClients, active, note }], { session });
      return created.toObject();
    },

    // Conditional on the version the owner saw. Null when it moved on (or is gone).
    updateIfVersion: (id, version, { opensAt, closesAt, maxClients, active, note }, session) =>
      NewClientWindow.findOneAndUpdate({ _id: id, version }, { opensAt, closesAt, maxClients, active, note, $inc: { version: 1 } }, { session, returnDocument: 'after' }).lean(),

    // Only while nobody holds a place; a place taken concurrently makes it match nothing.
    deleteIfEmpty: (id, session) => NewClientWindow.findOneAndDelete({ _id: id, clientCount: 0 }, { session }).lean(),

    // Window creates/updates all write this one document, so two of them can't
    // commit side by side: the loser retries and its overlap check then sees
    // the winner's window. Bookings only read settings, so they never conflict.
    async serializeWindowWrites(session) {
      const { matchedCount } = await BookingSettings.updateOne({ _id: 'booking' }, { $inc: { windowsRev: 1 } }, { session });
      if (!matchedCount) throw new Error('booking settings document is missing');
    },

    insertAudit: (row, session) => AuditLog.create([row], { session }),
  };
}
