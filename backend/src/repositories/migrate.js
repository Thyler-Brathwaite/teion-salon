import mongoose from 'mongoose';
import { DEFAULT_WEEKLY_HOURS } from '../domain/openingHours.js';
import { DEFAULT_BOOKING_SETTINGS, SALON_SERVICES } from '../domain/settings.js';

// Run at startup, before the app takes traffic.
export async function ensureIndexes(models) {
  for (const model of Object.values(models)) await model.createIndexes();
}

// Inserts what is missing and never overwrites the owner's edits. Upserts with
// $setOnInsert are safe if two instances start at once.
export async function seedReferenceData(models, { timezone }) {
  const { BookingSettings, OpeningHours, Service } = models;
  const insertOnce = (model, filter, doc) => model.updateOne(filter, { $setOnInsert: doc }, { upsert: true });

  await insertOnce(BookingSettings, { _id: 'booking' }, { ...DEFAULT_BOOKING_SETTINGS, timezone });
  for (const day of DEFAULT_WEEKLY_HOURS) {
    await insertOnce(OpeningHours, { weekday: day.weekday, effectiveFrom: null }, { intervals: day.intervals, version: 1 });
  }
  // Once only: the owner can delete services (B6b), and a deleted one must not come back on the next start.
  // A fresh database gets Teion's list, so the one-time switch never runs on it.
  const settings = await BookingSettings.findById('booking').lean();
  if (!settings.servicesSeeded) {
    for (const service of SALON_SERVICES) {
      await insertOnce(Service, { slug: service.slug }, service);
    }
    await BookingSettings.updateOne({ _id: 'booking' }, { $set: { servicesSeeded: true, salonServicesLoaded: true } });
  }
}

// A refresh takes the seed's text, prices and times, never its state. The order is state too: a move can
// renumber a group without bumping every row's version (final review, Important 1); the seed's order matters
// only when a row is inserted
const STATE_FIELDS = new Set(['active', 'archivedAt', 'version', 'displayOrder']);
const NO_SWITCH = { archived: 0, inserted: 0, updated: 0, standbyRemoved: 0 };

// Brings rows written before the current code up to date; safe on every start.
// - Services without a kind become 'service' (B6a).
// - The one-time switch to Teion's list (P1-B), on a database seeded before it.
// - A seed row still at version 1 has never been edited by the owner, so it takes
//   the current seed values; version 2 or higher, or a row he made, is never touched.
//   Timestamps are off, so an unchanged row is not counted as refreshed.
export async function migrateReferenceData(models, { now = new Date() } = {}) {
  const { Service } = models;
  const kinds = await Service.updateMany({ kind: mongoose.trusted({ $exists: false }) }, { $set: { kind: 'service' } });
  const switched = await switchToSalonServices(models, now);
  let refreshed = 0;
  for (const service of SALON_SERVICES) {
    const fields = Object.fromEntries(Object.entries(service).filter(([key]) => !STATE_FIELDS.has(key)));
    const result = await Service.updateOne({ slug: service.slug, version: 1, createdByOwner: mongoose.trusted({ $ne: true }) }, { $set: fields }, { timestamps: false });
    refreshed += result.modifiedCount;
  }
  return { kindsSet: kinds.modifiedCount, refreshed, switched };
}

// Runs while salonServicesLoaded is false on a database whose settings exist
// (a fresh one is seeded with the list and never needs it). Archived, never
// deleted: past appointments keep their snapshot. Waiting standby entries on an
// archived service are removed. Each step is idempotent, so a crash part-way is
// finished by the next start.
async function switchToSalonServices(models, now) {
  const { Service, StandbyEntry, BookingSettings } = models;
  const settings = await BookingSettings.findById('booking').lean();
  if (!settings || settings.salonServicesLoaded) return { ...NO_SWITCH };

  const slugs = SALON_SERVICES.map((s) => s.slug);
  // Every service off the list, archived already or not: a start that stopped
  // after the archive still leaves its waiting entries to remove
  const leaving = await Service.find({ slug: mongoose.trusted({ $nin: slugs }) }, { _id: 1, active: 1 }).lean();
  const leavingIds = leaving.map((s) => s._id);
  const activeIds = leaving.filter((s) => s.active).map((s) => s._id);
  let archived = 0;
  let standbyRemoved = 0;
  if (activeIds.length > 0) {
    archived = (await Service.updateMany({ _id: mongoose.trusted({ $in: activeIds }) }, { $set: { active: false, archivedAt: now } })).modifiedCount;
  }
  if (leavingIds.length > 0) {
    standbyRemoved = (await StandbyEntry.updateMany({ status: 'waiting', serviceId: mongoose.trusted({ $in: leavingIds }) }, { $set: { status: 'removed' } })).modifiedCount;
  }

  let inserted = 0;
  let updated = 0;
  for (const { version, ...fields } of SALON_SERVICES) {
    const existing = await Service.findOne({ slug: fields.slug }).lean();
    // A row the first, interrupted run already switched holds its new values: leave it (its version once)
    const switched = existing && existing.createdByOwner !== true && Object.entries(fields).every(([key, value]) => JSON.stringify(existing[key] ?? null) === JSON.stringify(value ?? null));
    if (switched) continue;
    if (existing) {
      // Wig installation and the consultation take their new rows (any row on a seed slug does)
      await Service.updateOne({ _id: existing._id }, { $set: { ...fields, createdByOwner: false }, $inc: { version: 1 } });
      updated += 1;
    } else {
      const result = await Service.updateOne({ slug: fields.slug }, { $setOnInsert: { ...fields, version } }, { upsert: true });
      inserted += result.upsertedCount;
    }
  }
  await BookingSettings.updateOne({ _id: 'booking' }, { $set: { salonServicesLoaded: true } });
  return { archived, inserted, updated, standbyRemoved };
}
