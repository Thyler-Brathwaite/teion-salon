import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { Router } from 'express';
import { z } from 'zod';
import { createFixedClock } from '../../src/lib/clock.js';
import { validate } from '../../src/middleware/validate.js';
import { idempotency } from '../../src/middleware/idempotency.js';
import { createIdempotencyRepo } from '../../src/repositories/idempotencyRepo.js';
import { withBookingTxn } from '../../src/repositories/transaction.js';
import { domainError } from '../../src/domain/domainErrors.js';
import { buildApp, CUSTOMER } from '../support/buildApp.js';
import { startDb } from '../support/db.js';

let ctx;
beforeAll(async () => {
  ctx = await startDb();
});
afterAll(async () => {
  await ctx?.stop();
});

const HOUR = 3_600_000;
let clock;
let app;
let probes;
let runs;
let gates; // one per /slow run, so a test controls which attempt finishes first

const newGate = () => {
  let open;
  const promise = new Promise((resolve) => (open = resolve));
  return { promise, open: () => open() };
};
const gate = (run) => (gates[run] ??= newGate());

// Probe routes stand in for the booking routes: same middleware order
// (validate → idempotency), a transaction, and an in-transaction completion.
function probeRouter() {
  const router = Router();
  const idem = idempotency({ repo: createIdempotencyRepo(ctx.models), clock });
  const body = z.strictObject({ startAt: z.iso.datetime({ offset: true }).transform((s) => new Date(s)), note: z.string().optional() });

  const create = async (req, res) => {
    runs += 1;
    if (req.path.endsWith('/slow')) await gate(runs).promise;
    const result = await withBookingTxn(ctx.connection, async (session) => {
      const { insertedId } = await probes.insertOne({ startAt: req.valid.body.startAt }, { session });
      const response = { id: String(insertedId), startAt: req.valid.body.startAt.toISOString() };
      await req.idempotency.complete(201, response, session);
      return response;
    });
    res.status(201).json(result);
  };

  router.post('/probe', validate({ body }), idem, create);
  router.post('/probe-other', validate({ body }), idem, create);
  router.post('/probe/slow', validate({ body }), idem, create);
  router.post('/probe/reject', validate({ body }), idem, async () => {
    runs += 1;
    throw domainError('SLOT_IN_PAST');
  });
  // Attempt 1 completes the record in the transaction, then its commit fails
  // (transient); attempt 2 ends in a business error.
  router.post('/probe/commit-then-reject', validate({ body }), idem, async (req, res) => {
    runs += 1;
    let attempt = 0;
    await withBookingTxn(ctx.connection, async (session) => {
      attempt += 1;
      if (attempt > 1) throw domainError('SLOT_UNAVAILABLE');
      await probes.insertOne({ startAt: req.valid.body.startAt }, { session });
      await req.idempotency.complete(201, { ok: true }, session);
      await ctx.connection.db.admin().command({
        configureFailPoint: 'failCommand',
        mode: { times: 1 },
        data: { failCommands: ['commitTransaction'], errorCode: 112, errorLabels: ['TransientTransactionError'] },
      });
    });
    res.status(201).json({ ok: true });
  });
  router.post('/probe/crash', validate({ body }), idem, async () => {
    runs += 1;
    throw new Error('boom');
  });
  return router;
}

beforeEach(async () => {
  await ctx.reset();
  probes = ctx.connection.collection('probes');
  await probes.deleteMany({});
  runs = 0;
  gates = {};
  clock = createFixedClock('2026-11-02T12:00:00Z');
  ({ app } = buildApp({ clock, deps: { routers: { me: probeRouter() } } }));
});

const post = (path, body, key, user = CUSTOMER) => {
  const req = request(app).post(`/api/v1/me${path}`).set('x-test-user', user).send(body);
  return key === undefined ? req : req.set('Idempotency-Key', key);
};
const BODY = { startAt: '2026-11-04T14:00:00Z' };

describe('idempotency', () => {
  it('BKG-11 same key and same body → the identical 201, and the work ran once', async () => {
    const key = randomUUID();
    const first = await post('/probe', BODY, key);
    const second = await post('/probe', BODY, key);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.text).toBe(first.text);
    expect(runs).toBe(1);
    expect(await probes.countDocuments()).toBe(1);
  });

  it('BKG-12 same key, different body → 422 IDEMPOTENCY_KEY_REUSED', async () => {
    const key = randomUUID();
    await post('/probe', BODY, key);
    const res = await post('/probe', { startAt: '2026-11-04T15:00:00Z' }, key);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await probes.countDocuments()).toBe(1);
  });

  it.each([
    ['missing', undefined],
    ['not a UUID', 'abc'],
  ])('BKG-13 a key that is %s → 400, and nothing runs', async (_label, key) => {
    const res = await post('/probe', BODY, key);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(res.body.error.details.fields).toEqual([expect.objectContaining({ location: 'header', path: 'Idempotency-Key' })]);
    expect(runs).toBe(0);
  });

  it('BKG-13b another user sending the same key is processed separately', async () => {
    const key = randomUUID();
    await post('/probe', BODY, key);
    const other = await post('/probe', BODY, key, 'user_someone_else');
    expect(other.status).toBe(201);
    expect(await probes.countDocuments()).toBe(2);
  });

  it('the same instant written with an offset is the same request → replayed', async () => {
    const key = randomUUID();
    const first = await post('/probe', BODY, key);
    const second = await post('/probe', { startAt: '2026-11-04T10:00:00-04:00' }, key);
    expect(second.status).toBe(201);
    expect(second.text).toBe(first.text);
    expect(await probes.countDocuments()).toBe(1);
  });

  it('a key reused on a different route → 422 IDEMPOTENCY_KEY_REUSED', async () => {
    const key = randomUUID();
    await post('/probe', BODY, key);
    const res = await post('/probe-other', BODY, key);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('a request still running → a second one with the same key gets 409 REQUEST_IN_PROGRESS', async () => {
    const key = randomUUID();
    const first = post('/probe/slow', BODY, key);
    const firstDone = first.then((r) => r);
    await waitFor(() => runs === 1);
    const second = await post('/probe/slow', BODY, key);
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('REQUEST_IN_PROGRESS');
    gate(1).open();
    expect((await firstDone).status).toBe(201);
  });

  it('F-IDM-02 a stale lease is taken over; the old attempt is fenced off even if it finishes first', async () => {
    const key = randomUUID();
    const stale = post('/probe/slow', BODY, key).then((r) => r);
    await waitFor(() => runs === 1);
    clock.advance(31_000); // past the 30 s lease
    const takeover = post('/probe/slow', BODY, key).then((r) => r);
    await waitFor(() => runs === 2); // the takeover got its own lease and is running

    gate(1).open(); // the stale attempt finishes while the takeover is still running
    const late = await stale;
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('REQUEST_IN_PROGRESS');
    expect(await probes.countDocuments()).toBe(0); // its transaction was aborted

    gate(2).open();
    expect((await takeover).status).toBe(201);
    expect(await probes.countDocuments()).toBe(1);
  });

  it('a 4xx business error is stored and replayed without running again', async () => {
    const key = randomUUID();
    const first = await post('/probe/reject', BODY, key);
    await waitFor(async () => (await ctx.models.IdempotencyKey.findOne({ key }).lean())?.state === 'completed');
    const second = await post('/probe/reject', BODY, key);
    expect(first.status).toBe(422);
    expect(second.status).toBe(422);
    expect(second.body.error.code).toBe('SLOT_IN_PAST');
    expect(runs).toBe(1);
  });

  it('a completion written in a transaction that then failed to commit does not count: the final 4xx is stored and replayed', async () => {
    const key = randomUUID();
    const first = await post('/probe/commit-then-reject', BODY, key);
    expect(first.status).toBe(409);
    expect(first.body.error.code).toBe('SLOT_UNAVAILABLE');
    await waitFor(async () => (await ctx.models.IdempotencyKey.findOne({ key }).lean())?.state === 'completed');
    const retry = await post('/probe/commit-then-reject', BODY, key);
    expect(retry.status).toBe(409);
    expect(retry.body.error.code).toBe('SLOT_UNAVAILABLE'); // replayed, not REQUEST_IN_PROGRESS
    expect(runs).toBe(1);
    expect(await probes.countDocuments()).toBe(0);
  });

  it('a 5xx is not stored: retrying the same key runs the work again', async () => {
    const key = randomUUID();
    expect((await post('/probe/crash', BODY, key)).status).toBe(500);
    await waitFor(async () => (await ctx.models.IdempotencyKey.countDocuments({ key })) === 0);
    expect((await post('/probe/crash', BODY, key)).status).toBe(500);
    expect(runs).toBe(2);
  });

  it('a record past its 24 h expiry counts as gone even before the TTL monitor removes it', async () => {
    const key = randomUUID();
    await post('/probe', BODY, key);
    clock.advance(25 * HOUR);
    const res = await post('/probe', { startAt: '2026-11-05T14:00:00Z' }, key);
    expect(res.status).toBe(201);
    expect(await probes.countDocuments()).toBe(2);
  });
});

async function waitFor(check, timeoutMs = 5_000) {
  const until = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > until) throw new Error('waitFor timed out');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
