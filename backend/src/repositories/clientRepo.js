import mongoose from 'mongoose';
import { domainError } from '../domain/domainErrors.js';
import { withBookingTxn } from './transaction.js';

// sanitizeFilter is on, so operators built here from server values are trusted
const op = (operators) => mongoose.trusted(operators);
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The search rule shared by the client list and the owner's appointments search (ADM-06): a name, phone or
// email that starts with q, or a phone holding q's digits (3 or more). q is always taken literally.
function searchCondition(q) {
  const prefix = new RegExp(`^${escapeRegex(q)}`, 'i');
  const or = [{ firstName: prefix }, { lastName: prefix }, { phone: prefix }, { email: prefix }];
  // Phones are stored as +1868...; match the digits however they were typed
  const digits = q.replace(/[\s\-().+]/g, '');
  if (digits.length >= 3 && /^\d+$/.test(digits)) or.push({ phone: new RegExp(escapeRegex(digits)) });
  return { $or: or };
}

// Reads and writes of client documents (and the audit/outbox rows written with
// them). Window membership and booking collections stay in bookingRepo.
export function createClientRepo(models, connection) {
  const { Client, Appointment, Outbox, AuditLog, WebhookEvent } = models;

  return {
    transaction: (work) => withBookingTxn(connection, work),

    findByClerkUserId: (clerkUserId, session) => Client.findOne({ clerkUserId }, null, { session }).lean(),

    emailTaken: async (email, session) => Boolean(await Client.exists({ email }).session(session)),

    // A duplicate clerkUserId means the user already applied; a duplicate email
    // means a concurrent record took it after our check, so the caller retries
    // (the retry then stores null).
    async insertClient(doc, session) {
      try {
        const [created] = await Client.create([doc], { session });
        return created.toObject();
      } catch (err) {
        if (err.code === 11000) {
          if (err.keyPattern?.email || /email/.test(err.message ?? '')) throw domainError('BOOKING_BUSY_RETRY');
          throw domainError('APPLICATION_EXISTS');
        }
        throw err;
      }
    },

    updateProfile: (clerkUserId, fields, session) =>
      Client.findOneAndUpdate({ clerkUserId }, { ...fields, $inc: { version: 1 } }, { session, returnDocument: 'after' }).lean(),

    findById: (id, session) => Client.findById(id, null, { session }).lean(),

    // Everyone with an account who hasn't been erased (after a restore; restoreService)
    linkedClerkUserIds: async () => (await Client.find({ clerkUserId: op({ $type: 'string' }), anonymizedAt: null }, { clerkUserId: 1 }).lean()).map((c) => c.clerkUserId),

    // Owner list: newest first, keyset on (createdAt, _id). Merged records are hidden.
    async list({ q, status, tier, after, limit }, session) {
      const filter = { mergedIntoId: null };
      if (status) filter.status = status;
      if (tier) filter.tier = tier;
      const and = [];
      if (q) and.push(searchCondition(q));
      if (after) and.push({ $or: [{ createdAt: op({ $lt: after.at }) }, { createdAt: after.at, _id: op({ $lt: after.id }) }] });
      if (and.length) filter.$and = and;
      return Client.find(filter, null, { session, sort: { createdAt: -1, _id: -1 }, limit }).lean();
    },

    // The ids of every client the search matches (the owner's appointments search, B6B-B)
    async searchIds(q) {
      const rows = await Client.find(searchCondition(q), { _id: 1 }).lean();
      return rows.map((r) => r._id);
    },

    possibleMatches(client, session) {
      const alternatives = [];
      if (client.email) alternatives.push({ email: client.email });
      if (client.phone) alternatives.push({ phone: client.phone });
      if (!alternatives.length) return Promise.resolve([]);
      return Client.find({ _id: op({ $ne: client._id }), mergedIntoId: null, $or: alternatives }, null, { session, sort: { createdAt: -1 }, limit: 10 }).lean();
    },

    // Conditional on the version the owner saw. Null when it moved on (or is gone).
    updateIfVersion: (id, version, fields, session) =>
      Client.findOneAndUpdate({ _id: id, version }, { ...fields, $inc: { version: 1 } }, { session, returnDocument: 'after' }).lean(),

    // Conditional on the current status/tier. Writing bookingSeq makes this
    // conflict with an in-flight booking's guard (CLI-07b).
    async transition(id, from, fields, session) {
      const { matchedCount } = await Client.updateOne({ _id: id, ...from }, { ...fields, $inc: { version: 1, bookingSeq: 1 } }, { session });
      if (!matchedCount) throw domainError('INVALID_STATE_TRANSITION');
      return Client.findById(id, null, { session }).lean();
    },

    upcomingAppointments: (clientId, now, session) =>
      Appointment.find({ clientId, status: 'confirmed', endAt: op({ $gt: now }) }, null, { session, sort: { startAt: 1 } }).lean(),

    insertOutbox: (rows, session) => (rows.length ? Outbox.insertMany(rows, { session }) : Promise.resolve()),

    insertAudit: (row, session) => AuditLog.create([row], { session }),

    // Webhook dedupe. A duplicate-key error would abort the transaction, so look first;
    // a concurrent duplicate still fails the unique index (the service treats that as seen).
    webhookEventSeen: async (provider, eventId, session) => Boolean(await WebhookEvent.exists({ provider, eventId }).session(session)),
    insertWebhookEvent: (row, session) => WebhookEvent.create([row], { session }),

    // Another client (not this one) already holds the email
    emailHeldByOther: async (email, clerkUserId, session) => Boolean(await Client.exists({ email, clerkUserId: op({ $ne: clerkUserId }) }).session(session)),

    // Null when there is no such client or the email is already that value
    setEmailByClerkUserId: (clerkUserId, email, now, session) =>
      Client.findOneAndUpdate({ clerkUserId, email: op({ $ne: email }) }, { email, updatedAt: now, $inc: { version: 1 } }, { session, returnDocument: 'after' }).lean(),

    // Null when there is no linked client (an anonymized client has no clerkUserId)
    async anonymizeByClerkUserId(clerkUserId, now, session) {
      const before = await Client.findOneAndUpdate(
        { clerkUserId, anonymizedAt: null },
        {
          firstName: 'Deleted',
          lastName: 'client',
          email: null,
          phone: null,
          clerkUserId: null,
          ownerNotes: '',
          anonymizedAt: now,
          updatedAt: now,
          $inc: { version: 1 },
        },
        { session, returnDocument: 'before' },
      ).lean();
      // Application notes are free text too (only clients who applied have an application)
      if (before?.application) await Client.updateOne({ _id: before._id }, { 'application.notes': '' }, { session });
      // The owner's reason for approving or rejecting is free text too
      if (before?.decision) await Client.updateOne({ _id: before._id }, { 'decision.reason': '' }, { session });
      // Outbox rows hold only ids and the recipient address: erase the address too. Matched by the client's ids
      // as well as the current address, so rows sent while they had another address go too (CLI-12f)
      if (before) {
        const appointmentIds = (await Appointment.find({ clientId: before._id }, { _id: 1 }, { session }).lean()).map((a) => String(a._id));
        const theirs = [{ 'templateData.clientId': String(before._id) }, { 'templateData.appointmentId': op({ $in: appointmentIds }) }];
        if (before.email) theirs.push({ 'recipient.email': before.email });
        await Outbox.updateMany({ 'recipient.kind': 'client', $or: theirs }, { 'recipient.email': null }, { session });
      }
      return before;
    },
  };
}
