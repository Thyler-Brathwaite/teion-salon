import mongoose from 'mongoose';
import { SERVICE_GROUPS, PRICE_TYPES, CONSULTATION_LEVELS, QUESTION_KEYS } from '../domain/serviceGroups.js';

// Schemas from 02 §2. Unknown fields throw (no mass assignment), and indexes
// are created explicitly by migrate.js, never by autoIndex at runtime.
const { Schema } = mongoose;
const { ObjectId, Mixed } = Schema.Types;

const options = { strict: 'throw', autoIndex: false, timestamps: true };
const sub = (fields) => new Schema(fields, { _id: false, strict: 'throw' });
const nullable = (type) => ({ type, default: null });

const client = new Schema(
  {
    clerkUserId: nullable(String),
    email: { type: String, default: null, lowercase: true, trim: true },
    phone: nullable(String),
    firstName: { type: String, required: true },
    lastName: { type: String, required: true },
    status: { type: String, enum: ['pending', 'approved', 'rejected', 'suspended'], required: true },
    tier: { type: String, enum: ['new', 'returning'], required: true },
    source: { type: String, enum: ['self_signup', 'admin_created', 'imported'], required: true },
    application: nullable(sub({ submittedAt: Date, notes: String, consentAt: Date, consentVersion: String })),
    decision: nullable(sub({ at: Date, byClerkUserId: String, reason: String })),
    // When they used the regulars' link (01 §3.58); a mark of its own because someone who applied earlier can use it
    joinedByLinkAt: nullable(Date),
    ownerNotes: { type: String, default: '', maxlength: 2000 },
    bookingSeq: { type: Number, default: 0 },
    anonymizedAt: nullable(Date),
    mergedIntoId: nullable(ObjectId),
    version: { type: Number, default: 0 },
  },
  options,
);
client.index({ clerkUserId: 1 }, { unique: true, partialFilterExpression: { clerkUserId: { $type: 'string' } } });
client.index({ email: 1 }, { unique: true, partialFilterExpression: { email: { $type: 'string' } } });
client.index({ status: 1, createdAt: -1 });
client.index({ lastName: 1, firstName: 1 });
client.index({ phone: 1 });

const service = new Schema(
  {
    slug: { type: String, required: true },
    name: { type: String, required: true },
    description: { type: String, default: '' },
    durationMinutes: { type: Number, required: true },
    bufferAfterMinutes: { type: Number, required: true },
    priceCents: nullable(Number),
    currency: { type: String, default: 'TTD' },
    kind: { type: String, enum: ['service', 'consultation'], default: 'service' },
    active: { type: Boolean, default: true },
    archivedAt: nullable(Date),
    displayOrder: { type: Number, default: 0 },
    allowedWeekdays: nullable([Number]), // proposed feature: stored, ignored (CH-5)
    // Made by the owner (B6b), so the start-up migration never rewrites it, even on a placeholder's slug
    createdByOwner: { type: Boolean, default: false },
    // Pricing part 1 (P1-B): the defaults make older rows read as one fixed-price service
    group: { type: String, enum: [...SERVICE_GROUPS, null], default: null },
    shortestMinutes: {
      type: Number,
      default: null,
      validate: {
        validator(v) {
          // In an update query `this` is the query: the domain checks the merged document there (plan P2-D)
          if (this instanceof mongoose.Query) return v === null || (v > 0 && v % 15 === 0);
          return v === null || (v > 0 && v % 15 === 0 && v <= this.durationMinutes);
        },
        message: 'shortestMinutes must be on the 15-minute grid and no longer than durationMinutes',
      },
    },
    priceType: { type: String, enum: PRICE_TYPES, default: 'fixed' },
    consultation: { type: String, enum: CONSULTATION_LEVELS, default: 'none' },
    questions: { type: [{ type: String, enum: QUESTION_KEYS }], default: [] },
    extrasNote: { type: String, default: '', maxlength: 300 },
    version: { type: Number, default: 1 },
  },
  options,
);
// A consultation-priced service has no price; a "from" price needs one (fixed may be unset, as before)
service.path('priceCents').validate(function (v) {
  if (this instanceof mongoose.Query) return true;
  if (this.priceType === 'consultation') return v === null || v === undefined;
  if (this.priceType === 'from') return typeof v === 'number';
  return true;
}, 'priceCents does not fit priceType');
service.index({ slug: 1 }, { unique: true });
service.index({ active: 1, displayOrder: 1 });

// What an appointment keeps of each service it was booked for (CLAUDE.md: snapshots)
const serviceSnapshot = {
  serviceId: ObjectId,
  name: String,
  durationMinutes: Number,
  bufferAfterMinutes: Number,
  priceCents: Number,
  currency: String,
  kind: String,
  serviceVersion: Number,
  // Pricing part 1; absent on older rows (read as fixed, no group)
  group: String,
  priceType: String,
  shortestMinutes: Number,
};

const appointment = new Schema(
  {
    clientId: { type: ObjectId, required: true },
    resourceId: { type: String, default: 'teion' },
    service: sub(serviceSnapshot),
    // Pricing part 1 (P1-I): Teion's further services in one block, and what the block holds before its gap
    extraServices: { type: [sub(serviceSnapshot)], default: [] },
    lengthMinutes: nullable(Number),
    lengthSetByOwner: { type: Boolean, default: false },
    hair: nullable(sub({ length: String, thickness: String, bundles: Number })),
    consultFor: nullable(sub({ groups: [String], serviceId: ObjectId, oneVisit: String })),
    startAt: Date,
    endAt: Date,
    blockEndAt: Date,
    salonDate: String,
    timezone: String,
    status: { type: String, enum: ['confirmed', 'cancelled', 'completed', 'no_show'], required: true },
    source: { type: String, enum: ['customer', 'admin', 'admin_from_standby'] },
    createdBy: sub({ actorType: { type: String, enum: ['client', 'owner'] }, clerkUserId: String }),
    policyOverrides: { type: [sub({ rule: String, reason: String })], default: [] },
    cancellation: nullable(sub({ at: Date, byActorType: String, byClerkUserId: String, reason: String, late: Boolean, cause: { type: String, enum: ['closure'] } })),
    // Follow-up C: the online-cancelling policy at booking time; absent on older appointments (they follow the current setting)
    cancellationPolicy: { type: sub({ afterBookingHours: Number, beforeAppointmentHours: Number }), default: undefined },
    rescheduleHistory: { type: [sub({ at: Date, byActorType: String, fromStartAt: Date, toStartAt: Date })], default: [] },
    outcome: nullable(sub({ at: Date, byClerkUserId: String })),
    ownerNotes: { type: String, default: '', maxlength: 1000 },
    clientNotes: { type: String, default: '', maxlength: 500 },
    standbyEntryId: nullable(ObjectId),
    newClientWindowId: nullable(ObjectId),
    version: { type: Number, default: 0 },
    // Set from the injected clock, not Mongoose timestamps: the cancellation
    // window is measured from createdAt, so tests must control it.
    createdAt: { type: Date, required: true },
    updatedAt: { type: Date, required: true },
  },
  { ...options, timestamps: false },
);
appointment.index({ clientId: 1, startAt: -1 });
appointment.index({ salonDate: 1, status: 1 });
appointment.index({ startAt: 1, status: 1 });
appointment.index({ resourceId: 1, startAt: 1, blockEndAt: 1 });
appointment.index({ status: 1, startAt: 1 }); // "needs outcome" queue

// One document per reserved 15-minute granule. The unique index is the
// no-overlap guarantee (07 §3.2, Lemma 2).
const slotClaim = new Schema(
  {
    resourceId: { type: String, required: true },
    slotStart: { type: Date, required: true },
    holderType: { type: String, enum: ['appointment', 'block', 'owner_hold'], required: true },
    holderId: { type: ObjectId, required: true },
    expiresAt: nullable(Date), // owner_hold only
  },
  options,
);
slotClaim.index({ resourceId: 1, slotStart: 1 }, { unique: true });
slotClaim.index({ holderType: 1, holderId: 1 });
// Not a TTL index: expired holds are removed transactionally (03 §4)
slotClaim.index({ expiresAt: 1 }, { partialFilterExpression: { holderType: 'owner_hold' } });

const ownerHold = new Schema(
  {
    startAt: Date,
    blockEndAt: Date,
    serviceId: ObjectId,
    standbyEntryId: nullable(ObjectId),
    status: { type: String, enum: ['active', 'converted', 'released', 'expired'], required: true },
    expiresAt: Date,
    extendedOnce: { type: Boolean, default: false },
    createdByClerkUserId: String,
    appointmentId: nullable(ObjectId),
  },
  options,
);
ownerHold.index({ status: 1, startAt: 1 });

const closure = new Schema(
  {
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    reason: { type: String, default: '' }, // private
    publicLabel: { type: String, default: '' },
    createdBy: sub({ clerkUserId: String }),
    // Public holidays plan: the fixed holiday this closure is for ('YYYY-MM-DD'); absent on Teion's own closures
    holidayKey: String,
  },
  options,
);
closure.index({ startAt: 1, endAt: 1 });
// One closure per holiday, whichever server's job adds it (local and staging share the database)
closure.index({ holidayKey: 1 }, { unique: true, partialFilterExpression: { holidayKey: { $type: 'string' } } });

const bookingSettings = new Schema(
  {
    _id: { type: String, default: 'booking' }, // singleton
    timezone: { type: String, required: true },
    slotGranularityMinutes: Number,
    startIncrementMinutes: Number,
    minNoticeMinutes: Number,
    horizonMonths: Number,
    maxUpcomingPerClient: Number,
    defaultBufferMinutes: Number,
    cancellationPolicy: sub({ afterBookingHours: Number, beforeAppointmentHours: Number, lateBehavior: String }),
    standbyRemoveBeforeHours: Number,
    maxActiveStandbyPerClient: Number,
    ownerHoldMinutes: Number,
    salonPhone: String,
    // Reminders plan: no default, so an older document without it stays absent and reads as on
    remindersEnabled: Boolean,
    // Public holidays plan: fixed holidays Teion keeps open (salon dates); the job never closes them
    holidaysKeptOpen: [String],
    version: { type: Number, default: 1 },
    // Bumped by every new-client window create/update so they serialize (windowRepo)
    windowsRev: { type: Number, default: 0 },
    // The placeholder services are seeded once; after that a service the owner deleted stays deleted (B6b)
    servicesSeeded: { type: Boolean, default: false },
    // Pricing part 1: Teion's list has replaced the placeholders (the one-time switch, P1-B)
    salonServicesLoaded: { type: Boolean, default: false },
  },
  options,
);

const openingHours = new Schema(
  {
    weekday: { type: Number, min: 0, max: 6, required: true }, // 0 = Sunday
    intervals: { type: [sub({ start: String, end: String })], default: [] },
    effectiveFrom: nullable(String),
    version: { type: Number, default: 1 },
  },
  options,
);
openingHours.index({ weekday: 1, effectiveFrom: 1 }, { unique: true });

const newClientWindow = new Schema(
  {
    opensAt: Date,
    closesAt: Date,
    maxClients: { type: Number, default: 20 },
    clientIds: { type: [ObjectId], default: [] },
    clientCount: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
    note: { type: String, default: '' },
    version: { type: Number, default: 0 },
  },
  options,
);
newClientWindow.index({ active: 1, opensAt: 1, closesAt: 1 });

const standbyEntry = new Schema(
  {
    clientId: { type: ObjectId, required: true },
    serviceId: { type: ObjectId, required: true },
    serviceName: String,
    preferredDate: String,
    // the part of the day the client prefers (step D); entries from before it count as any
    partOfDay: { type: String, enum: ['morning', 'afternoon', 'any'], default: 'any' },
    removeAt: Date,
    status: { type: String, enum: ['waiting', 'booked', 'removed', 'expired'], required: true },
    addedBy: { type: String, enum: ['client', 'owner'] },
    appointmentId: nullable(ObjectId),
    note: { type: String, default: '' },
  },
  options,
);
standbyEntry.index({ status: 1, serviceId: 1, preferredDate: 1 });
standbyEntry.index({ clientId: 1, status: 1 });
standbyEntry.index({ clientId: 1, serviceId: 1, preferredDate: 1 }, { unique: true, partialFilterExpression: { status: 'waiting' } });

const outbox = new Schema(
  {
    eventType: {
      type: String,
      enum: ['appointment.created', 'appointment.cancelled', 'appointment.rescheduled', 'appointment.reminder', 'client.application_received', 'client.approved', 'client.rejected'],
      required: true,
    },
    dedupeKey: { type: String, required: true },
    recipient: sub({ kind: { type: String, enum: ['client', 'owner'] }, email: String }),
    templateData: { type: Mixed, default: {} },
    // A failed send goes back to pending with a later nextAttemptAt, or ends dead
    status: { type: String, enum: ['pending', 'processing', 'sent', 'dead', 'skipped'], default: 'pending' },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: Date,
    leaseUntil: nullable(Date),
    leaseOwner: nullable(String),
    lastError: nullable(String),
    providerMessageId: nullable(String),
    sentAt: nullable(Date),
    // Bumped by each owner retry so the provider sees a fresh idempotency key
    sendRound: { type: Number, default: 0 },
    // Set when a row settles sent or skipped; dead and pending rows are kept
    expireAt: nullable(Date),
  },
  options,
);
outbox.index({ dedupeKey: 1 }, { unique: true });
outbox.index({ status: 1, nextAttemptAt: 1 });
// Sent and skipped rows are deleted 90 days after settling (02 section 4)
outbox.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

const auditLog = new Schema(
  {
    at: { type: Date, required: true },
    actor: sub({ type: { type: String, enum: ['client', 'owner', 'system'] }, clerkUserId: String }),
    action: { type: String, required: true },
    entityType: String,
    entityId: ObjectId,
    changes: { type: Mixed, default: {} },
    requestId: nullable(String),
  },
  { ...options, timestamps: false },
);
auditLog.index({ entityType: 1, entityId: 1, at: -1 });
auditLog.index({ at: -1 });

const idempotencyKey = new Schema(
  {
    scope: { type: String, required: true }, // Clerk user ID
    key: { type: String, required: true },
    requestHash: { type: String, required: true },
    state: { type: String, enum: ['in_progress', 'completed'], required: true },
    leaseToken: String,
    leaseUntil: Date,
    responseStatus: nullable(Number),
    responseBody: nullable(Mixed),
    expiresAt: { type: Date, required: true },
  },
  options,
);
idempotencyKey.index({ scope: 1, key: 1 }, { unique: true });
idempotencyKey.index({ expiresAt: 1 }, { expireAfterSeconds: 0 }); // cleanup only, not correctness

const webhookEvent = new Schema(
  {
    provider: { type: String, required: true },
    eventId: { type: String, required: true },
    receivedAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true }, // 30 days (02 §2.15)
  },
  { ...options, timestamps: false },
);
webhookEvent.index({ provider: 1, eventId: 1 }, { unique: true });
webhookEvent.index({ expiresAt: 1 }, { expireAfterSeconds: 0 }); // cleanup only, not correctness

// B6c (F7B-B/C): one row per kind of server-side problem. Only these fields, never message
// text, bodies, emails or raw user ids (people holds short hashes, capped at 50).
const problem = new Schema(
  {
    fingerprint: { type: String, required: true },
    kind: { type: String, enum: ['server_error', 'unavailable', 'job_failed', 'email_queue', 'email_key', 'other'], required: true },
    area: { type: String, required: true },
    errName: nullable(String),
    errCode: nullable(String),
    count: { type: Number, default: 0 },
    people: { type: [String], default: [] },
    firstSeenAt: { type: Date, required: true },
    lastSeenAt: { type: Date, required: true },
    seenAt: nullable(Date),
    lastRequestId: nullable(String),
    expireAt: { type: Date, required: true },
  },
  options,
);
problem.index({ fingerprint: 1 }, { unique: true });
problem.index({ lastSeenAt: -1 });
// A kind that stops happening disappears 30 days after its last occurrence
problem.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

// The private link Teion sends his regulars (01 §3.58): one document. The code is a secret, so it lives apart
// from the booking settings the public pages are built from.
const regularsLink = new Schema(
  {
    _id: { type: String, default: 'regulars' }, // singleton
    code: { type: String, required: true },
    on: { type: Boolean, required: true },
    expiresAt: { type: Date, required: true },
  },
  options,
);

const SCHEMAS = {
  Client: client,
  Service: service,
  Appointment: appointment,
  SlotClaim: slotClaim,
  OwnerHold: ownerHold,
  Closure: closure,
  BookingSettings: bookingSettings,
  OpeningHours: openingHours,
  NewClientWindow: newClientWindow,
  StandbyEntry: standbyEntry,
  Outbox: outbox,
  AuditLog: auditLog,
  IdempotencyKey: idempotencyKey,
  WebhookEvent: webhookEvent,
  Problem: problem,
  RegularsLink: regularsLink,
};

// Models live on the given connection, so tests can run several apps on one database.
export function registerModels(connection) {
  return Object.fromEntries(Object.entries(SCHEMAS).map(([name, schema]) => [name, connection.model(name, schema)]));
}
