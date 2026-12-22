import { cancellationDecision } from '../domain/cancellationPolicy.js';
import { SALON_PROFILE } from '../domain/settings.js';
import { toSalonLocal } from '../domain/time.js';

const iso = (date) => (date ? date.toISOString() : null);

// The customer shape (04 §8.2). Built field by field: it never includes owner
// notes, overrides, blockEndAt, claims or owner Clerk IDs (HIS-07). The admin
// serializer adds to this; it never shares a mutable shape with it.
// Only the questions answered; null when there are none (older rows too)
function hairOf(hair) {
  if (!hair) return null;
  const answered = Object.fromEntries(['length', 'thickness', 'bundles'].filter((k) => hair[k] !== undefined && hair[k] !== null).map((k) => [k, hair[k]]));
  return Object.keys(answered).length > 0 ? answered : null;
}

const serviceOf = (snapshot) => ({
  id: String(snapshot.serviceId),
  name: snapshot.name,
  durationMinutes: snapshot.durationMinutes,
  priceCents: snapshot.priceCents ?? null,
  currency: snapshot.currency,
  kind: snapshot.kind ?? 'service',
  group: snapshot.group ?? null,
  priceType: snapshot.priceType ?? 'fixed',
  shortestMinutes: snapshot.shortestMinutes ?? null,
});

export function toCustomerAppointment(appointment, { now, settings }) {
  const decision = appointment.status === 'confirmed' ? cancellationDecision(appointment, now, settings.cancellationPolicy) : null;
  return {
    id: String(appointment._id),
    status: appointment.status,
    service: serviceOf(appointment.service),
    services: [appointment.service, ...(appointment.extraServices ?? [])].map(serviceOf),
    notes: appointment.clientNotes || null,
    hair: hairOf(appointment.hair),
    consultFor: appointment.consultFor
      ? {
          groups: [...(appointment.consultFor.groups ?? [])],
          serviceId: appointment.consultFor.serviceId ? String(appointment.consultFor.serviceId) : null,
          oneVisit: appointment.consultFor.oneVisit ?? null,
        }
      : null,
    startAt: iso(appointment.startAt),
    endAt: iso(appointment.endAt),
    salonDate: appointment.salonDate,
    localTime: toSalonLocal(appointment.startAt, appointment.timezone).localTime,
    timezone: appointment.timezone,
    canCancel: Boolean(decision?.allowed),
    cancellableUntil: decision?.allowed ? iso(decision.cancellableUntil) : null,
    cancellation: appointment.cancellation ? { at: iso(appointment.cancellation.at), by: appointment.cancellation.byActorType } : null,
    createdAt: iso(appointment.createdAt),
  };
}

// The admin shape = the customer shape plus owner-only fields (04 §8.2).
// The client's note is clientNotes here, beside ownerNotes, so the two are never confused.
export function toAdminAppointment(appointment, client, context) {
  const { notes, ...customer } = toCustomerAppointment(appointment, context);
  return {
    ...customer,
    client: client
      ? { id: String(client._id), firstName: client.firstName, lastName: client.lastName, phone: client.phone, email: client.email, tier: client.tier }
      : null,
    // The block as booked (P1-I): older rows hold their one service
    lengthMinutes: appointment.lengthMinutes ?? (appointment.endAt - appointment.startAt) / 60_000,
    lengthSetByOwner: Boolean(appointment.lengthSetByOwner),
    bufferAfterMinutes: (appointment.blockEndAt - appointment.endAt) / 60_000,
    blockEndAt: iso(appointment.blockEndAt),
    source: appointment.source,
    createdBy: { actorType: appointment.createdBy.actorType },
    policyOverrides: appointment.policyOverrides.map(({ rule, reason }) => ({ rule, reason })),
    ownerNotes: appointment.ownerNotes,
    clientNotes: notes,
    rescheduleHistory: appointment.rescheduleHistory.map((h) => ({ at: iso(h.at), byActorType: h.byActorType, fromStartAt: iso(h.fromStartAt), toStartAt: iso(h.toStartAt) })),
    outcome: appointment.outcome ? { at: iso(appointment.outcome.at) } : null,
    standbyEntryId: appointment.standbyEntryId ? String(appointment.standbyEntryId) : null,
    version: appointment.version,
  };
}

// Owner service shape (B6B-F): every public field plus the owner's own
export function toAdminService(service) {
  return {
    id: String(service._id),
    slug: service.slug,
    kind: service.kind,
    name: service.name,
    description: service.description,
    durationMinutes: service.durationMinutes,
    bufferAfterMinutes: service.bufferAfterMinutes,
    priceCents: service.priceCents,
    currency: service.currency,
    active: service.active,
    archivedAt: iso(service.archivedAt),
    displayOrder: service.displayOrder,
    version: service.version,
    // Pricing part 1: what Teion's Book sheet groups and totals by
    group: service.group ?? null,
    shortestMinutes: service.shortestMinutes ?? null,
    priceType: service.priceType ?? 'fixed',
    consultation: service.consultation ?? 'none',
    questions: service.questions ?? [],
    extrasNote: service.extrasNote ?? '',
  };
}

// Owner booking settings (B6B-G): every field the owner sees, without internal counters
export function toAdminSettings(settings) {
  const { cancellationPolicy: p } = settings;
  return {
    timezone: settings.timezone,
    slotGranularityMinutes: settings.slotGranularityMinutes,
    startIncrementMinutes: settings.startIncrementMinutes,
    minNoticeMinutes: settings.minNoticeMinutes,
    horizonMonths: settings.horizonMonths,
    maxUpcomingPerClient: settings.maxUpcomingPerClient,
    defaultBufferMinutes: settings.defaultBufferMinutes,
    cancellationPolicy: { afterBookingHours: p.afterBookingHours, beforeAppointmentHours: p.beforeAppointmentHours, lateBehavior: p.lateBehavior },
    standbyRemoveBeforeHours: settings.standbyRemoveBeforeHours,
    maxActiveStandbyPerClient: settings.maxActiveStandbyPerClient,
    ownerHoldMinutes: settings.ownerHoldMinutes,
    salonPhone: settings.salonPhone,
    // An older document without the field reads as on
    remindersEnabled: settings.remindersEnabled !== false,
    version: settings.version,
  };
}

// Owner audit row (B6B-J): the actor's Clerk id is left out (it means nothing to the owner)
export function toAdminAuditRow(row) {
  return {
    id: String(row._id),
    at: iso(row.at),
    actor: { type: row.actor?.type ?? null },
    action: row.action,
    entityType: row.entityType ?? null,
    entityId: row.entityId ? String(row.entityId) : null,
    changes: row.changes ?? {},
    requestId: row.requestId ?? null,
    // F7C1-J: who or what the row is about, or null
    subject: row.subject ?? null,
  };
}

// Owner-only: the private reason is never in a public or customer shape (04 §8.2).
export function toAdminClosure(closure) {
  return {
    id: String(closure._id),
    startAt: iso(closure.startAt),
    endAt: iso(closure.endAt),
    publicLabel: closure.publicLabel,
    reason: closure.reason,
    holidayKey: closure.holidayKey ?? null,
    createdAt: iso(closure.createdAt),
  };
}

// Owner-only hold shape (04 §8.2)
export function toAdminHold(hold) {
  return {
    id: String(hold._id),
    startAt: iso(hold.startAt),
    blockEndAt: iso(hold.blockEndAt),
    serviceId: String(hold.serviceId),
    status: hold.status,
    expiresAt: iso(hold.expiresAt),
    extendedOnce: hold.extendedOnce,
  };
}

// A client's own record (04 8.2). Never owner notes, decision or email.
export function toCustomerClient(client) {
  return {
    id: String(client._id),
    firstName: client.firstName,
    lastName: client.lastName,
    phone: client.phone,
    status: client.status,
    tier: client.tier,
    // Only the date: the consent record and notes stay owner-side (F3-A)
    application: client.application?.submittedAt ? { submittedAt: iso(client.application.submittedAt) } : null,
  };
}

// Owner view of a client (04 8.2): no bookingSeq, Clerk ID or consent record.
export function toAdminClient(client) {
  return {
    id: String(client._id),
    clerkLinked: Boolean(client.clerkUserId),
    firstName: client.firstName,
    lastName: client.lastName,
    phone: client.phone,
    email: client.email,
    status: client.status,
    tier: client.tier,
    source: client.source,
    joinedByLinkAt: iso(client.joinedByLinkAt),
    application: client.application ? { submittedAt: iso(client.application.submittedAt), notes: client.application.notes } : null,
    decision: client.decision ? { at: iso(client.decision.at), reason: client.decision.reason } : null,
    ownerNotes: client.ownerNotes,
    anonymizedAt: iso(client.anonymizedAt),
    version: client.version,
    createdAt: iso(client.createdAt),
  };
}

// Owner-only window shape (04 8.2): the count, never the client ids.
export function toAdminWindow(window) {
  return {
    id: String(window._id),
    opensAt: iso(window.opensAt),
    closesAt: iso(window.closesAt),
    maxClients: window.maxClients,
    clientCount: window.clientCount,
    active: window.active,
    note: window.note,
    version: window.version,
  };
}

// The customer standby shape: no clientId, no phone.
export function toCustomerStandby(entry) {
  return {
    id: String(entry._id),
    serviceId: String(entry.serviceId),
    serviceName: entry.serviceName,
    preferredDate: entry.preferredDate,
    partOfDay: entry.partOfDay ?? 'any',
    // When the entry leaves the list (00:00 on the day minus 48 h); shown as is (F5-L)
    removeAt: iso(entry.removeAt),
    status: entry.status,
    note: entry.note ?? '',
    createdAt: iso(entry.createdAt),
  };
}

// Owner standby shape: the customer shape plus who, how and the phone to call.
export function toAdminStandby(entry, client) {
  return {
    ...toCustomerStandby(entry),
    addedBy: entry.addedBy,
    appointmentId: entry.appointmentId ? String(entry.appointmentId) : null,
    client: client ? { id: String(client._id), firstName: client.firstName, lastName: client.lastName, phone: client.phone, status: client.status } : null,
  };
}

// Owner notification shape: the recipient address is shown to the owner only.
export function toAdminNotification(row) {
  return {
    id: String(row._id),
    eventType: row.eventType,
    recipient: { kind: row.recipient.kind, email: row.recipient.email },
    status: row.status,
    attempts: row.attempts,
    nextAttemptAt: iso(row.nextAttemptAt),
    lastError: row.lastError ?? null,
    sentAt: iso(row.sentAt),
    createdAt: iso(row.createdAt),
  };
}

// GET /services (04 §9). Rows from before B6a have no kind.
export function toPublicService(service) {
  return {
    id: String(service._id),
    kind: service.kind ?? 'service',
    name: service.name,
    description: service.description ?? '',
    durationMinutes: service.durationMinutes,
    priceCents: service.priceCents ?? null,
    currency: service.currency,
    group: service.group ?? null,
    shortestMinutes: service.shortestMinutes ?? null,
    priceType: service.priceType ?? 'fixed',
    consultation: service.consultation ?? 'none',
    questions: service.questions ?? [],
    extrasNote: service.extrasNote ?? '',
  };
}

// GET /salon (04 §9). Closures carry their public label only.
export function toPublicSalon({ timezone, phone, hours, closures }) {
  return {
    name: SALON_PROFILE.name,
    phone,
    address: { ...SALON_PROFILE.address },
    timezone,
    hours,
    closures: closures.map((c) => ({ startAt: iso(c.startAt), endAt: iso(c.endAt), publicLabel: c.publicLabel ?? '' })),
  };
}
