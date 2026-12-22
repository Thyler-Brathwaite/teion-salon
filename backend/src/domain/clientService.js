import { domainError } from './domainErrors.js';
import { eligibilityOf } from './eligibility.js';
import { linkWorks } from './regularsLinkService.js';
import { nextClientStatus, nextClientTier } from './stateMachines.js';
import { decodeCursor, encodeCursor, filterHashOf } from '../lib/cursor.js';
import { auditRow, outboxRow } from './records.js';
import { serviceUnavailable } from '../lib/errors.js';

const CONSENT_VERSION = 'consent-2026-10-30'; // the wording in 12 §4.1 (F3-C)

// Merged and anonymized records are gone for owner writes, as for booking and
// standby: editing an anonymized one would restore what was erased (02 §4).
const isGone = (client) => !client || Boolean(client.mergedIntoId) || Boolean(client.anonymizedAt);

// The only writer of client documents for customer-initiated changes (B4).
// bookings: the BookingService, which cancels a deleted account's upcoming
// appointments inside the anonymize transaction.
export function createClientService({ repos, directory, clock, config, bookings, hooks = {} }) {
  const clients = repos.clients;
  const booking = repos.booking;

  // Identity, the client record (if any) and whether they may book right now.
  // A directory failure only costs the email; /me still answers.
  async function getMe({ clerkUserId }) {
    const now = clock.now();
    const client = await clients.findByClerkUserId(clerkUserId);
    const { settings } = await booking.loadContext();
    let email = client?.email ?? null;
    if (!client) {
      email = await directory.getVerifiedEmail(clerkUserId).catch(() => null);
    }
    const window = client?.tier === 'new' ? await booking.openWindowFacts(now, undefined, client._id) : null;
    const upcomingCount = client ? await booking.countUpcoming(client._id, now) : 0;
    // Owner = OWNER_CLERK_USER_IDS, never Clerk metadata (OD-20). /admin still authorizes every call.
    const isOwner = config.ownerUserIds.includes(clerkUserId);
    return { user: { id: clerkUserId, email, isOwner }, client, eligibility: eligibilityOf({ client, window, upcomingCount, settings }) };
  }

  // Read with the join's own session, so the link and the client are one moment. Nothing is written to the link:
  // many people joining at once must not wait for each other.
  async function requireWorkingLink(code, now, session) {
    if (!linkWorks(await repos.regularsLink.find(session), code, now)) throw domainError('JOIN_LINK_OFF');
  }

  // With a joinCode (the regulars' link, 01 §3.58) they are approved and Returning at once, and nobody is emailed
  async function apply({ clerkUserId, firstName, lastName, phone, notes = '', joinCode, idempotency, requestId, respond }) {
    const now = clock.now();
    let verifiedEmail;
    try {
      verifiedEmail = await directory.getVerifiedEmail(clerkUserId);
    } catch {
      throw serviceUnavailable();
    }

    const actor = { type: 'client', clerkUserId };
    const joining = joinCode !== undefined;
    const status = joining ? 'approved' : 'pending';
    return clients.transaction(async (session) => {
      if (joining) await requireWorkingLink(joinCode, now, session);
      const email = verifiedEmail && !(await clients.emailTaken(verifiedEmail, session)) ? verifiedEmail : null;
      await hooks.beforeApplicationInsert?.();
      const client = await clients.insertClient(
        {
          clerkUserId,
          email,
          phone,
          firstName,
          lastName,
          status,
          tier: joining ? 'returning' : 'new',
          source: 'self_signup',
          joinedByLinkAt: joining ? now : null,
          application: { submittedAt: now, notes, consentAt: now, consentVersion: CONSENT_VERSION },
          createdAt: now,
          updatedAt: now,
        },
        session,
      );
      if (config.ownerNotifyEmail && !joining) {
        await clients.insertOutbox(
          [
            outboxRow({
              eventType: 'client.application_received',
              dedupeKey: `client.application_received:${client._id}:owner`,
              kind: 'owner',
              email: config.ownerNotifyEmail,
              templateData: { clientId: String(client._id) },
              now,
            }),
          ],
          session,
        );
      }
      const changes = { status: [null, status], ...(joining ? { tier: [null, 'returning'] } : {}) };
      await clients.insertAudit(auditRow({ now, actor, action: joining ? 'client.join' : 'client.apply', entityType: 'client', entityId: client._id, changes, requestId }), session);
      const body = respond({ client });
      await idempotency.complete(201, body, session);
      return { client, body };
    });
  }

  // Someone who already has a record uses the link. It never undoes Teion's decision: a rejected or suspended
  // client, like one who is already Returning, is answered as they are.
  async function joinWithLink({ clerkUserId, code, requestId }) {
    const now = clock.now();
    return clients.transaction(async (session) => {
      await requireWorkingLink(code, now, session);
      const current = await clients.findByClerkUserId(clerkUserId, session);
      if (isGone(current)) throw domainError('NOT_FOUND');
      const waiting = current.status === 'pending';
      if (!waiting && !(current.status === 'approved' && current.tier === 'new')) return current;

      const from = { status: current.status, tier: current.tier };
      const to = { status: waiting ? nextClientStatus(current.status, 'approve') : current.status, tier: nextClientTier(current.tier, 'set_returning') };
      await hooks.beforeClientStatusWrite?.();
      const client = await clients.transition(current._id, from, { ...to, joinedByLinkAt: now, updatedAt: now }, session);
      const changes = Object.fromEntries(['status', 'tier'].filter((key) => from[key] !== to[key]).map((key) => [key, [from[key], to[key]]]));
      await clients.insertAudit(auditRow({ now, actor: { type: 'client', clerkUserId }, action: 'client.join', entityType: 'client', entityId: client._id, changes, requestId }), session);
      return client;
    });
  }

  async function updateProfile({ clerkUserId, fields }) {
    const now = clock.now();
    return clients.transaction(async (session) => {
      const client = await clients.updateProfile(clerkUserId, { ...fields, updatedAt: now }, session);
      if (!client) throw domainError('NOT_FOUND');
      return client;
    });
  }

  // ---- Owner client management ----

  async function list({ q, status, tier, limit, cursor }) {
    const hash = filterHashOf({ q: q ?? null, status: status ?? null, tier: tier ?? null });
    const after = cursor ? decodeCursor(cursor, hash) : null;
    const rows = await clients.list({ q, status, tier, after, limit: limit + 1 });
    const data = rows.slice(0, limit);
    const last = data[data.length - 1];
    const nextCursor = rows.length > limit ? encodeCursor({ at: last.createdAt, id: String(last._id) }, hash) : null;
    return { data, nextCursor };
  }

  async function detail(id) {
    const client = await clients.findById(id);
    if (!client || client.mergedIntoId) throw domainError('NOT_FOUND');
    return { client, possibleMatches: await clients.possibleMatches(client) };
  }

  // With an idempotency handle (B6c, CLI-16) the response is stored in the same transaction
  async function createWalkIn({ actor, fields, requestId, idempotency, respond }) {
    const now = clock.now();
    return clients.transaction(async (session) => {
      // A taken email is stored as null, like an application (the owner still sees a phone match)
      const email = fields.email && !(await clients.emailTaken(fields.email, session)) ? fields.email : null;
      const client = await clients.insertClient(
        {
          firstName: fields.firstName,
          lastName: fields.lastName,
          phone: fields.phone ?? null,
          email,
          ownerNotes: fields.ownerNotes ?? '',
          clerkUserId: null,
          status: 'approved',
          tier: fields.tier,
          source: 'admin_created',
          createdAt: now,
          updatedAt: now,
        },
        session,
      );
      await clients.insertAudit(
        auditRow({ now, actor, action: 'client.create', entityType: 'client', entityId: client._id, changes: { status: [null, 'approved'], tier: [null, fields.tier] }, requestId }),
        session,
      );
      if (!idempotency) return client;
      const body = respond(client);
      await idempotency.complete(201, body, session);
      return { client, body };
    });
  }

  async function update({ actor, id, version, fields, requestId }) {
    const now = clock.now();
    return clients.transaction(async (session) => {
      const existing = await clients.findById(id, session);
      if (isGone(existing)) throw domainError('NOT_FOUND');
      let client;
      try {
        client = await clients.updateIfVersion(id, version, { ...fields, updatedAt: now }, session);
      } catch (err) {
        if (err.code === 11000) throw domainError('VALIDATION_FAILED', { fields: [{ location: 'body', path: 'email', message: 'That email belongs to another client' }] });
        throw err;
      }
      if (!client) throw domainError((await clients.findById(id, session)) ? 'VERSION_CONFLICT' : 'NOT_FOUND');
      await clients.insertAudit(
        auditRow({ now, actor, action: 'client.update', entityType: 'client', entityId: client._id, changes: { fields: Object.keys(fields) }, requestId }),
        session,
      );
      return client;
    });
  }

  // Rendered from the client record at send time: the row carries the id only
  const clientEmailRows = (eventType, client, now) =>
    client.email
      ? [
          outboxRow({
            eventType,
            dedupeKey: `${eventType}:${client._id}:v${client.version}:client`,
            kind: 'client',
            email: client.email,
            templateData: { clientId: String(client._id) },
            now,
          }),
        ]
      : [];

  // One status change = one transaction with one audit row (and maybe an email row)
  async function changeStatus({ actor, id, action, reason, requestId }) {
    const now = clock.now();
    const { client, upcoming } = await clients.transaction(async (session) => {
      const current = await clients.findById(id, session);
      if (isGone(current)) throw domainError('NOT_FOUND');
      const to = nextClientStatus(current.status, action);
      const fields = { status: to, updatedAt: now };
      if (action === 'approve' || action === 'reject') fields.decision = { at: now, byClerkUserId: actor.clerkUserId, reason: reason ?? '' };
      if (action === 'reopen') fields.decision = null;
      await hooks.beforeClientStatusWrite?.();
      const updated = await clients.transition(id, { status: current.status }, fields, session);
      if (action === 'approve') await clients.insertOutbox(clientEmailRows('client.approved', updated, now), session);
      if (action === 'reject') await clients.insertOutbox(clientEmailRows('client.rejected', updated, now), session);
      await clients.insertAudit(
        auditRow({ now, actor, action: `client.${action}`, entityType: 'client', entityId: updated._id, changes: { status: [current.status, to], ...(reason ? { reason } : {}) }, requestId }),
        session,
      );
      return { client: updated, upcoming: action === 'suspend' ? await clients.upcomingAppointments(updated._id, now, session) : null };
    });
    const { settings } = await booking.loadContext();
    return { client, upcoming, now, settings };
  }

  async function changeTier({ actor, id, tier, requestId }) {
    const now = clock.now();
    return clients.transaction(async (session) => {
      const current = await clients.findById(id, session);
      if (isGone(current)) throw domainError('NOT_FOUND');
      const to = nextClientTier(current.tier, tier === 'new' ? 'set_new' : 'set_returning');
      const client = await clients.transition(id, { tier: current.tier }, { tier: to, updatedAt: now }, session);
      await clients.insertAudit(
        auditRow({ now, actor, action: 'client.tier', entityType: 'client', entityId: client._id, changes: { tier: [current.tier, to] }, requestId }),
        session,
      );
      return client;
    });
  }

  // ---- Clerk webhooks ----

  const WEBHOOK_KEEP_MS = 30 * 24 * 3_600_000;

  const verifiedPrimaryEmail = (data) => {
    const primary = (data.email_addresses ?? []).find((e) => e.id === data.primary_email_address_id);
    return primary?.verification?.status === 'verified' && primary.email_address ? String(primary.email_address).trim().toLowerCase() : null;
  };

  // The dedupe row and the effect commit together, so a crash redelivers cleanly.
  async function applyClerkEvent({ eventId, event, requestId }) {
    const now = clock.now();
    let cancelledDates = [];
    try {
      await clients.transaction((session) => applyOnce(session));
    } catch (err) {
      // A concurrent delivery of the same event committed first: nothing left to do
      if (err.code === 11000 && err.keyPattern?.eventId) return;
      throw err;
    }
    await bookings.afterErasure(cancelledDates);

    async function applyOnce(session) {
      cancelledDates = []; // a retried attempt starts over
      if (await clients.webhookEventSeen('clerk', eventId, session)) return;
      await hooks.beforeWebhookDedupeInsert?.();
      await clients.insertWebhookEvent({ provider: 'clerk', eventId, receivedAt: now, expiresAt: new Date(now.getTime() + WEBHOOK_KEEP_MS) }, session);
      const clerkUserId = event.data?.id;
      if (event.type === 'user.updated' && clerkUserId) {
        const email = verifiedPrimaryEmail(event.data);
        // An email another client holds is left alone (the owner sees it as a possible match)
        if (email && !(await clients.emailHeldByOther(email, clerkUserId, session))) {
          await hooks.beforeWebhookEmailWrite?.();
          try {
            await clients.setEmailByClerkUserId(clerkUserId, email, now, session);
          } catch (err) {
            // Taken between the check and the write: Clerk redelivers and the check then skips it
            if (err.code === 11000) throw domainError('BOOKING_BUSY_RETRY');
            throw err;
          }
        }
      } else if (event.type === 'user.deleted' && clerkUserId) {
        const before = await clients.anonymizeByClerkUserId(clerkUserId, now, session);
        if (before) {
          await repos.standby.removeWaitingForClient(before._id, session);
          cancelledDates = await bookings.eraseAppointments({ clientId: before._id, now, requestId }, session);
          await clients.insertAudit(
            auditRow({ now, actor: { type: 'system' }, action: 'client.anonymize', entityType: 'client', entityId: before._id, changes: { anonymizedAt: [null, now] }, requestId }),
            session,
          );
        }
      }
      await hooks.afterWebhookEffect?.();
    }
  }

  return { applyClerkEvent, getMe, apply, joinWithLink, updateProfile, list, detail, createWalkIn, update, changeStatus, changeTier };
}
