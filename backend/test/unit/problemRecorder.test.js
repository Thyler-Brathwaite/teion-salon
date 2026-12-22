import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createProblemRecorder, fingerprintOf, hashActor } from '../../src/domain/problemRecorder.js';
import { createFixedClock } from '../../src/lib/clock.js';

const T = new Date('2026-11-04T14:30:00Z');
const makeLogger = () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() });
const makeRepo = () => ({ bump: vi.fn().mockResolvedValue(undefined) });
const boom = { kind: 'server_error', area: 'POST /me/appointments', errName: 'TypeError', errCode: null, requestId: 'req-1' };

describe('problem recorder (B6c, F7B-B/C)', () => {
  let clock;
  beforeEach(() => {
    vi.useFakeTimers();
    clock = createFixedClock(T);
  });
  afterEach(() => vi.useRealTimers());

  it('PRB-01 one record becomes one bump with count 1 after the flush delay', async () => {
    const repo = makeRepo();
    const rec = createProblemRecorder({ repo, clock, logger: makeLogger() });
    rec.record(boom);
    expect(repo.bump).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(repo.bump).toHaveBeenCalledTimes(1);
    expect(repo.bump.mock.calls[0][0]).toMatchObject({
      fingerprint: fingerprintOf(boom),
      kind: 'server_error',
      area: 'POST /me/appointments',
      errName: 'TypeError',
      errCode: null,
      count: 1,
      firstAt: T,
      lastAt: T,
      lastRequestId: 'req-1',
      maxRows: 100,
    });
    rec.stop();
  });

  it('PRB-02 only whitelisted fields are passed on: no message, body, email or raw actor id', async () => {
    const repo = makeRepo();
    const rec = createProblemRecorder({ repo, clock, logger: makeLogger() });
    rec.record({ ...boom, actorId: 'user_abc', message: 'E11000 dup key { email: "a@b.com" }', body: { phone: '868' } });
    await rec.flush();
    const arg = repo.bump.mock.calls[0][0];
    expect(Object.keys(arg).sort()).toEqual(['area', 'count', 'errCode', 'errName', 'fingerprint', 'firstAt', 'kind', 'lastAt', 'lastRequestId', 'maxRows', 'people'].sort());
    expect(JSON.stringify(arg)).not.toContain('user_abc');
    expect(JSON.stringify(arg)).not.toContain('a@b.com');
    expect(arg.people).toEqual([hashActor('user_abc')]);
    rec.stop();
  });

  it('PRB-03 people are hashed, distinct and capped at 50 per flush', async () => {
    const repo = makeRepo();
    const rec = createProblemRecorder({ repo, clock, logger: makeLogger() });
    for (let i = 0; i < 80; i += 1) rec.record({ ...boom, actorId: `user_${i % 60}` });
    rec.record(boom); // signed out: no actor
    await rec.flush();
    const arg = repo.bump.mock.calls[0][0];
    expect(arg.count).toBe(81);
    expect(arg.people).toHaveLength(50);
    expect(new Set(arg.people).size).toBe(50);
    expect(hashActor('user_1')).toMatch(/^[0-9a-f]{16}$/);
    rec.stop();
  });

  it('PRB-04 1000 records of one kind inside 10 s make one write; a failing repo never throws to the caller', async () => {
    const logger = makeLogger();
    const repo = { bump: vi.fn().mockRejectedValue(new Error('db down')) };
    const rec = createProblemRecorder({ repo, clock, logger });
    expect(() => {
      for (let i = 0; i < 1000; i += 1) rec.record(boom);
    }).not.toThrow();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(repo.bump).toHaveBeenCalledTimes(1);
    expect(repo.bump.mock.calls[0][0].count).toBe(1000);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.error).not.toHaveBeenCalled();
    // the next window starts fresh
    rec.record(boom);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(repo.bump).toHaveBeenCalledTimes(2);
    rec.stop();
  });

  it('PRB-04b different kinds are separate writes; bad input is ignored without throwing', async () => {
    const repo = makeRepo();
    const rec = createProblemRecorder({ repo, clock, logger: makeLogger() });
    rec.record(boom);
    rec.record({ kind: 'job_failed', area: 'standbySweep', errName: 'MongoNetworkError', errCode: null });
    expect(() => rec.record(undefined)).not.toThrow();
    expect(() => rec.record({ kind: 'nonsense', area: 'x' })).not.toThrow();
    await rec.flush();
    expect(repo.bump).toHaveBeenCalledTimes(2);
    rec.stop();
  });

  it('PRB-04c stop() flushes what is pending and cancels the timer', async () => {
    const repo = makeRepo();
    const rec = createProblemRecorder({ repo, clock, logger: makeLogger() });
    rec.record(boom);
    await rec.stop();
    expect(repo.bump).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(repo.bump).toHaveBeenCalledTimes(1);
  });

  it('final review: stop() gives up after its time limit when the database never answers', async () => {
    const repo = { bump: vi.fn(() => new Promise(() => {})) }
    const rec = createProblemRecorder({ repo, clock, logger: makeLogger() })
    rec.record(boom)
    let done = false
    rec.stop({ timeoutMs: 3000 }).then(() => {
      done = true
    })
    await vi.advanceTimersByTimeAsync(2999)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(done).toBe(true)
  })

  it('long areas and error names are trimmed', async () => {
    const repo = makeRepo();
    const rec = createProblemRecorder({ repo, clock, logger: makeLogger() });
    rec.record({ ...boom, area: 'x'.repeat(500), errName: 'y'.repeat(500), errCode: 'z'.repeat(500) });
    await rec.flush();
    const arg = repo.bump.mock.calls[0][0];
    expect(arg.area.length).toBeLessThanOrEqual(120);
    expect(arg.errName.length).toBeLessThanOrEqual(80);
    expect(arg.errCode.length).toBeLessThanOrEqual(40);
    rec.stop();
  });
});
