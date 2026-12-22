import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Router } from 'express';
import request from 'supertest';
import { buildApp, OWNER } from '../support/buildApp.js';
import { AppError } from '../../src/lib/errors.js';
import { startJobs } from '../../src/jobs/scheduler.js';
import { createOutboxSender } from '../../src/domain/outboxSender.js';
import { createFixedClock } from '../../src/lib/clock.js';

// B6c (F7B-B): where problems are recorded
function probeApp() {
  const problems = { record: vi.fn() };
  const pub = Router();
  pub.get('/boom/:id/thing/:n', () => {
    const err = new TypeError('secret value a@b.com');
    err.code = 'E_SOMETHING';
    throw err;
  });
  pub.post('/busy', () => {
    throw new AppError(503, 'BOOKING_BUSY_RETRY', 'busy');
  });
  pub.get('/db', () => {
    const err = new Error('no server');
    err.name = 'MongoServerSelectionError';
    throw err;
  });
  pub.get('/bad', () => {
    throw new AppError(400, 'VALIDATION_FAILED', 'nope');
  });
  pub.get('/conflict', () => {
    throw new AppError(409, 'SLOT_UNAVAILABLE', 'taken');
  });
  const { app } = buildApp({ deps: { problems, routers: { public: pub } } });
  return { app, problems };
}

describe('the error handler records server-side problems (PRB-06a)', () => {
  it('a 500 is recorded with the route pattern, the error name and code, the signed-in actor and the request id, never the message', async () => {
    const { app, problems } = probeApp();
    const res = await request(app).get('/api/v1/boom/6720f0c3a1b2c3d4e5f60718/thing/42?email=a@b.com').set('x-test-user', OWNER);
    expect(res.status).toBe(500);
    expect(problems.record).toHaveBeenCalledTimes(1);
    const arg = problems.record.mock.calls[0][0];
    expect(arg).toEqual({ kind: 'server_error', area: 'GET /api/v1/boom/:id/thing/:id', errName: 'TypeError', errCode: 'E_SOMETHING', actorId: undefined, requestId: res.headers['x-request-id'] });
    expect(JSON.stringify(arg)).not.toContain('a@b.com');
  });

  it('a 503 is recorded by its code', async () => {
    const { app, problems } = probeApp();
    expect((await request(app).post('/api/v1/busy').send({})).status).toBe(503);
    expect((await request(app).get('/api/v1/db')).status).toBe(503);
    expect(problems.record.mock.calls.map(([a]) => [a.kind, a.area, a.errCode])).toEqual([
      ['unavailable', 'POST /api/v1/busy', 'BOOKING_BUSY_RETRY'],
      ['unavailable', 'GET /api/v1/db', 'SERVICE_UNAVAILABLE'],
    ]);
  });

  it('4xx answers are never recorded (people\'s mistakes and bots)', async () => {
    const { app, problems } = probeApp();
    expect((await request(app).get('/api/v1/bad')).status).toBe(400);
    expect((await request(app).get('/api/v1/conflict')).status).toBe(409);
    expect((await request(app).get('/api/v1/nowhere')).status).toBe(404);
    expect(problems.record).not.toHaveBeenCalled();
  });

  it('a recorder that throws never changes the answer', async () => {
    const { app, problems } = probeApp();
    problems.record.mockImplementation(() => {
      throw new Error('recorder broke');
    });
    const res = await request(app).get('/api/v1/boom/1/thing/2');
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('INTERNAL');
  });
});

describe('jobs and the email sender record problems', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('a failed job records job_failed with its name', async () => {
    const problems = { record: vi.fn() };
    const logger = { error: vi.fn(), warn: vi.fn(), info: vi.fn() };
    const err = new Error('x');
    err.name = 'MongoNetworkError';
    const { stop } = startJobs({ jobs: [{ name: 'standby-sweep', everyMs: 1000, run: vi.fn().mockRejectedValue(err) }], logger, problems });
    await vi.advanceTimersByTimeAsync(1000);
    expect(problems.record).toHaveBeenCalledWith({ kind: 'job_failed', area: 'standby-sweep', errName: 'MongoNetworkError', errCode: null });
    stop();
  });

  it('a failed drain of the email queue records email_queue', async () => {
    vi.useRealTimers();
    const problems = { record: vi.fn() };
    const logger = { error: vi.fn(), warn: vi.fn(), info: vi.fn() };
    const err = new Error('down');
    err.name = 'MongoNetworkError';
    const repo = { claimNext: vi.fn().mockRejectedValue(err) };
    const sender = createOutboxSender({ repo, mailer: {}, clock: createFixedClock('2026-11-04T14:30:00Z'), logger, instanceId: 't', problems });
    sender.kick();
    await sender.idle();
    expect(problems.record).toHaveBeenCalledWith({ kind: 'email_queue', area: 'email queue', errName: 'MongoNetworkError', errCode: null });
  });
});
