import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createFixedClock } from '../../src/lib/clock.js';
import { buildBookingApp, OWNER } from './buildApp.js';
import { seedFixtures, clerkIdOf } from './seed.js';
import { T0, tt } from './fixtures.js';

// Two app instances on one database, each with its own BookingService, sharing
// one fixed clock: the multi-instance setup of the concurrency suite (08 §7).
// Each instance's hooks object can be filled in per test.
export async function startTwoApps(ctx, { extraClients = 0 } = {}) {
  await ctx.reset();
  const fx = await seedFixtures(ctx.models);
  for (let i = 1; i <= extraClients; i += 1) {
    const name = `C${String(i).padStart(2, '0')}`;
    fx.clients[name] = (
      await ctx.models.Client.create({
        clerkUserId: clerkIdOf(name),
        email: `${name.toLowerCase()}@example.com`,
        phone: `+1868556${String(i).padStart(4, '0')}`,
        firstName: name,
        lastName: 'Client',
        status: 'approved',
        tier: 'returning',
        source: 'self_signup',
      })
    ).toObject();
  }
  const clock = createFixedClock(T0);
  const hooks = [{}, {}];
  const apps = [];
  for (const h of hooks) apps.push((await buildBookingApp(ctx, { clock, hooks: h })).app);
  return { fx, clock, hooks, apps, ...requests(apps, fx) };
}

// HTTP helpers that name the instance (0 or 1) each request goes to.
function requests(apps, fx) {
  const post = (i, path, user, body, key = randomUUID()) => {
    const req = request(apps[i]).post(`/api/v1${path}`).set('x-test-user', user);
    return (key ? req.set('Idempotency-Key', key) : req).send(body);
  };
  const id = (doc) => String(doc._id);
  return {
    post,
    customerBook: (i, name, service, local, key) => post(i, '/me/appointments', clerkIdOf(name), { serviceId: id(fx.services[service]), startAt: tt(local).toISOString() }, key),
    ownerBook: (i, name, service, local, body = {}) =>
      post(i, '/admin/appointments', OWNER, { clientId: id(fx.clients[name]), serviceId: id(fx.services[service]), startAt: tt(local).toISOString(), notifyClient: true, ...body }),
    customerCancel: (i, name, apptId) => post(i, `/me/appointments/${apptId}/cancel`, clerkIdOf(name), {}),
    ownerCancel: (i, apptId) => post(i, `/admin/appointments/${apptId}/cancel`, OWNER, { reason: 'Owner cancel', notifyClient: true }),
    reschedule: (i, apptId, local) => post(i, `/admin/appointments/${apptId}/reschedule`, OWNER, { startAt: tt(local).toISOString(), notifyClient: true }),
    closure: (i, from, to) => post(i, '/admin/closures', OWNER, { startAt: tt(from).toISOString(), endAt: tt(to).toISOString() }),
    hold: (i, service, local) => post(i, '/admin/holds', OWNER, { serviceId: id(fx.services[service]), startAt: tt(local).toISOString() }),
    releaseHold: (i, holdId) => post(i, `/admin/holds/${holdId}/release`, OWNER, {}, null),
  };
}

// Active reservations as [startAt, endAt) intervals: what must never overlap.
export async function activeReservations(models, now) {
  const appointments = (await models.Appointment.find({ status: 'confirmed' }).lean()).filter((a) => a.blockEndAt > now);
  const holds = (await models.OwnerHold.find({ status: 'active' }).lean()).filter((h) => h.expiresAt > now);
  const closures = await models.Closure.find().lean();
  return [
    ...appointments.map((a) => ({ kind: 'appointment', id: String(a._id), startAt: a.startAt, endAt: a.blockEndAt })),
    ...holds.map((h) => ({ kind: 'hold', id: String(h._id), startAt: h.startAt, endAt: h.blockEndAt })),
    ...closures.map((c) => ({ kind: 'closure', id: String(c._id), startAt: c.startAt, endAt: c.endAt })),
  ];
}

export function overlappingPairs(reservations) {
  const pairs = [];
  for (let i = 0; i < reservations.length; i += 1) {
    for (let j = i + 1; j < reservations.length; j += 1) {
      const [a, b] = [reservations[i], reservations[j]];
      if (a.startAt < b.endAt && b.startAt < a.endAt) pairs.push([a, b]);
    }
  }
  return pairs;
}
