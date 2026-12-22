import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { migrateReferenceData, seedReferenceData } from '../../src/repositories/migrate.js';
import { startDb } from '../support/db.js';
import { seedFixtures } from '../support/seed.js';
import { T0 } from '../support/fixtures.js';
import { DEFAULT_BOOKING_SETTINGS, SALON_SERVICES } from '../../src/domain/settings.js';

const SETTINGS_FOR_SWITCH = { ...DEFAULT_BOOKING_SETTINGS, timezone: 'America/Port_of_Spain' };

let ctx;
beforeAll(async () => {
  ctx = await startDb();
});
afterAll(async () => {
  await ctx?.stop();
});
beforeEach(async () => {
  await ctx.reset();
});

const id = () => new mongoose.Types.ObjectId();
const DUPLICATE_KEY = { code: 11000 };

describe('models and indexes', () => {
  it('two claims for the same granule cannot both exist (the no-overlap guarantee)', async () => {
    const { SlotClaim } = ctx.models;
    const slotStart = new Date('2026-11-04T14:00:00Z');
    await SlotClaim.create({ resourceId: 'teion', slotStart, holderType: 'appointment', holderId: id() });
    await expect(SlotClaim.create({ resourceId: 'teion', slotStart, holderType: 'block', holderId: id() })).rejects.toMatchObject(DUPLICATE_KEY);
    // A different resource may use the same granule
    await expect(SlotClaim.create({ resourceId: 'other', slotStart, holderType: 'appointment', holderId: id() })).resolves.toBeTruthy();
  });

  it('many walk-ins may have no Clerk user, but a Clerk user links to one client only', async () => {
    const { Client } = ctx.models;
    const client = (clerkUserId, email) => ({ clerkUserId, email, firstName: 'A', lastName: 'B', status: 'approved', tier: 'new', source: 'admin_created' });
    await Client.create(client(null, null));
    await Client.create(client(null, null));
    await Client.create(client('user_a', 'a@example.com'));
    await expect(Client.create(client('user_a', 'other@example.com'))).rejects.toMatchObject(DUPLICATE_KEY);
  });

  it('a webhook event id can be recorded once per provider', async () => {
    const { WebhookEvent } = ctx.models;
    const row = { provider: 'clerk', eventId: 'evt_1', receivedAt: new Date(), expiresAt: new Date(Date.now() + 1000) };
    await WebhookEvent.create(row);
    await expect(WebhookEvent.create(row)).rejects.toMatchObject(DUPLICATE_KEY);
    await expect(WebhookEvent.create({ ...row, provider: 'other' })).resolves.toBeTruthy();
  });

  it('clients default mergedIntoId to null', async () => {
    const { Client } = ctx.models;
    const c = await Client.create({ firstName: 'A', lastName: 'B', status: 'approved', tier: 'new', source: 'admin_created' });
    expect(c.mergedIntoId).toBeNull();
  });

  it('rejects fields the schema does not define (no mass assignment through a model)', async () => {
    const { Appointment } = ctx.models;
    await expect(Appointment.create({ clientId: id(), status: 'confirmed', price: 0 })).rejects.toThrow(/price/);
  });

  it('seeding reference data twice leaves exactly one copy of each', async () => {
    const { BookingSettings, OpeningHours, Service } = ctx.models;
    await seedReferenceData(ctx.models, { timezone: 'America/Port_of_Spain' });
    await seedReferenceData(ctx.models, { timezone: 'America/Port_of_Spain' });
    expect(await BookingSettings.countDocuments()).toBe(1);
    expect(await OpeningHours.countDocuments()).toBe(7);
    expect(await Service.countDocuments()).toBe(24);
    const settings = await BookingSettings.findOne().lean();
    expect(settings).toMatchObject({ timezone: 'America/Port_of_Spain', slotGranularityMinutes: 15, startIncrementMinutes: 30, minNoticeMinutes: 720 });
    const wednesday = await OpeningHours.findOne({ weekday: 3 }).lean();
    expect(wednesday.intervals).toEqual([{ start: '09:00', end: '17:00' }]);
    expect((await OpeningHours.findOne({ weekday: 2 }).lean()).intervals).toEqual([]);
  });

  it('seeding never overwrites what the owner changed', async () => {
    const { BookingSettings } = ctx.models;
    await seedReferenceData(ctx.models, { timezone: 'America/Port_of_Spain' });
    await BookingSettings.updateOne({}, { minNoticeMinutes: 1440 });
    await seedReferenceData(ctx.models, { timezone: 'America/Port_of_Spain' });
    expect((await BookingSettings.findOne().lean()).minNoticeMinutes).toBe(1440);
  });

  it('the 08 §0 fixtures load against the strict schemas (test harness check)', async () => {
    const { services, clients } = await seedFixtures(ctx.models);
    expect(services.STY).toMatchObject({ durationMinutes: 60, bufferAfterMinutes: 15, active: true });
    expect(services.ARC.active).toBe(false);
    expect(clients.WALK).toMatchObject({ clerkUserId: null, email: null });
    expect(clients.PEN).toMatchObject({ clerkUserId: 'user_pen', status: 'pending' });
    expect(await ctx.models.OpeningHours.countDocuments()).toBe(7);
  });

  // The seed table of the pricing part 1 plan: slug, name, group, priceType, price, longest, shortest, gap, level, questions, extras, description
  const EXT_NOTE = 'Each bundle after 3: +TTD 100. Colour, cutting and updos cost extra.';
  const COLOUR_NOTE = 'Toning and cellophane are extra when needed.';
  const TEION_LIST = [
    ['sew-in-leave-out', 'Sew-in with leave-out', 'extensions', 'from', 70000, 120, null, 15, 'none', ['bundles'], EXT_NOTE, 'A sew-in with your own hair left out to blend. 3 bundles included.'],
    ['closure-installation', 'Closure installation', 'extensions', 'from', 80000, 120, null, 15, 'none', ['bundles'], EXT_NOTE, 'A 4×4 or 5×5 closure, glueless or glued, installed and styled. 3 bundles included.'],
    ['frontal-installation', 'Frontal installation', 'extensions', 'from', 90000, 150, null, 15, 'none', ['bundles'], EXT_NOTE, 'A 13×4 or 13×6 frontal, installed and styled. 3 bundles included.'],
    ['wig-installation', 'Wig installation', 'extensions', 'from', 60000, 120, null, 15, 'none', [], 'Colour, cutting and updos cost extra.', 'Your wig fitted, installed and styled.'],
    ['roots-touch-up', 'Roots touch-up', 'colour', 'from', 35000, 180, 120, 15, 'required', ['thickness'], COLOUR_NOTE, 'Colour on your new growth. The time depends on how much has grown.'],
    ['colour-short', 'Short hair colour', 'colour', 'from', 42000, 180, 120, 15, 'required', ['thickness'], COLOUR_NOTE, 'One flat colour, no highlights or bleaching, with a full blow-dry and light finish.'],
    ['colour-medium-long', 'Medium to long hair colour', 'colour', 'from', 52000, 180, 120, 15, 'required', ['length', 'thickness'], COLOUR_NOTE, 'One flat colour, no highlights or bleaching, with a full blow-dry and light finish.'],
    ['highlights-crown', 'Highlights, crown only', 'colour', 'from', 35000, 180, 120, 15, 'required', ['length', 'thickness'], COLOUR_NOTE, 'Highlights on the crown. The price varies with length.'],
    ['highlights-half', 'Highlights, half head', 'colour', 'from', 45000, 180, 120, 15, 'required', ['length', 'thickness'], COLOUR_NOTE, 'The price varies with length and thickness.'],
    ['highlights-full', 'Highlights, full head', 'colour', 'from', 65000, 180, 120, 15, 'required', ['length', 'thickness'], COLOUR_NOTE, 'The price varies with length, thickness and the size of the highlights.'],
    ['balayage', 'Balayage', 'colour', 'consultation', null, 360, 240, 15, 'required', ['length', 'thickness'], '', 'Hand-painted, blended colour, priced at your consultation.'],
    ['grey-blending', 'Grey blending', 'colour', 'consultation', null, 360, 240, 15, 'required', ['length', 'thickness'], '', 'Grey blended softly into your colour, priced at your consultation.'],
    ['relaxer-root-touch-up', 'Relaxer root touch-up', 'relaxer', 'from', 42000, 120, null, 15, 'recommended', [], '', 'A relaxer on your new growth, any length.'],
    ['virgin-relaxer', 'Virgin relaxer', 'relaxer', 'consultation', null, 120, null, 15, 'required', ['length', 'thickness'], '', 'A first relaxer on hair that has never been relaxed.'],
    ['keratin-root-touch-up', 'Keratin root touch-up', 'keratin', 'from', 90000, 240, 180, 15, 'recommended', ['thickness'], '', 'Keratin on your new growth.'],
    ['keratin-medium', 'Keratin, medium length', 'keratin', 'from', 150000, 240, 180, 15, 'recommended', ['thickness'], '', 'The price varies with thickness.'],
    ['keratin-full', 'Keratin, full head', 'keratin', 'consultation', null, 240, 180, 15, 'required', ['length', 'thickness'], '', 'Priced at your consultation.'],
    ['cut-short', 'Short cut and style', 'cutting', 'from', 25000, 120, 60, 15, 'none', [], '', 'A cut and style for short hair.'],
    ['cut-medium-long', 'Medium to long cut', 'cutting', 'from', 35000, 120, 60, 15, 'none', ['length'], '', 'A cut and style for medium to long hair.'],
    ['pixie-relaxer', 'Pixie cut and relaxer', 'pixie', 'from', 48000, 240, 180, 15, 'recommended', [], '', 'A pixie cut with a relaxer.'],
    ['pixie-relaxer-colour', 'Pixie cut, relaxer and colour', 'pixie', 'from', 68000, 240, 180, 15, 'required', [], '', 'A pixie cut with a relaxer and colour.'],
    ['wedding-salon', 'Wedding styling at the salon', 'weddings', 'from', 52000, 90, 45, 15, 'required', [], 'Each extra person or service is extra.', 'Bridal styling at the salon, after your consultation.'],
    ['wedding-home', 'Wedding styling at your home', 'weddings', 'from', 180000, 240, null, 15, 'required', [], 'The price depends on location. Each extra person or service is extra.', 'Bridal styling at your home, after your consultation.'],
    ['consultation', 'Consultation', null, 'fixed', 15000, 20, null, 10, 'none', [], '', '20 minutes with Teion to plan your hair and get a firm price.'],
  ];
  const pick = (s) => [s.slug, s.name, s.group, s.priceType, s.priceCents, s.durationMinutes, s.shortestMinutes, s.bufferAfterMinutes, s.consultation, s.questions, s.extrasNote, s.description];
  const NO_SWITCH = { archived: 0, inserted: 0, updated: 0, standbyRemoved: 0 };

  it("★SVC-05: a fresh seed holds Teion's 24 services in order, and the switch never runs on it", async () => {
    await seedReferenceData(ctx.models, { timezone: 'America/Port_of_Spain' });
    const rows = await ctx.models.Service.find().sort({ displayOrder: 1 }).lean();
    expect(rows.map(pick)).toEqual(TEION_LIST);
    expect(rows.map((s) => s.kind)).toEqual([...Array(23).fill('service'), 'consultation']);
    expect(rows.every((s) => s.currency === 'TTD' && s.version === 1 && s.active)).toBe(true);
    const settings = await ctx.models.BookingSettings.findById('booking').lean();
    expect(settings).toMatchObject({ servicesSeeded: true, salonServicesLoaded: true });
    expect((await migrateReferenceData(ctx.models, { now: T0 })).switched).toEqual(NO_SWITCH);
  });

  it('SVC-04: the migration gives services written before B6a the kind "service", once', async () => {
    const { Service } = ctx.models;
    const raw = (slug) => ({ slug, name: slug, description: '', durationMinutes: 60, bufferAfterMinutes: 15, priceCents: null, currency: 'TTD', active: true, archivedAt: null, displayOrder: 0, version: 3 });
    await Service.collection.insertOne(raw('old-a'));
    await Service.collection.insertOne(raw('old-b'));
    expect(await migrateReferenceData(ctx.models, { now: T0 })).toMatchObject({ kindsSet: 2, refreshed: 0 });
    expect((await Service.find().lean()).map((s) => s.kind)).toEqual(['service', 'service']);
    expect(await migrateReferenceData(ctx.models, { now: T0 })).toMatchObject({ kindsSet: 0, refreshed: 0 });
  });

  // Final review, Important 1: the owner can delete services now (B6B-F)
  it('a deleted seed service stays deleted when the server starts again', async () => {
    const { Service } = ctx.models;
    await seedReferenceData(ctx.models, { timezone: 'America/Port_of_Spain' });
    const count = await Service.countDocuments();
    await Service.deleteOne({ slug: 'cut-short' });
    await migrateReferenceData(ctx.models, { now: T0 });
    await seedReferenceData(ctx.models, { timezone: 'America/Port_of_Spain' });
    expect(await Service.countDocuments()).toBe(count - 1);
    expect(await Service.findOne({ slug: 'cut-short' }).lean()).toBeNull();
  });

  it("the refresh of untouched (version 1) seed rows uses Teion's list, never an owner-made or edited row", async () => {
    const { Service } = ctx.models;
    await seedReferenceData(ctx.models, { timezone: 'America/Port_of_Spain' });
    await Service.collection.updateOne({ slug: 'cut-short' }, { $set: { name: 'Old cut', priceCents: 1 } });
    await Service.collection.updateOne({ slug: 'balayage' }, { $set: { name: 'Mine', version: 2 } });
    await Service.collection.updateOne({ slug: 'keratin-full' }, { $set: { name: 'Owner made', createdByOwner: true } });
    expect((await migrateReferenceData(ctx.models, { now: T0 })).refreshed).toBe(1);
    expect(await Service.findOne({ slug: 'cut-short' }).lean()).toMatchObject({ name: 'Short cut and style', priceCents: 25000, version: 1 });
    expect(await Service.findOne({ slug: 'balayage' }).lean()).toMatchObject({ name: 'Mine' });
    expect(await Service.findOne({ slug: 'keratin-full' }).lean()).toMatchObject({ name: 'Owner made' });
    expect((await migrateReferenceData(ctx.models, { now: T0 })).refreshed).toBe(0);
  });

  it("★SVC-06: the one-time switch archives every service not on Teion's list, updates two in place and inserts the rest", async () => {
    const { Service, StandbyEntry, BookingSettings } = ctx.models;
    // A database as it is before pricing part 1: the old seven, seeded, plus a test service
    await BookingSettings.collection.insertOne({ _id: 'booking', ...SETTINGS_FOR_SWITCH, servicesSeeded: true });
    const old = [
      ['hair-styling', 1], ['wig-installation', 1], ['makeup', 2], ['hair-color', 1],
      ['hair-care', 1], ['hair-makeover', 3], ['consultation', 1], ['postman-test', 1],
    ];
    for (const [slug, version] of old) {
      await Service.collection.insertOne({ slug, name: slug, description: '', durationMinutes: 60, bufferAfterMinutes: 15, priceCents: 1000, currency: 'TTD', active: true, archivedAt: null, displayOrder: 0, kind: slug === 'consultation' ? 'consultation' : 'service', version, createdByOwner: slug === 'postman-test' });
    }
    const idOf = async (slug) => (await Service.findOne({ slug }).lean())._id;
    const entry = async (slug) => StandbyEntry.create({ clientId: id(), serviceId: await idOf(slug), serviceName: slug, preferredDate: '2026-11-20', status: 'waiting', addedBy: 'client' });
    const gone = await entry('hair-styling');
    const kept = await entry('wig-installation');

    const result = await migrateReferenceData(ctx.models, { now: T0 });
    expect(result.switched).toEqual({ archived: 6, inserted: 22, updated: 2, standbyRemoved: 1 });

    const all = await Service.find().lean();
    const archived = all.filter((s) => !s.active);
    expect(archived.map((s) => s.slug).sort()).toEqual(['hair-care', 'hair-color', 'hair-makeover', 'hair-styling', 'makeup', 'postman-test']);
    expect(archived.every((s) => s.archivedAt?.getTime() === T0.getTime())).toBe(true);
    const active = all.filter((s) => s.active).sort((a, b) => a.displayOrder - b.displayOrder);
    expect(active.map(pick)).toEqual(TEION_LIST);
    expect(active.find((s) => s.slug === 'wig-installation').version).toBe(2);
    expect(active.find((s) => s.slug === 'consultation').version).toBe(2);
    expect(active.find((s) => s.slug === 'sew-in-leave-out').version).toBe(1);
    expect((await StandbyEntry.findById(gone._id).lean()).status).toBe('removed');
    expect((await StandbyEntry.findById(kept._id).lean()).status).toBe('waiting');
    expect(await BookingSettings.findById('booking').lean()).toMatchObject({ salonServicesLoaded: true });

    // A second start changes nothing
    expect((await migrateReferenceData(ctx.models, { now: T0 })).switched).toEqual(NO_SWITCH);
    expect(await Service.countDocuments()).toBe(all.length);
  });

  // Fresh review, Important 2: a crash after the archive and before the standby step
  it('SVC-06b: a switch that stopped after archiving still removes the waiting standby entries on the archived services', async () => {
    const { Service, StandbyEntry, BookingSettings } = ctx.models;
    await BookingSettings.collection.insertOne({ _id: 'booking', ...SETTINGS_FOR_SWITCH, servicesSeeded: true });
    // Half-switched: hair-styling already archived, its entry still waiting; the flag not yet set
    await Service.collection.insertOne({ slug: 'hair-styling', name: 'hair-styling', description: '', durationMinutes: 60, bufferAfterMinutes: 15, priceCents: 1000, currency: 'TTD', active: false, archivedAt: T0, displayOrder: 0, kind: 'service', version: 1 });
    const svc = await Service.findOne({ slug: 'hair-styling' }).lean();
    const stuck = await StandbyEntry.create({ clientId: id(), serviceId: svc._id, serviceName: 'hair-styling', preferredDate: '2026-11-20', status: 'waiting', addedBy: 'client' });

    const result = await migrateReferenceData(ctx.models, { now: T0 });
    expect(result.switched).toMatchObject({ archived: 0, standbyRemoved: 1 });
    expect((await StandbyEntry.findById(stuck._id).lean()).status).toBe('removed');
    expect(await BookingSettings.findById('booking').lean()).toMatchObject({ salonServicesLoaded: true });
  });

  // Pricing part 2, Task 7 (a part 1 leftover): a start that stopped after updating some seed rows doesn't bump them again
  it('SVC-06c: a second run of a half-done switch bumps a row that already holds its new values at most once', async () => {
    const { Service, BookingSettings } = ctx.models;
    await BookingSettings.collection.insertOne({ _id: 'booking', ...SETTINGS_FOR_SWITCH, servicesSeeded: true });
    const { version: _v, ...wig } = SALON_SERVICES.find((s) => s.slug === 'wig-installation');
    // Already switched in place by the first run (version 1 -> 2), the flag not yet set
    await Service.collection.insertOne({ ...wig, active: true, archivedAt: null, createdByOwner: false, version: 2 });
    // Not reached by the first run: still the old consultation
    await Service.collection.insertOne({ slug: 'consultation', name: 'Consultation', description: '', durationMinutes: 30, bufferAfterMinutes: 0, priceCents: 0, currency: 'TTD', active: true, archivedAt: null, displayOrder: 6, kind: 'consultation', version: 1 });

    const result = await migrateReferenceData(ctx.models, { now: T0 });
    expect((await Service.findOne({ slug: 'wig-installation' }).lean()).version).toBe(2);
    expect(await Service.findOne({ slug: 'consultation' }).lean()).toMatchObject({ version: 2, durationMinutes: 20, priceCents: 15000 });
    expect(result.switched.updated).toBe(1);
  });

  it('★SVC-09: old appointments keep their snapshot through the switch', async () => {
    const { Service, Appointment, BookingSettings } = ctx.models;
    await BookingSettings.collection.insertOne({ _id: 'booking', ...SETTINGS_FOR_SWITCH, servicesSeeded: true });
    await Service.collection.insertOne({ slug: 'hair-styling', name: 'Hair Styling', description: '', durationMinutes: 60, bufferAfterMinutes: 15, priceCents: 25000, currency: 'TTD', active: true, archivedAt: null, displayOrder: 1, kind: 'service', version: 1 });
    const svc = await Service.findOne({ slug: 'hair-styling' }).lean();
    const snapshot = { serviceId: svc._id, name: 'Hair Styling', durationMinutes: 60, bufferAfterMinutes: 15, priceCents: 25000, currency: 'TTD', kind: 'service', serviceVersion: 1 };
    await Appointment.collection.insertOne({ clientId: id(), service: snapshot, startAt: T0, endAt: T0, blockEndAt: T0, status: 'completed', createdAt: T0, updatedAt: T0 });
    await migrateReferenceData(ctx.models, { now: T0 });
    expect((await Appointment.findOne().lean()).service).toEqual(snapshot);
  });

  it('★SVC-07: a service written before pricing part 1 reads with the P1-B defaults', async () => {
    const { Service } = ctx.models;
    await Service.collection.insertOne({ slug: 'old', name: 'Old', description: '', durationMinutes: 60, bufferAfterMinutes: 15, priceCents: 25000, currency: 'TTD', active: true, archivedAt: null, displayOrder: 0, kind: 'service', version: 2 });
    const doc = await Service.findOne({ slug: 'old' });
    expect(doc.toObject()).toMatchObject({ group: null, shortestMinutes: null, priceType: 'fixed', consultation: 'none', questions: [], extrasNote: '' });
  });

  it('SVC-07: the new service fields are validated', async () => {
    const { Service } = ctx.models;
    const base = (slug, fields) => ({ slug, name: slug, durationMinutes: 180, bufferAfterMinutes: 15, priceCents: 35000, ...fields });
    await expect(Service.create(base('ok', { group: 'colour', shortestMinutes: 120, priceType: 'from', consultation: 'required', questions: ['length', 'thickness'], extrasNote: 'Toning is extra.' }))).resolves.toBeTruthy();
    await expect(Service.create(base('consult-price', { priceType: 'consultation', priceCents: null }))).resolves.toBeTruthy();
    await expect(Service.create(base('bad-group', { group: 'balayage' }))).rejects.toThrow(/group/);
    await expect(Service.create(base('too-short', { shortestMinutes: 240 }))).rejects.toThrow(/shortestMinutes/);
    await expect(Service.create(base('off-grid', { shortestMinutes: 50 }))).rejects.toThrow(/shortestMinutes/);
    await expect(Service.create(base('consult-with-price', { priceType: 'consultation', priceCents: 100 }))).rejects.toThrow(/priceCents/);
    await expect(Service.create(base('from-no-price', { priceType: 'from', priceCents: null }))).rejects.toThrow(/priceCents/);
    await expect(Service.create(base('bad-level', { consultation: 'maybe' }))).rejects.toThrow(/consultation/);
    await expect(Service.create(base('bad-question', { questions: ['colour'] }))).rejects.toThrow(/questions/);
  });

  it('idempotency records are unique per user and key, and expire by TTL', async () => {
    const indexes = await ctx.models.IdempotencyKey.collection.indexes();
    expect(indexes).toContainEqual(expect.objectContaining({ key: { scope: 1, key: 1 }, unique: true }));
    expect(indexes).toContainEqual(expect.objectContaining({ key: { expiresAt: 1 }, expireAfterSeconds: 0 }));
  });
});
