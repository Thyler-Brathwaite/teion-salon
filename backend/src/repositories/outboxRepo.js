import mongoose from 'mongoose';
import { withBookingTxn } from './transaction.js';

// sanitizeFilter is on, so operators built here from server values are trusted
const op = (operators) => mongoose.trusted(operators);

// Claim and settle outbox rows for the sender. Status changes are always one
// conditional update, so two instances can never both own a row (07 section 3.6).
export function createOutboxRepo(models, connection) {
  const { Outbox, Appointment, Client, BookingSettings, AuditLog } = models;

  return {
    // Atomically takes the oldest due row (pending and due, or processing with an expired lease)
    claimNext: ({ now, leaseOwner, leaseMs }) =>
      Outbox.findOneAndUpdate(
        {
          $or: [
            { status: 'pending', nextAttemptAt: op({ $lte: now }) },
            { status: 'processing', leaseUntil: op({ $lte: now }) },
          ],
        },
        { status: 'processing', leaseOwner, leaseUntil: new Date(now.getTime() + leaseMs), $inc: { attempts: 1 } },
        { sort: { nextAttemptAt: 1, _id: 1 }, returnDocument: 'after' },
      ).lean(),

    // Conditional on still holding the lease; false when it was taken over
    async settle({ id, leaseOwner, set }) {
      const result = await Outbox.updateOne({ _id: id, status: 'processing', leaseOwner }, { ...set, leaseOwner: null, leaseUntil: null });
      return result.matchedCount === 1;
    },

    // Newest first by (createdAt, _id); the caller asks for limit + 1 rows to see if a next page exists
    list: ({ status, after, limit }) =>
      Outbox.find(
        {
          status,
          ...(after ? { $or: [{ createdAt: op({ $lt: after.at }) }, { createdAt: after.at, _id: op({ $lt: after.id }) }] } : {}),
        },
        null,
        { sort: { createdAt: -1, _id: -1 }, limit },
      ).lean(),

    findById: (id) => Outbox.findById(id).lean(),

    // Owner retry of a dead row, with its audit row, in one transaction. Null if the row is not dead.
    retry: ({ id, actor, now, requestId }) =>
      withBookingTxn(connection, async (session) => {
        const row = await Outbox.findOneAndUpdate(
          { _id: id, status: 'dead' },
          { status: 'pending', attempts: 0, nextAttemptAt: now, leaseOwner: null, leaseUntil: null, $inc: { sendRound: 1 } },
          { session, returnDocument: 'after' },
        ).lean();
        if (!row) return null;
        await AuditLog.create(
          [{ at: now, actor: { type: actor.type, clerkUserId: actor.clerkUserId }, action: 'notification.retry', entityType: 'outbox', entityId: row._id, changes: { status: ['dead', 'pending'] }, requestId: requestId ?? null }],
          { session },
        );
        return row;
      }),

    // Reminders (R-B): confirmed visits of one salon day still to start (index { salonDate, status })
    reminderCandidates: ({ salonDate, now }) =>
      Appointment.find({ salonDate, status: 'confirmed', startAt: op({ $gt: now }) }, { _id: 1, clientId: 1, startAt: 1, createdAt: 1, rescheduleHistory: 1 }).lean(),
    findClientsByIds: (ids) => Client.find({ _id: op({ $in: ids }) }, { _id: 1, email: 1, anonymizedAt: 1 }).lean(),
    // One insert per row; a row whose dedupeKey exists already is not an error (R-C)
    async insertIfNew(rows) {
      if (rows.length === 0) return 0;
      try {
        return (await Outbox.insertMany(rows, { ordered: false })).length;
      } catch (err) {
        const writeErrors = err?.writeErrors ?? [];
        if (writeErrors.length === 0 || writeErrors.some((e) => (e.code ?? e.err?.code) !== 11000)) throw err;
        return err.insertedDocs?.length ?? rows.length - writeErrors.length;
      }
    },

    findAppointment: (id) => Appointment.findById(id).lean(),
    findClient: (id) => Client.findById(id).lean(),
    loadSettings: () => BookingSettings.findById('booking').lean(),

    // B6c: failed emails by their stored lastError, for the Problems page
    deadByError: () => Outbox.aggregate([{ $match: { status: 'dead' } }, { $group: { _id: '$lastError', count: { $sum: 1 }, lastAt: { $max: '$createdAt' } } }]),
    latestDead: ({ lastErrors, limit }) => Outbox.find({ status: 'dead', lastError: op({ $in: lastErrors }) }, null, { sort: { createdAt: -1, _id: -1 }, limit }).lean(),
    deadIds: ({ lastErrors, limit }) => Outbox.find({ status: 'dead', lastError: op({ $in: lastErrors }) }, { _id: 1 }, { sort: { createdAt: 1, _id: 1 }, limit }).lean(),
    countDead: ({ lastErrors }) => Outbox.countDocuments({ status: 'dead', lastError: op({ $in: lastErrors }) }),
  };
}
