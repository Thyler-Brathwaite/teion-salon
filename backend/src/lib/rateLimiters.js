import { serviceUnavailable } from './errors.js';

// Every limiter has: limit(key) -> { success, limit, remaining, resetAt: Date }

const MAX_TRACKED_KEYS = 10_000;

// Fixed-window counter, per instance. Used for reads and as the Upstash fallback.
export function createMemoryLimiter({ limit, windowMs, clock }) {
  const windows = new Map();

  return {
    async limit(key) {
      const now = clock.now().getTime();
      const windowStart = now - (now % windowMs);
      let entry = windows.get(key);
      if (!entry || entry.windowStart !== windowStart) {
        if (windows.size >= MAX_TRACKED_KEYS) {
          for (const [k, v] of windows) if (v.windowStart !== windowStart) windows.delete(k);
        }
        entry = { windowStart, count: 0 };
        windows.set(key, entry);
      }
      entry.count += 1;
      return {
        success: entry.count <= limit,
        limit,
        remaining: Math.max(0, limit - entry.count),
        resetAt: new Date(windowStart + windowMs),
      };
    },
  };
}

// Allows a call only if every limiter does (writes: 10 a minute and 30 an hour).
// Checked in order; the first refusal is the answer, so its resetAt is the wait.
export function allOf(...limiters) {
  return {
    async limit(key) {
      let result;
      for (const limiter of limiters) {
        result = await limiter.limit(key);
        if (!result.success) return result;
      }
      return result;
    },
  };
}

// Adapts an @upstash/ratelimit Ratelimit instance.
export function createUpstashLimiter({ ratelimit }) {
  return {
    async limit(key) {
      const { success, limit, remaining, reset } = await ratelimit.limit(key);
      return { success, limit, remaining, resetAt: new Date(reset) };
    },
  };
}

const WARN_INTERVAL_MS = 60_000;

// Upstash outage handling (07 §5.5, OD-9): fall back to the in-memory limiter,
// or fail closed with 503 for routes that must not run unlimited.
export function withFallback({ primary, fallback, failClosed = false, timeoutMs = 1_000, logger, clock }) {
  let lastWarnAt = -Infinity;

  const warn = (err) => {
    const now = clock.now().getTime();
    if (now - lastWarnAt < WARN_INTERVAL_MS) return;
    lastWarnAt = now;
    logger.warn({ err: { message: err.message }, failClosed }, 'rate limiter store unavailable');
  };

  return {
    async limit(key) {
      let timer;
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`rate limiter timed out after ${timeoutMs} ms`)), timeoutMs);
      });
      try {
        return await Promise.race([primary.limit(key), timeout]);
      } catch (err) {
        warn(err);
        if (failClosed) throw serviceUnavailable();
        return fallback.limit(key);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
