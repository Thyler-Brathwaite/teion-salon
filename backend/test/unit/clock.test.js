import { describe, it, expect } from 'vitest';
import { createFixedClock, systemClock } from '../../src/lib/clock.js';

describe('clock', () => {
  it('fixed clock returns the frozen instant until moved', () => {
    const clock = createFixedClock('2026-11-02T12:00:00Z');
    expect(clock.now().toISOString()).toBe('2026-11-02T12:00:00.000Z');
    clock.advance(90_000);
    expect(clock.now().toISOString()).toBe('2026-11-02T12:01:30.000Z');
    clock.set('2027-01-01T00:00:00Z');
    expect(clock.now().toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });

  it('fixed clock hands out copies, so callers cannot move time', () => {
    const clock = createFixedClock('2026-11-02T12:00:00Z');
    clock.now().setUTCFullYear(1999);
    expect(clock.now().getUTCFullYear()).toBe(2026);
  });

  it('system clock follows real time', () => {
    const before = Date.now();
    const now = systemClock.now().getTime();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Date.now());
  });
});
