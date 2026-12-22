import { describe, it, expect } from 'vitest';
import { createMemoryLimiter, createUpstashLimiter, withFallback } from '../../src/lib/rateLimiters.js';
import { createFixedClock } from '../../src/lib/clock.js';

const recordingLogger = () => {
  const warnings = [];
  return { warnings, warn: (obj, msg) => warnings.push({ obj, msg }) };
};

describe('memory limiter (fixed window)', () => {
  it('allows up to the limit, then blocks until the window resets', async () => {
    const clock = createFixedClock('2026-11-02T12:00:00Z');
    const limiter = createMemoryLimiter({ limit: 2, windowMs: 60_000, clock });
    expect((await limiter.limit('ip:1')).success).toBe(true);
    expect((await limiter.limit('ip:1')).success).toBe(true);
    const blocked = await limiter.limit('ip:1');
    expect(blocked.success).toBe(false);
    expect(blocked.resetAt.toISOString()).toBe('2026-11-02T12:01:00.000Z');
    clock.advance(60_000);
    expect((await limiter.limit('ip:1')).success).toBe(true);
  });

  it('counts keys independently', async () => {
    const limiter = createMemoryLimiter({ limit: 1, windowMs: 60_000, clock: createFixedClock('2026-11-02T12:00:00Z') });
    expect((await limiter.limit('user:a')).success).toBe(true);
    expect((await limiter.limit('user:b')).success).toBe(true);
    expect((await limiter.limit('user:a')).success).toBe(false);
  });
});

describe('upstash limiter adapter', () => {
  it('maps the Upstash response to the limiter interface', async () => {
    const ratelimit = { limit: async () => ({ success: false, limit: 10, remaining: 0, reset: Date.parse('2026-11-02T12:01:00Z') }) };
    const result = await createUpstashLimiter({ ratelimit }).limit('user:a');
    expect(result).toEqual({ success: false, limit: 10, remaining: 0, resetAt: new Date('2026-11-02T12:01:00Z') });
  });
});

describe('withFallback', () => {
  const clock = createFixedClock('2026-11-02T12:00:00Z');
  const hanging = { limit: () => new Promise(() => {}) };
  const failing = {
    limit: async () => {
      throw new Error('ECONNREFUSED');
    },
  };

  it('F-RL-01: Upstash timing out falls back to the in-memory limiter and logs a warning', async () => {
    const logger = recordingLogger();
    const fallback = createMemoryLimiter({ limit: 1, windowMs: 60_000, clock });
    const limiter = withFallback({ primary: hanging, fallback, timeoutMs: 20, logger, clock });
    expect((await limiter.limit('user:a')).success).toBe(true);
    expect((await limiter.limit('user:a')).success).toBe(false);
    expect(logger.warnings.length).toBeGreaterThanOrEqual(1);
  });

  it('F-RL-01: a thrown Upstash error also falls back', async () => {
    const fallback = createMemoryLimiter({ limit: 5, windowMs: 60_000, clock });
    const limiter = withFallback({ primary: failing, fallback, timeoutMs: 20, logger: recordingLogger(), clock });
    expect((await limiter.limit('user:a')).success).toBe(true);
  });

  it('warns at most once per minute while Upstash stays down', async () => {
    const logger = recordingLogger();
    const fallback = createMemoryLimiter({ limit: 100, windowMs: 60_000, clock });
    const limiter = withFallback({ primary: failing, fallback, timeoutMs: 20, logger, clock });
    for (let i = 0; i < 5; i++) await limiter.limit('user:a');
    expect(logger.warnings).toHaveLength(1);
  });

  it('F-RL-02: fail-closed limiters reject with 503 SERVICE_UNAVAILABLE instead of falling back', async () => {
    const limiter = withFallback({ primary: hanging, failClosed: true, timeoutMs: 20, logger: recordingLogger(), clock });
    await expect(limiter.limit('user:a')).rejects.toMatchObject({ status: 503, code: 'SERVICE_UNAVAILABLE' });
  });

  it('uses the primary result when Upstash answers in time', async () => {
    const primary = { limit: async () => ({ success: false, limit: 3, remaining: 0, resetAt: clock.now() }) };
    const fallback = createMemoryLimiter({ limit: 100, windowMs: 60_000, clock });
    const limiter = withFallback({ primary, fallback, timeoutMs: 50, logger: recordingLogger(), clock });
    expect((await limiter.limit('user:a')).success).toBe(false);
  });
});
