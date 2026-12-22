import { HOURS, SETTINGS, STY, WIG, MKO, Z60, ARC, T0 } from './fixtures.js';

// Puts the 08 §0 fixtures into the database. Services get real ObjectIds;
// clients get clerkUserId `user_<name>` (C-WALK has none and no email).
const CLIENTS = {
  RET: { status: 'approved', tier: 'returning' },
  RET2: { status: 'approved', tier: 'returning' },
  NEW: { status: 'approved', tier: 'new' },
  NEW2: { status: 'approved', tier: 'new' },
  PEN: { status: 'pending', tier: 'new' },
  REJ: { status: 'rejected', tier: 'new' },
  SUS: { status: 'suspended', tier: 'returning' },
  WALK: { status: 'approved', tier: 'returning' },
};

// A signed-in user with no client record
export const U_NONE = 'user_none';

export const clerkIdOf = (name) => `user_${name.toLowerCase()}`;

export async function seedFixtures(models, { hours = HOURS, settings = {} } = {}) {
  const { BookingSettings, OpeningHours, Service, Client } = models;
  await BookingSettings.create({
    ...SETTINGS,
    defaultBufferMinutes: 15,
    standbyRemoveBeforeHours: 48,
    maxActiveStandbyPerClient: 3,
    ownerHoldMinutes: 20,
    salonPhone: '(868) 752-3174',
    version: 1,
    ...settings,
  });
  await OpeningHours.insertMany(hours.map((day) => ({ ...day })));

  const services = {};
  for (const [index, fixture] of [STY, WIG, MKO, Z60, ARC].entries()) {
    const { _id, ...fields } = fixture;
    services[_id] = (
      await Service.create({ ...fields, slug: _id.toLowerCase(), name: `Service ${_id}`, priceCents: 10_000 * (index + 1), currency: 'TTD', displayOrder: index, version: 1 })
    ).toObject();
  }

  const clients = {};
  let n = 0;
  for (const [name, { status, tier }] of Object.entries(CLIENTS)) {
    n += 1;
    const walkIn = name === 'WALK';
    clients[name] = (
      await Client.create({
        clerkUserId: walkIn ? null : clerkIdOf(name),
        email: walkIn ? null : `${name.toLowerCase()}@example.com`,
        phone: `+1868555${String(100 + n).padStart(4, '0')}`,
        firstName: name,
        lastName: 'Client',
        status,
        tier,
        source: walkIn ? 'admin_created' : 'self_signup',
        // Before the tests' fixed clock (T0), never the real date: otherwise
        // records the app creates at T0 sort as older once real time passes T0.
        createdAt: new Date(T0.getTime() - 30 * 86_400_000 + n * 60_000),
      })
    ).toObject();
  }
  return { services, clients };
}
