import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { expect } from 'vitest';
import { OWNER } from './buildApp.js';
import { clerkIdOf } from './seed.js';
import { tt } from './fixtures.js';

// Thin HTTP helpers shared by the booking integration tests. `env()` returns
// the current { app, fx } so helpers follow a test's setup.
export function bookingHttp(env) {
  const key = () => randomUUID();

  const customerBook = (name, service, localStart) =>
    request(env().app)
      .post('/api/v1/me/appointments')
      .set('x-test-user', clerkIdOf(name))
      .set('Idempotency-Key', key())
      .send({ serviceId: String(env().fx.services[service]._id), startAt: tt(localStart).toISOString() });

  const ownerBook = (name, service, localStart, body = {}) =>
    request(env().app)
      .post('/api/v1/admin/appointments')
      .set('x-test-user', OWNER)
      .set('Idempotency-Key', key())
      .send({ clientId: String(env().fx.clients[name]._id), serviceId: String(env().fx.services[service]._id), startAt: tt(localStart).toISOString(), notifyClient: true, ...body });

  const reschedule = (id, localStart, body = {}) =>
    request(env().app)
      .post(`/api/v1/admin/appointments/${id}/reschedule`)
      .set('x-test-user', OWNER)
      .set('Idempotency-Key', key())
      .send({ startAt: tt(localStart).toISOString(), notifyClient: true, ...body });

  const outcome = (id, which) => request(env().app).post(`/api/v1/admin/appointments/${id}/${which}`).set('x-test-user', OWNER).send({});

  const customerCancel = (name, id) =>
    request(env().app).post(`/api/v1/me/appointments/${id}/cancel`).set('x-test-user', clerkIdOf(name)).set('Idempotency-Key', key()).send({});

  const ownerCancel = (id) =>
    request(env().app).post(`/api/v1/admin/appointments/${id}/cancel`).set('x-test-user', OWNER).set('Idempotency-Key', key()).send({ reason: 'Owner cancel', notifyClient: true });

  // Asserts success and returns the body
  const ok = async (pending, status = 201) => {
    const res = await pending;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };

  return { customerBook, ownerBook, reschedule, outcome, customerCancel, ownerCancel, ok };
}

export const expectError = (res, status, code) => {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  expect(res.body.error.code).toBe(code);
};
