import { withBookingTxn } from './transaction.js';
import { domainError } from '../domain/domainErrors.js';

const ONLY = { _id: 'regulars' }; // a singleton

// The regulars' link (01 §3.58): the one document holding its code, and the audit rows written with it.
export function createRegularsLinkRepo(models, connection) {
  const { RegularsLink, AuditLog } = models;

  return {
    transaction: (work) => withBookingTxn(connection, work),

    find: (session) => RegularsLink.findOne(ONLY, null, { session }).lean(),

    // Two first links made at once: the loser hears that it changed
    async replace({ code, expiresAt }, session) {
      try {
        return await RegularsLink.findOneAndUpdate(ONLY, { code, on: true, expiresAt }, { session, upsert: true, returnDocument: 'after' }).lean();
      } catch (err) {
        if (err.code === 11000) throw domainError('VERSION_CONFLICT');
        throw err;
      }
    },

    setOn: ({ on, expiresAt }, session) => RegularsLink.findOneAndUpdate(ONLY, { on, expiresAt }, { session, returnDocument: 'after' }).lean(),

    insertAudit: (row, session) => AuditLog.create([row], { session }),
  };
}
