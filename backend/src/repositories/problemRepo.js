import mongoose from 'mongoose';
import { withBookingTxn } from './transaction.js';
import { auditRow } from '../domain/records.js';

const op = (operators) => mongoose.trusted(operators);
export const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
export const PEOPLE_CAP = 50;
export const OTHER_FINGERPRINT = 'other';

// The problems store (B6c). bump() adds one flushed batch to its row with $inc, so two app
// instances add up; a kind past maxRows rows folds into the single "other" row.
export function createProblemRepo(models, connection) {
  const { Problem, AuditLog } = models;

  async function upsert(e, { fingerprint, kind, area, errName, errCode }) {
    await Problem.updateOne(
      { fingerprint },
      {
        $inc: { count: e.count },
        $max: { lastSeenAt: e.lastAt, expireAt: new Date(e.lastAt.getTime() + KEEP_MS) },
        $min: { firstSeenAt: e.firstAt },
        $set: { lastRequestId: e.lastRequestId ?? null },
        $setOnInsert: { kind, area, errName, errCode, seenAt: null },
        ...(e.people.length ? { $addToSet: { people: { $each: e.people } } } : {}),
      },
      { upsert: true },
    );
    if (e.people.length) {
      await Problem.updateOne({ fingerprint, [`people.${PEOPLE_CAP}`]: op({ $exists: true }) }, { $push: { people: { $each: [], $slice: PEOPLE_CAP } } });
    }
  }

  return {
    list: () => Problem.find({}, null, { sort: { lastSeenAt: -1, _id: -1 }, limit: 100 }).lean(),

    // Not seen yet, or happened again since it was seen
    countUnseen: () => Problem.countDocuments({ $or: [{ seenAt: null }, { $expr: op({ $gt: ['$lastSeenAt', '$seenAt'] }) }] }),

    // Seen, with its audit row, in one transaction; null when there is no such row
    markSeen: ({ id, now, actor, requestId }) =>
      withBookingTxn(connection, async (session) => {
        const row = await Problem.findOneAndUpdate({ _id: id }, { seenAt: now }, { session, returnDocument: 'after' }).lean();
        if (!row) return null;
        await AuditLog.create([auditRow({ now, actor, action: 'problem.seen', entityType: 'problem', entityId: row._id, changes: { seenAt: [null, now] }, requestId })], { session });
        return row;
      }),

    async bump(e) {
      const exists = await Problem.exists({ fingerprint: e.fingerprint });
      if (!exists && (await Problem.countDocuments()) >= e.maxRows) {
        return upsert(e, { fingerprint: OTHER_FINGERPRINT, kind: 'other', area: 'other', errName: null, errCode: null });
      }
      return upsert(e, e);
    },
  };
}
