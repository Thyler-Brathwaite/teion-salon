// Known issues (2026-12-07): the server's shutdown runs once and never waits for long (OPS-SHUT-02, 03)
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createShutdown } from '../../src/lib/shutdown.js';

function parts({ stop = () => Promise.resolve() } = {}) {
  return {
    logger: { info: vi.fn(), warn: vi.fn() },
    scheduler: { stop: vi.fn(stop) },
    outbox: { idle: vi.fn(() => Promise.resolve()) },
    server: { close: vi.fn((done) => done()) },
    problems: { stop: vi.fn(() => Promise.resolve()) },
    db: { close: vi.fn(() => Promise.resolve()) },
    exit: vi.fn(),
  };
}

describe('createShutdown', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('OPS-SHUT-02: a second signal while shutting down does nothing', async () => {
    const p = parts();
    const shutdown = createShutdown(p);
    const first = shutdown('SIGTERM');
    const second = shutdown('SIGINT');
    await vi.runAllTimersAsync();
    await Promise.all([first, second]);
    expect(p.scheduler.stop).toHaveBeenCalledTimes(1);
    expect(p.server.close).toHaveBeenCalledTimes(1);
    expect(p.db.close).toHaveBeenCalledTimes(1);
    expect(p.exit).toHaveBeenCalledTimes(1);
    expect(p.exit).toHaveBeenCalledWith(0);
  });

  it('OPS-SHUT-03: a job that never settles holds the close only until drainMs', async () => {
    const p = parts({ stop: () => new Promise(() => {}) });
    const shutdown = createShutdown({ ...p, drainMs: 5000 });
    const done = shutdown('SIGTERM');
    await vi.advanceTimersByTimeAsync(4999);
    expect(p.server.close).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(p.server.close).toHaveBeenCalledTimes(1);
    expect(p.exit).toHaveBeenCalledWith(0);
  });

  // Final review (2026-12-07)
  it('OPS-SHUT-04: a database that fails to close is logged and the process still exits cleanly', async () => {
    const p = parts();
    p.logger.error = vi.fn();
    p.db.close = vi.fn(() => Promise.reject(new Error('close failed')));
    const done = createShutdown(p)('SIGTERM');
    await vi.runAllTimersAsync();
    await done;
    expect(p.exit).toHaveBeenCalledWith(0);
    expect(p.logger.error).toHaveBeenCalledTimes(1);
  });

  it('OPS-SHUT-05: an email drain that fails still lets the running job finish first', async () => {
    let release;
    const p = parts({ stop: () => new Promise((resolve) => { release = resolve; }) });
    p.outbox.idle = vi.fn(() => Promise.reject(new Error('drain failed')));
    const done = createShutdown({ ...p, drainMs: 5000 })('SIGTERM');
    await vi.advanceTimersByTimeAsync(1000);
    expect(p.server.close).not.toHaveBeenCalled();
    release();
    await done;
    expect(p.server.close).toHaveBeenCalledTimes(1);
  });
});
