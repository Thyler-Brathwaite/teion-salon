import mongoose from 'mongoose';
import { withBookingTxn } from './transaction.js';

// sanitizeFilter is on, so operators built here from server values are trusted
const op = (operators) => mongoose.trusted(operators);

// The owner's configuration (B6b): services, booking settings and opening hours, with their audit rows. The
// only writer of those collections. It reads the booking collections only to count what still uses a
// service; appointments, claims and holds are written by bookingRepo alone (07 §1.4).
export function createConfigRepo(models, connection) {
  const { Service, BookingSettings, OpeningHours, Appointment, StandbyEntry, OwnerHold, AuditLog } = models;

  return {
    transaction: (work) => withBookingTxn(connection, work),

    listServices: () => Service.find({}, null, { sort: { displayOrder: 1, _id: 1 } }).lean(),

    findService: (id, session) => Service.findById(id, null, { session }).lean(),

    slugTaken: async (slug, session) => Boolean(await Service.exists({ slug }).session(session)),

    async insertService(doc, session) {
      const [created] = await Service.create([doc], { session });
      return created.toObject();
    },

    // Conditional on the version the owner saw; null when it moved on (or is gone)
    updateService: ({ id, version, set }, session) =>
      Service.findOneAndUpdate({ _id: id, version }, { ...set, $inc: { version: 1 } }, { session, returnDocument: 'after', runValidators: true }).lean(),

    archiveService: ({ id, now }, session) =>
      Service.findOneAndUpdate({ _id: id, archivedAt: null }, { archivedAt: now, active: false, $inc: { version: 1 } }, { session, returnDocument: 'after' }).lean(),

    deleteService: (id, session) => Service.findOneAndDelete({ _id: id }, { session }).lean(),

    // Pricing part 2 (P2-E): the rows a service is ordered among: same kind and group, not archived
    servicesInGroup: ({ kind, group }, session) =>
      Service.find({ kind, group: group ?? null, archivedAt: null }, null, { sort: { displayOrder: 1, _id: 1 }, session }).lean(),

    // Order only: renumbering never bumps a version (no field the owner edits changes)
    setDisplayOrders: (rows, session) =>
      Service.bulkWrite(rows.map(({ id, displayOrder }) => ({ updateOne: { filter: { _id: id }, update: { displayOrder } } })), { session }),

    // The swap: each row conditional on the version read in this transaction; null when it moved on
    moveService: ({ id, version, displayOrder }, session) =>
      Service.findOneAndUpdate({ _id: id, version }, { displayOrder, $inc: { version: 1 } }, { session, returnDocument: 'after' }).lean(),

    restoreService: ({ id }, session) =>
      Service.findOneAndUpdate({ _id: id, archivedAt: op({ $ne: null }) }, { archivedAt: null, active: true, $inc: { version: 1 } }, { session, returnDocument: 'after' }).lean(),

    otherActiveConsultations: (id, session) =>
      Service.countDocuments({ _id: op({ $ne: id }), kind: 'consultation', active: true, archivedAt: null }).session(session),

    // What still uses a service (SERVICE_IN_USE): upcoming confirmed appointments, standby entries still
    // waiting (removeAt ahead) and holds still active (not expired)
    async serviceUse(serviceId, now, session) {
      const [upcomingAppointments, waitingStandby, activeHolds] = await Promise.all([
        Appointment.countDocuments({ 'service.serviceId': serviceId, status: 'confirmed', endAt: op({ $gt: now }) }).session(session),
        StandbyEntry.countDocuments({ serviceId, status: 'waiting', removeAt: op({ $gt: now }) }).session(session),
        OwnerHold.countDocuments({ serviceId, status: 'active', expiresAt: op({ $gt: now }) }).session(session),
      ]);
      return { upcomingAppointments, waitingStandby, activeHolds };
    },

    // The weekly hours in force (rows without an effectiveFrom), for the longest-day check
    weeklyHours: (session) => OpeningHours.find({ effectiveFrom: null }, null, { session, sort: { weekday: 1 } }).lean(),

    settings: (session) => BookingSettings.findById('booking', null, { session }).lean(),

    // Conditional on the version the owner saw (B6B-G); null when it moved on
    updateSettings: ({ version, set }, session) =>
      BookingSettings.findOneAndUpdate({ _id: 'booking', version }, { ...set, $inc: { version: 1 } }, { session, returnDocument: 'after' }).lean(),

    // One weekday's row, conditional on the week's version (B6B-H); null when it moved on
    updateHoursDay: ({ weekday, version, intervals }, session) =>
      OpeningHours.findOneAndUpdate({ weekday, effectiveFrom: null, version }, { intervals, $inc: { version: 1 } }, { session, returnDocument: 'after' }).lean(),

    // Confirmed appointments still to start, for the post-commit "outside the new hours" list (ADM-01)
    upcomingConfirmed: (now) => Appointment.find({ status: 'confirmed', startAt: op({ $gt: now }) }, null, { sort: { startAt: 1, _id: 1 } }).lean(),

    insertAudit: (row, session) => AuditLog.create([row], { session }),
  };
}
