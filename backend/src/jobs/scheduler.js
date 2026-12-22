// In-process timers (no paid cron or worker service). A tick is skipped while the
// previous run of the same job is still going; a failed run is logged and the
// timer keeps going. A job with runAtStart also runs once at start-up (Render's free
// service sleeps when idle, so an interval alone may not fire for days). stop() clears
// the timers at once and resolves when the runs already going have settled (OPS-SHUT-01).
export function startJobs({ jobs, logger, problems }) {
  const timers = jobs.map(({ name, everyMs, run, runAtStart = false }) => {
    let running = null;
    const tick = () => {
      if (running) return running;
      running = once().finally(() => {
        running = null;
      });
      return running;
    };
    const once = async () => {
      try {
        await run();
      } catch (err) {
        logger.error({ job: name, err: { name: err?.name, code: err?.code } }, 'job failed');
        problems?.record({ kind: 'job_failed', area: name, errName: err?.name ?? null, errCode: err?.code == null ? null : String(err.code) });
      }
    };
    const timer = setInterval(tick, everyMs);
    timer.unref();
    const start = runAtStart ? setTimeout(tick, 0) : null;
    start?.unref?.();
    return { timer, start, inFlight: () => running };
  });
  return {
    stop: async () => {
      for (const { timer, start } of timers) {
        clearInterval(timer);
        if (start) clearTimeout(start);
      }
      await Promise.all(timers.map(({ inFlight }) => inFlight()));
    },
  };
}
