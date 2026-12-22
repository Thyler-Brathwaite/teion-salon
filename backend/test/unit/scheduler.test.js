import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { startJobs } from '../../src/jobs/scheduler.js';

const makeLogger = () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() });

describe('startJobs', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('runs each job on its own interval', async () => {
    const a = vi.fn();
    const b = vi.fn();
    const { stop } = startJobs({ jobs: [{ name: 'a', everyMs: 1000, run: a }, { name: 'b', everyMs: 3000, run: b }], logger: makeLogger() });
    await vi.advanceTimersByTimeAsync(3000);
    expect(a).toHaveBeenCalledTimes(3);
    expect(b).toHaveBeenCalledTimes(1);
    stop();
  });

  it('F-JOB-02 logs a failed run once, keeps ticking, and leaves other jobs alone', async () => {
    const logger = makeLogger();
    const bad = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValue(undefined);
    const good = vi.fn();
    const { stop } = startJobs({ jobs: [{ name: 'bad', everyMs: 1000, run: bad }, { name: 'good', everyMs: 1000, run: good }], logger });
    await vi.advanceTimersByTimeAsync(1000);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith({ job: 'bad', err: { name: 'Error', code: undefined } }, 'job failed');
    await vi.advanceTimersByTimeAsync(1000);
    expect(bad).toHaveBeenCalledTimes(2);
    expect(good).toHaveBeenCalledTimes(2);
    expect(logger.error).toHaveBeenCalledTimes(1);
    stop();
  });

  it('logs a synchronous throw too', async () => {
    const logger = makeLogger();
    const run = vi.fn(() => { throw new TypeError('sync'); });
    const { stop } = startJobs({ jobs: [{ name: 's', everyMs: 1000, run }], logger });
    await vi.advanceTimersByTimeAsync(2000);
    expect(run).toHaveBeenCalledTimes(2);
    expect(logger.error).toHaveBeenCalledWith({ job: 's', err: { name: 'TypeError', code: undefined } }, 'job failed');
    stop();
  });

  it('does not start a second run while the previous one is still going', async () => {
    let release;
    const run = vi.fn(() => new Promise((resolve) => { release = resolve; }));
    const { stop } = startJobs({ jobs: [{ name: 'slow', everyMs: 1000, run }], logger: makeLogger() });
    await vi.advanceTimersByTimeAsync(3500);
    expect(run).toHaveBeenCalledTimes(1);
    release();
    await vi.advanceTimersByTimeAsync(1000);
    expect(run).toHaveBeenCalledTimes(2);
    stop();
  });

  it('stop() clears every timer', async () => {
    const run = vi.fn();
    const { stop } = startJobs({ jobs: [{ name: 'a', everyMs: 1000, run }], logger: makeLogger() });
    await vi.advanceTimersByTimeAsync(1000);
    stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe('startJobs runAtStart (public holidays plan)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('a job with runAtStart runs once right away, then on its interval; one without waits', async () => {
    const early = vi.fn();
    const late = vi.fn();
    const { stop } = startJobs({ jobs: [{ name: 'early', everyMs: 1000, runAtStart: true, run: early }, { name: 'late', everyMs: 1000, run: late }], logger: makeLogger() });
    await vi.advanceTimersByTimeAsync(0);
    expect(early).toHaveBeenCalledTimes(1);
    expect(late).toHaveBeenCalledTimes(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(early).toHaveBeenCalledTimes(2);
    expect(late).toHaveBeenCalledTimes(1);
    stop();
  });

  it('a failed start-up run is logged like any other', async () => {
    const logger = makeLogger();
    const { stop } = startJobs({ jobs: [{ name: 'boot', everyMs: 1000, runAtStart: true, run: vi.fn().mockRejectedValue(new Error('down')) }], logger });
    await vi.advanceTimersByTimeAsync(0);
    expect(logger.error).toHaveBeenCalledWith({ job: 'boot', err: { name: 'Error', code: undefined } }, 'job failed');
    stop();
  });
});

// Known issues (2026-12-07): shutdown waits for a job that is running (OPS-SHUT-01)
describe('startJobs stop (OPS-SHUT-01)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('clears the timers at once and resolves only when the running job settles', async () => {
    let release;
    const run = vi.fn(() => new Promise((resolve) => { release = resolve; }));
    const { stop } = startJobs({ jobs: [{ name: 'slow', everyMs: 1000, run }], logger: makeLogger() });
    await vi.advanceTimersByTimeAsync(1000);
    expect(run).toHaveBeenCalledTimes(1);
    let stopped = false;
    const done = stop().then(() => { stopped = true; });
    await vi.advanceTimersByTimeAsync(5000);
    expect(stopped).toBe(false);
    release();
    await done;
    expect(stopped).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('resolves at once when nothing is running', async () => {
    const { stop } = startJobs({ jobs: [{ name: 'idle', everyMs: 1000, run: vi.fn() }], logger: makeLogger() });
    await expect(stop()).resolves.toBeUndefined();
  });
});
