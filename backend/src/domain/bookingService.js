import { evaluateBookingRules } from './bookingRules.js';
import { checkAnswers, combinedService } from './serviceGroups.js';
import { cancellationDecision } from './cancellationPolicy.js';
import { claimKeys, overlaps } from './claims.js';
import { addDays, isAligned, salonDateOf, startOfSalonDay, wholeSalonDays } from './time.js';
import { fixedHolidayOn, fixedHolidaysBetween } from './publicHolidays.js';
import { historyQuery, ownerListQuery, pageOf } from './history.js';
import { domainError } from './domainErrors.js';
import { auditRow, outboxRow } from './records.js';
import { nextAppointmentStatus, nextClientTier } from './stateMachines.js';

// The only writer of appointments, claims, holds and closures (07 §1.4).
// Each operation is one transaction; anything outside the database (cache
// invalidation, test hooks) runs only after commit, so a retried transaction
// never repeats it.

const UNKNOWN_SERVICE = { active: false, durationMinutes: 0, bufferAfterMinutes: 0 };

const snapshotOf = (service) => ({
  serviceId: service._id,
  name: service.name,
  durationMinutes: service.durationMinutes,
  bufferAfterMinutes: service.bufferAfterMinutes,
  priceCents: service.priceCents,
  currency: service.currency,
  kind: service.kind ?? 'service',
  serviceVersion: service.version,
  group: service.group ?? null,
  priceType: service.priceType ?? 'fixed',
  shortestMinutes: service.shortestMinutes ?? null,
});

export function createBookingService({ repos, clock, config, hooks = {}, onWrite = () => {} }) {
  const db = repos.booking;

  // Client and owner rows for one event. The client row needs an email and
  // notifyClient; the owner row needs OWNER_NOTIFY_EMAIL. The email is rendered
  // from the appointment at send time, so the row carries its id only.
  function outboxRows(eventType, appointment, client, { notifyClient, now }) {
    const templateData = { appointmentId: String(appointment._id) };
    // One key per event occurrence: the version changes with every write, so a
    // second reschedule gets its own row (B5 uses this as the provider's
    // idempotency key, so retries of the same occurrence still dedupe).
    const row = (kind, email) =>
      outboxRow({
        eventType,
        dedupeKey: `${eventType}:${appointment._id}:v${appointment.version}:${kind}`,
        kind,
        email,
        templateData,
        now,
      });
    const rows = [];
    if (notifyClient && client.email) rows.push(row('client', client.email));
    if (config.ownerNotifyEmail) rows.push(row('owner', config.ownerNotifyEmail));
    return rows;
  }

  const audit = (now, actor, action, entityId, changes, requestId, entityType = 'appointment') =>
    auditRow({ now, actor, action, entityType, entityId, changes, requestId });

  // salonDates: the days whose availability changed (for the month cache)
  async function committed(result, salonDates) {
    onWrite({ salonDates });
    await hooks.afterCommit?.();
    return result;
  }

  // Throws the 04 §3 rule-2/3 error for a client that failed the approval guard.
  async function rejectClient(actor, filter, session) {
    const existing = await db.findClient(filter, session);
    if (!existing || existing.mergedIntoId || (actor.type === 'owner' && existing.anonymizedAt)) throw actor.type === 'owner' ? domainError('NOT_FOUND') : domainError('CLIENT_NOT_APPROVED', { status: null });
    throw domainError('CLIENT_NOT_APPROVED', { status: existing.status });
  }

  // Claims an appointment's block. Expired holds in range are cleared first (03
  // §4); an owner booking with holdId converts that hold, re-pointing its claims
  // so the slot is never unclaimed, and inserts only the missing granules.
  async function claimFor(appointment, { holdId = null, now, granularity }, session) {
    const { startAt, blockEndAt } = appointment;
    await db.clearExpiredHoldClaims(startAt, blockEndAt, now, session);
    let kept = new Set();
    if (holdId) {
      // A stale holdId from another time must not free that held slot (04 §3 rule 11)
      const held = await db.findHold(holdId, session);
      if (held && !overlaps({ startAt: held.startAt, endAt: held.blockEndAt }, { startAt, endAt: blockEndAt })) {
        throw domainError('VALIDATION_FAILED', { fields: [{ location: 'body', path: 'holdId', message: 'The hold is for a different time' }] });
      }
      if (!(await db.convertHold({ holdId, appointmentId: appointment._id, now }, session))) throw domainError('HOLD_NOT_ACTIVE', { holdId });
      kept = await db.repointHoldClaims({ holdId, appointmentId: appointment._id, startAt, blockEndAt }, session);
    }
    const missing = claimKeys(startAt, blockEndAt, granularity).filter((key) => !kept.has(key.getTime()));
    await db.insertClaims(missing, 'appointment', appointment._id, null, session);
  }

  // actor: { type: 'client' | 'owner', clerkUserId }. The customer's client is
  // resolved from their Clerk ID; the owner names a clientId. `respond` builds
  // the response body, stored with the idempotency record in the transaction.
  async function createAppointment({
    actor,
    clientId,
    serviceId,
    serviceIds = null,
    lengthMinutes = null,
    startAt,
    overrides = [],
    notifyClient = true,
    ownerNotes = '',
    clientNotes = '',
    hair = null,
    consultFor = null,
    standbyEntryId = null,
    holdId = null,
    idempotency,
    requestId,
    respond,
  }) {
    const now = clock.now();
    await hooks.beforeTransaction?.();
    const result = await db.transaction(async (session) => {
      const filter = actor.type === 'client' ? { clerkUserId: actor.clerkUserId } : { _id: clientId };
      const client = await db.guardClient(filter, session);
      if (!client) await rejectClient(actor, filter, session);

      const { settings, weeklyHours } = await db.loadContext(session);
      // Owner bookings may hold several services and a set length (P1-I); clients book one service
      const services = [];
      for (const id of serviceIds ?? [serviceId]) services.push((await db.findService(id, session)) ?? UNKNOWN_SERVICE);
      const service = combinedService(services, lengthMinutes);
      const newClientWindow = client.tier === 'new' ? await db.openWindowFacts(now, session, client._id) : null;
      // Converting Teion's active hold at the same start skips the notice, as the hold did (OD-17 B)
      const held = holdId && actor.type === 'owner' ? await db.findHold(holdId, session) : null;
      const noticeWaived = Boolean(held && held.status === 'active' && held.expiresAt > now && held.startAt.getTime() === startAt.getTime());
      const reservation = evaluateBookingRules({
        now,
        noticeWaived,
        settings,
        weeklyHours,
        actor: actor.type,
        client,
        newClientWindow,
        service,
        startAt,
        upcomingCount: await db.countUpcoming(client._id, now, session),
        overrides,
      });
      const forService = consultFor?.serviceId ? await db.findService(consultFor.serviceId, session) : null;
      checkAnswers({ service, hair, consultFor, forService, actor: actor.type });

      const appointment = await db.insertAppointment(
        {
          clientId: client._id,
          resourceId: 'teion',
          service: snapshotOf(services[0]),
          extraServices: services.slice(1).map(snapshotOf),
          lengthMinutes: service.durationMinutes,
          lengthSetByOwner: lengthMinutes !== null,
          startAt: reservation.startAt,
          endAt: reservation.endAt,
          blockEndAt: reservation.blockEndAt,
          salonDate: reservation.salonDate,
          timezone: settings.timezone,
          status: 'confirmed',
          source: actor.type === 'client' ? 'customer' : standbyEntryId ? 'admin_from_standby' : 'admin',
          createdBy: { actorType: actor.type, clerkUserId: actor.clerkUserId },
          policyOverrides: reservation.policyOverrides,
          cancellationPolicy: { afterBookingHours: settings.cancellationPolicy.afterBookingHours, beforeAppointmentHours: settings.cancellationPolicy.beforeAppointmentHours },
          newClientWindowId: reservation.takesWindowPlace ? newClientWindow.windowId : null,
          ownerNotes,
          clientNotes,
          hair: hair && Object.keys(hair).length > 0 ? hair : null,
          consultFor: consultFor ? { groups: consultFor.groups, serviceId: consultFor.serviceId ?? null, oneVisit: consultFor.oneVisit ?? null } : null,
          standbyEntryId,
          createdAt: now,
          updatedAt: now,
        },
        session,
      );

      if (reservation.takesWindowPlace) await hooks.beforeWindowPlace?.();
      if (reservation.takesWindowPlace && !(await db.takeWindowPlace({ windowId: newClientWindow.windowId, clientId: client._id }, session))) {
        throw domainError('LIMIT_REACHED', { limit: 'new_client_window' });
      }

      if (standbyEntryId && !(await db.bookStandbyEntry({ entryId: standbyEntryId, clientId: client._id, appointmentId: appointment._id, now }, session))) {
        throw domainError('INVALID_STATE_TRANSITION', { standbyEntryId });
      }

      await hooks.beforeClaimInsert?.();
      await claimFor(appointment, { holdId, now, granularity: settings.slotGranularityMinutes }, session);
      await hooks.afterClaimInsert?.();

      await db.insertOutbox(outboxRows('appointment.created', appointment, client, { notifyClient, now }), session);
      await hooks.afterOutboxInsert?.();
      // The note's text never goes into the audit log, only the fact that there is one
      const changes = { status: [null, 'confirmed'], startAt: [null, appointment.startAt.toISOString()], policyOverrides: reservation.policyOverrides, ...(clientNotes ? { clientNotes: true } : {}), ...(appointment.hair ? { hair: true } : {}), ...(appointment.consultFor ? { consultFor: true } : {}) };
      await db.insertAudit(
        audit(now, actor, 'appointment.create', appointment._id, changes, requestId),
        session,
      );

      const body = respond({ appointment, client, settings, now });
      await idempotency.complete(201, body, session);
      return { appointment, client, settings, body };
    });
    return committed(result, [result.appointment.salonDate]);
  }

  // The writes of one cancel, shared by a cancel and a closure that cancels what it covers (follow-up D):
  // status, claims, the new-client place, outbox rows and the audit row, all in the caller's transaction.
  async function cancelInSession({ found, actor, reason, notifyClient, late, cause = null, caller = null, now, requestId }, session) {
    const cancellation = { at: now, byActorType: actor.type, byClerkUserId: actor.clerkUserId, reason, late, ...(cause ? { cause } : {}) };
    await hooks.beforeStateWrite?.();
    const appointment = await db.updateAppointment({ _id: found._id, status: 'confirmed' }, { status: 'cancelled', cancellation, updatedAt: now }, session);
    if (!appointment) throw domainError('INVALID_STATE_TRANSITION', { from: 'unknown', action: 'cancel' });
    await db.releaseClaims('appointment', appointment._id, session);
    // Whatever the window's active flag or dates (a deactivated window still frees the place)
    // The client write first, so a concurrent rebook of the same client serializes with this release.
    if (appointment.newClientWindowId) {
      await db.touchClient(appointment.clientId, session);
      await db.releaseWindowPlaceIfUnused({ windowId: appointment.newClientWindowId, clientId: appointment.clientId }, session);
    }

    const client = caller ?? (await db.findClient({ _id: appointment.clientId }, session));
    await db.insertOutbox(outboxRows('appointment.cancelled', appointment, client, { notifyClient, now }), session);
    await db.insertAudit(audit(now, actor, 'appointment.cancel', appointment._id, { status: ['confirmed', 'cancelled'], late: [null, late], ...(cause ? { cause: [null, cause] } : {}) }, requestId), session);
    return { appointment, client };
  }

  // Customers: their own appointment only (else 404), and only inside the 48 h /
  // 48 h window. The owner can always cancel a confirmed appointment.
  async function cancelAppointment({ actor, appointmentId, reason = '', notifyClient = true, idempotency, requestId, respond }) {
    const now = clock.now();
    const result = await db.transaction(async (session) => {
      const { settings } = await db.loadContext(session);
      const owner = actor.type === 'owner';
      const caller = owner ? null : await db.findClient({ clerkUserId: actor.clerkUserId }, session);
      const found = owner || caller ? await db.findAppointment(owner ? { _id: appointmentId } : { _id: appointmentId, clientId: caller._id }, session) : null;
      if (!found) throw domainError('NOT_FOUND');
      nextAppointmentStatus(found.status, 'cancel'); // 409 unless confirmed

      const decision = cancellationDecision(found, now, settings.cancellationPolicy);
      if (!owner && !decision.allowed) {
        throw domainError('CANCELLATION_WINDOW_CLOSED', { reason: decision.reason, phone: settings.salonPhone });
      }

      const { appointment, client } = await cancelInSession({ found, actor, reason, notifyClient, late: !decision.allowed, caller, now, requestId }, session);

      const body = respond({ appointment, client, settings, now });
      await idempotency.complete(200, body, session);
      return { appointment, client, settings, body };
    });
    return committed(result, [result.appointment.salonDate]);
  }

  // Clerk user.deleted (owner decision 2026-10-27, 01 §3). Runs inside the
  // caller's anonymize transaction. Appointment rows stay for accounting, but
  // the free text about the person goes (owner notes, reasons given for
  // cancelling). Then the client's confirmed appointments that haven't started
  // are cancelled (one in progress is left alone), releasing their claims and
  // new-client place. Owner email only; the client's address is being erased.
  // Returns the changed salon dates for afterErasure.
  async function eraseAppointments({ clientId, now, requestId }, session) {
    // First, so the cancellations below keep their system reason
    await db.eraseAppointmentText(clientId, session);
    const actor = { type: 'system' };
    const salonDates = [];
    for (const found of await db.findUpcoming(clientId, now, session)) {
      const cancellation = { at: now, byActorType: 'system', byClerkUserId: null, reason: 'Client account deleted', late: false };
      const appointment = await db.updateAppointment({ _id: found._id, status: 'confirmed' }, { status: 'cancelled', cancellation, updatedAt: now }, session);
      // A snapshot transaction can't see it change under it (that's a write conflict and a retry)
      if (!appointment) continue;
      await db.releaseClaims('appointment', appointment._id, session);
      if (appointment.newClientWindowId) {
        await db.touchClient(appointment.clientId, session);
        await db.releaseWindowPlaceIfUnused({ windowId: appointment.newClientWindowId, clientId: appointment.clientId }, session);
      }
      await db.insertOutbox(outboxRows('appointment.cancelled', appointment, { email: null }, { notifyClient: false, now }), session);
      await db.insertAudit(audit(now, actor, 'appointment.cancel', appointment._id, { status: ['confirmed', 'cancelled'], reason: cancellation.reason }, requestId), session);
      salonDates.push(appointment.salonDate);
    }
    return salonDates;
  }

  // After the erasure transaction commits: refresh the month cache for those days
  const afterErasure = (salonDates) => (salonDates.length ? committed(null, salonDates) : null);

  // Owner only (confirmed). Same rules as booking except eligibility, service
  // status and the cap (kind 'reschedule'); the snapshot keeps the booked
  // length. Old claims are released and new ones inserted in one transaction,
  // so moving onto its own old time never conflicts with itself (RSC-02b).
  async function rescheduleAppointment({ actor, appointmentId, startAt, overrides = [], notifyClient = true, idempotency, requestId, respond }) {
    const now = clock.now();
    const result = await db.transaction(async (session) => {
      const { settings, weeklyHours } = await db.loadContext(session);
      const found = await db.findAppointment({ _id: appointmentId }, session);
      if (!found) throw domainError('NOT_FOUND');
      nextAppointmentStatus(found.status, 'reschedule');

      const reservation = evaluateBookingRules({
        kind: 'reschedule',
        now,
        settings,
        weeklyHours,
        actor: actor.type,
        client: null,
        newClientWindow: null,
        // The block it holds, never the services' current (or snapshot) times: several services or a set length (RSC-08)
        service: { active: true, durationMinutes: (found.endAt - found.startAt) / 60_000, bufferAfterMinutes: (found.blockEndAt - found.endAt) / 60_000 },
        startAt,
        upcomingCount: 0,
        overrides,
      });

      await hooks.beforeStateWrite?.();
      const appointment = await db.updateAppointment(
        { _id: found._id, status: 'confirmed', version: found.version },
        {
          startAt: reservation.startAt,
          endAt: reservation.endAt,
          blockEndAt: reservation.blockEndAt,
          salonDate: reservation.salonDate,
          updatedAt: now,
          $push: {
            rescheduleHistory: { at: now, byActorType: actor.type, fromStartAt: found.startAt, toStartAt: reservation.startAt },
            policyOverrides: { $each: reservation.policyOverrides },
          },
        },
        session,
      );
      if (!appointment) throw domainError('INVALID_STATE_TRANSITION', { from: 'unknown', action: 'reschedule' });

      await db.releaseClaims('appointment', appointment._id, session);
      await hooks.afterClaimRelease?.();
      await claimFor(appointment, { now, granularity: settings.slotGranularityMinutes }, session);

      const client = await db.findClient({ _id: appointment.clientId }, session);
      await db.insertOutbox(outboxRows('appointment.rescheduled', appointment, client, { notifyClient, now }), session);
      await db.insertAudit(
        audit(now, actor, 'appointment.reschedule', appointment._id, { startAt: [found.startAt.toISOString(), reservation.startAt.toISOString()], policyOverrides: reservation.policyOverrides }, requestId),
        session,
      );

      const body = respond({ appointment, client, settings, now });
      await idempotency.complete(200, body, session);
      return { appointment, client, settings, body, fromSalonDate: found.salonDate };
    });
    return committed(result, [result.fromSalonDate, result.appointment.salonDate]);
  }

  // Owner only, once the appointment has started. Releases any claims, and on
  // completion makes a new client returning in the same transaction (CLI-11).
  async function markOutcome({ actor, appointmentId, outcome, requestId }) {
    const now = clock.now();
    const action = outcome === 'complete' ? 'complete' : 'no_show';
    const result = await db.transaction(async (session) => {
      const { settings } = await db.loadContext(session);
      const found = await db.findAppointment({ _id: appointmentId }, session);
      if (!found) throw domainError('NOT_FOUND');
      const status = nextAppointmentStatus(found.status, action);
      if (found.startAt > now) throw domainError('INVALID_STATE_TRANSITION', { from: found.status, action, reason: 'not_started' });

      const appointment = await db.updateAppointment(
        { _id: found._id, status: found.status, version: found.version },
        { status, outcome: { at: now, byClerkUserId: actor.clerkUserId }, updatedAt: now },
        session,
      );
      if (!appointment) throw domainError('INVALID_STATE_TRANSITION', { from: 'unknown', action });
      await db.releaseClaims('appointment', appointment._id, session);

      let client = await db.findClient({ _id: appointment.clientId }, session);
      if (status === 'completed') {
        const tier = nextClientTier(client.tier, 'appointment_completed');
        if (tier !== client.tier) client = await db.setClientTier(client._id, tier, session);
      }
      await db.insertAudit(audit(now, actor, `appointment.${action}`, appointment._id, { status: [found.status, status] }, requestId), session);
      return { appointment, client, settings, now };
    });
    return committed(result, [result.appointment.salonDate]);
  }

  // Owner time off (07 §2.4). G-aligned and still to come; never silently over a
  // confirmed appointment or an active owner hold. Its block claims make it and a
  // concurrent booking mutually exclusive.
  // Follow-up D: with cancelAppointments, the appointments the owner confirmed are cancelled in this
  // transaction first, but only when they are exactly the confirmed ones the closure covers (else the 409
  // names the current set and nothing is written). Waiting standby entries on whole closed days are removed.
  // Public holidays plan: holidayKey names the fixed holiday a whole-day closure is for (one per holiday).
  async function createClosure({ actor, startAt, endAt, publicLabel = '', reason = '', cancelAppointments = null, holidayKey = null, idempotency, requestId, respond }) {
    const now = clock.now();
    const result = await db.transaction(async (session) => {
      const { settings } = await db.loadContext(session);
      const g = settings.slotGranularityMinutes;
      const fields = [];
      if (!isAligned(startAt, g)) fields.push({ location: 'body', path: 'startAt', message: `must be on a ${g}-minute boundary` });
      if (!isAligned(endAt, g)) fields.push({ location: 'body', path: 'endAt', message: `must be on a ${g}-minute boundary` });
      if (startAt >= endAt) fields.push({ location: 'body', path: 'endAt', message: 'must be after startAt' });
      else if (endAt <= now) fields.push({ location: 'body', path: 'endAt', message: 'must be in the future' });
      if (holidayKey) {
        const zone = settings.timezone;
        const wholeDay = startAt.getTime() === startOfSalonDay(holidayKey, zone).getTime() && endAt.getTime() === startOfSalonDay(addDays(holidayKey, 1), zone).getTime();
        if (!fixedHolidayOn(holidayKey)) fields.push({ location: 'body', path: 'holidayKey', message: 'must be a fixed public holiday' });
        else if (!wholeDay) fields.push({ location: 'body', path: 'holidayKey', message: 'the closure must be that whole day' });
      }
      if (fields.length) throw domainError('VALIDATION_FAILED', { fields });

      const covered = await db.overlappingAppointments(startAt, endAt, session);
      const overlapping = covered.map((a) => String(a._id));
      // A visit that has started is never cancelled by a closure (final review): it is marked completed or no-show
      const startedIds = covered.filter((a) => a.startAt <= now).map((a) => String(a._id));
      const confirmed = cancelAppointments ? new Set(cancelAppointments.appointmentIds) : new Set();
      const matches = overlapping.length === confirmed.size && overlapping.every((id) => confirmed.has(id));
      if ((overlapping.length || cancelAppointments) && !(cancelAppointments && matches && !startedIds.length)) {
        throw domainError('CLOSURE_CONFLICTS_WITH_APPOINTMENTS', { appointmentIds: overlapping, ...(startedIds.length ? { startedIds } : {}) });
      }
      const { activeHoldIds } = await db.clearExpiredHoldClaims(startAt, endAt, now, session);
      if (activeHoldIds.length) throw domainError('SLOT_UNAVAILABLE', { holdIds: activeHoldIds });

      const cancelled = [];
      for (const id of overlapping) {
        const found = await db.findAppointment({ _id: id }, session);
        const late = !cancellationDecision(found, now, settings.cancellationPolicy).allowed;
        const { appointment } = await cancelInSession(
          { found, actor, reason: reason || 'Salon closed', notifyClient: cancelAppointments.notifyClient, late, cause: 'closure', now, requestId },
          session,
        );
        cancelled.push(appointment);
      }

      await hooks.beforeClaimInsert?.();
      const closure = await db.insertClosure({ startAt, endAt, publicLabel, reason, createdBy: { clerkUserId: actor.clerkUserId ?? null }, ...(holidayKey ? { holidayKey } : {}) }, session);
      await db.insertClaims(claimKeys(startAt, endAt, g), 'block', closure._id, null, session);
      await db.insertAudit(audit(now, actor, 'closure.create', closure._id, { startAt: [null, startAt.toISOString()], endAt: [null, endAt.toISOString()] }, requestId, 'closure'), session);

      const removed = await db.removeStandbyForDates(wholeSalonDays(startAt, endAt, settings.timezone), now, session);
      for (const entry of removed) {
        await db.insertAudit(audit(now, actor, 'standby.closure_remove', entry._id, { status: ['waiting', 'removed'], closureId: String(closure._id) }, requestId, 'standby'), session);
      }

      const body = respond({ closure, cancelledAppointmentIds: cancelled.map((a) => String(a._id)), standbyRemoved: removed.length });
      await idempotency.complete(201, body, session);
      return { closure, body, cancelled, zone: settings.timezone };
    });
    return committed(result, [...closureDates(result.closure, result.zone), ...result.cancelled.map((a) => a.salonDate)]);
  }

  const closureDates = (closure, zone) => [salonDateOf(closure.startAt, zone), salonDateOf(new Date(closure.endAt.getTime() - 1), zone)];

  async function deleteClosure({ actor, closureId, requestId }) {
    const now = clock.now();
    const result = await db.transaction(async (session) => {
      const { settings } = await db.loadContext(session);
      const closure = await db.deleteClosure(closureId, session);
      if (!closure) throw domainError('NOT_FOUND');
      await db.releaseClaims('block', closure._id, session);
      // Public holidays: reopening the holiday's own closure, or any closure within that one day, keeps the
      // holiday open (the job never closes it again). A closure across several days (a cancelled trip) gives
      // its holidays back to the job (owner ruling, 01 §3.50).
      const zone = settings.timezone;
      const firstDay = salonDateOf(closure.startAt, zone);
      const lastDay = salonDateOf(new Date(closure.endAt.getTime() - 1), zone);
      const kept = closure.holidayKey ? [closure.holidayKey] : firstDay === lastDay ? fixedHolidaysBetween(firstDay, lastDay).map((h) => h.date) : [];
      if (kept.length) await db.addHolidaysKeptOpen(kept, session);
      await db.insertAudit(audit(now, actor, 'closure.delete', closure._id, { startAt: [closure.startAt.toISOString(), null], endAt: [closure.endAt.toISOString(), null] }, requestId, 'closure'), session);
      return { closure, zone: settings.timezone };
    });
    return committed(result, closureDates(result.closure, result.zone));
  }

  // "Hold while I call" (owner only): hides a slot for ownerHoldMinutes. Same
  // rules as a booking except eligibility and the cap (kind 'hold'), no overrides.
  async function createHold({ actor, serviceId, startAt, standbyEntryId = null, idempotency, requestId, respond }) {
    const now = clock.now();
    const result = await db.transaction(async (session) => {
      const { settings, weeklyHours } = await db.loadContext(session);
      const service = (await db.findService(serviceId, session)) ?? UNKNOWN_SERVICE;
      const reservation = evaluateBookingRules({ kind: 'hold', now, settings, weeklyHours, actor: actor.type, client: null, newClientWindow: null, service, startAt, upcomingCount: 0 });

      const { activeHoldIds } = await db.clearExpiredHoldClaims(reservation.startAt, reservation.blockEndAt, now, session);
      if (activeHoldIds.length) throw domainError('SLOT_UNAVAILABLE', { holdIds: activeHoldIds });

      const expiresAt = new Date(now.getTime() + settings.ownerHoldMinutes * 60_000);
      const hold = await db.insertHold(
        { startAt: reservation.startAt, blockEndAt: reservation.blockEndAt, serviceId: service._id, standbyEntryId, status: 'active', expiresAt, createdByClerkUserId: actor.clerkUserId },
        session,
      );
      await db.insertClaims(claimKeys(reservation.startAt, reservation.blockEndAt, settings.slotGranularityMinutes), 'owner_hold', hold._id, expiresAt, session);
      await db.insertAudit(audit(now, actor, 'hold.create', hold._id, { status: [null, 'active'], startAt: [null, hold.startAt.toISOString()] }, requestId, 'hold'), session);

      const body = respond({ hold });
      await idempotency.complete(201, body, session);
      return { hold, body, zone: settings.timezone };
    });
    return committed(result, [salonDateOf(result.hold.startAt, result.zone)]);
  }

  // Extend (once, by ownerHoldMinutes from the current expiry) or release. Either
  // needs a hold that is still active; otherwise 409 HOLD_NOT_ACTIVE.
  async function changeHold({ actor, holdId, action, requestId }) {
    const now = clock.now();
    const result = await db.transaction(async (session) => {
      const { settings } = await db.loadContext(session);
      const found = await db.findHold(holdId, session);
      if (!found) throw domainError('NOT_FOUND');
      const hold = action === 'extend' ? await db.extendHold({ hold: found, now, minutes: settings.ownerHoldMinutes }, session) : await db.releaseHold(found._id, session);
      if (!hold) throw domainError('HOLD_NOT_ACTIVE', { holdId: String(found._id) });
      if (action === 'release') await db.releaseClaims('owner_hold', hold._id, session);
      const changes = action === 'extend' ? { expiresAt: [found.expiresAt.toISOString(), hold.expiresAt.toISOString()] } : { status: ['active', 'released'] };
      await db.insertAudit(audit(now, actor, `hold.${action}`, hold._id, changes, requestId, 'hold'), session);
      return { hold, zone: settings.timezone };
    });
    return committed(result, [salonDateOf(result.hold.startAt, result.zone)]);
  }

  // In-process cleanup: expired holds are marked expired and their claims removed
  async function sweepExpiredHolds() {
    const now = clock.now();
    const result = await db.transaction(async (session) => {
      const { settings } = await db.loadContext(session);
      const holds = await db.expireHolds(now, session);
      return { holds, zone: settings.timezone };
    });
    if (!result.holds.length) return { expired: 0 };
    await committed(null, [...new Set(result.holds.map((h) => salonDateOf(h.startAt, result.zone)))]);
    return { expired: result.holds.length };
  }

  const extendHold = (input) => changeHold({ ...input, action: 'extend' });
  const releaseHold = (input) => changeHold({ ...input, action: 'release' });
  const listActiveHolds = () => db.listActiveHolds(clock.now());

  // A customer's own appointment; anything else is 404 (never 403: don't leak existence).
  async function getClientAppointment({ clerkUserId, appointmentId }) {
    const client = await db.findClient({ clerkUserId });
    const appointment = client && (await db.findAppointment({ _id: appointmentId, clientId: client._id }));
    if (!appointment) throw domainError('NOT_FOUND');
    const { settings } = await db.loadContext();
    return { appointment, settings, now: clock.now() };
  }

  // History pages. The caller's clientId goes into the repository filter itself;
  // a signed-in user with no client record simply has no history.
  async function page({ clientId, query }) {
    const { settings } = await db.loadContext();
    const now = clock.now();
    const q = historyQuery({ clientId, query, now, zone: settings.timezone });
    const rows = await db.listAppointments({ filter: q.filter, sort: q.sort, after: q.after, limit: q.limit + 1 });
    return { ...pageOf(rows, q), settings, now };
  }

  async function listClientHistory({ clerkUserId, query }) {
    const client = await db.findClient({ clerkUserId });
    if (!client) return { data: [], nextCursor: null };
    return page({ clientId: client._id, query });
  }

  async function listOwnerHistory({ clientId, query }) {
    const client = await db.findClient({ _id: clientId });
    if (!client || client.mergedIntoId) throw domainError('NOT_FOUND');
    return { ...(await page({ clientId: client._id, query })), client };
  }

  // OD-2: the owner confirms a walk-in record is the same person as a
  // Clerk-linked client. Rewrites appointments, so it lives here.
  async function linkClients({ actor, targetId, sourceId, requestId }) {
    const now = clock.now();
    const result = await db.transaction(async (session) => {
      const target = await db.findClient({ _id: targetId }, session);
      const source = await db.findClient({ _id: sourceId }, session);
      if (!target || !source || target.mergedIntoId || source.mergedIntoId || String(targetId) === String(sourceId)) throw domainError('NOT_FOUND');
      if (source.clerkUserId !== null || source.anonymizedAt) throw domainError('INVALID_STATE_TRANSITION', { reason: 'source_not_walk_in' });
      if (target.clerkUserId === null) throw domainError('INVALID_STATE_TRANSITION', { reason: 'target_not_linked' });

      if (!(await db.markClientMerged(source._id, target._id, session))) throw domainError('INVALID_STATE_TRANSITION', { reason: 'source_not_walk_in' });
      await db.moveClientRecords(source._id, target._id, session);

      // Notes never hold control characters (04 §8), so no line break between the two
      const notes = [target.ownerNotes, source.ownerNotes].filter(Boolean).join(' / ').slice(0, 2000);
      const client = await db.mergeClientFields(
        source,
        target,
        {
          email: target.email ?? source.email,
          tier: target.tier === 'returning' || source.tier === 'returning' ? 'returning' : target.tier,
          ownerNotes: notes,
          updatedAt: now,
        },
        session,
      );
      await db.insertAudit(audit(now, actor, 'client.link', target._id, { mergedFrom: [null, String(source._id)] }, requestId, 'client'), session);
      return { client };
    });
    return committed(result, []);
  }

  // The owner's appointments list (B6B-B), each row with its client
  async function listOwnerAppointments({ query }) {
    const { settings } = await db.loadContext();
    const now = clock.now();
    const clientIds = query.q ? await repos.clients.searchIds(query.q) : null;
    const q = ownerListQuery({ query, clientIds, zone: settings.timezone });
    const rows = await db.listAppointments({ filter: q.filter, sort: q.sort, sortField: q.sortField, after: q.after, limit: q.limit + 1 });
    const { data, nextCursor } = pageOf(rows, q);
    const clients = await db.findClientsByIds([...new Set(data.map((a) => String(a.clientId)))]);
    const byId = new Map(clients.map((c) => [String(c._id), c]));
    return { data: data.map((appointment) => ({ appointment, client: byId.get(String(appointment.clientId)) ?? null })), nextCursor, settings, now };
  }

  async function getOwnerAppointment({ appointmentId }) {
    const { settings } = await db.loadContext();
    const appointment = await db.findAppointment({ _id: appointmentId });
    if (!appointment) throw domainError('NOT_FOUND');
    const client = await db.findClient({ _id: appointment.clientId });
    return { appointment, client, settings, now: clock.now() };
  }

  // B6B-D: the owner's private notes, on any status, conditional on the version he read. The audit names the
  // field only (07 §5: no free text in the log).
  async function updateOwnerNotes({ actor, appointmentId, ownerNotes, version, requestId }) {
    const now = clock.now();
    return db.transaction(async (session) => {
      const { settings } = await db.loadContext(session);
      const found = await db.findAppointment({ _id: appointmentId }, session);
      if (!found) throw domainError('NOT_FOUND');
      const appointment = await db.updateAppointment({ _id: found._id, version }, { ownerNotes, updatedAt: now }, session);
      if (!appointment) throw domainError('VERSION_CONFLICT');
      await db.insertAudit(audit(now, actor, 'appointment.notes_updated', appointment._id, { fields: ['ownerNotes'] }, requestId), session);
      const client = await db.findClient({ _id: appointment.clientId }, session);
      return { appointment, client, settings, now };
    });
  }

  return { listOwnerAppointments, getOwnerAppointment, updateOwnerNotes, linkClients, eraseAppointments, afterErasure, createAppointment, cancelAppointment, rescheduleAppointment, markOutcome, createClosure, deleteClosure, createHold, sweepExpiredHolds, extendHold, releaseHold, listActiveHolds, getClientAppointment, listClientHistory, listOwnerHistory };
}
