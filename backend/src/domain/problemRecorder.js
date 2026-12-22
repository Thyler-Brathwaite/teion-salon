import { createHash } from 'node:crypto';

export const KINDS = new Set(['server_error', 'unavailable', 'job_failed', 'email_queue', 'email_key']);
const MAX_PENDING = 100;
const PEOPLE_PER_FLUSH = 50;
const cut = (value, n) => (value == null ? null : String(value).slice(0, n));
const sha = (text) => createHash('sha256').update(text).digest('hex');

export const fingerprintOf = ({ kind, area, errName, errCode }) => sha(`${kind}|${area}|${errName ?? ''}|${errCode ?? ''}`).slice(0, 32);
export const hashActor = (actorId) => sha(`problem-actor:${actorId}`).slice(0, 16);

// Gathers server-side problems in memory and writes each kind at most once per flushMs
// (F7B-C), so an outage can't become a write storm. record() never throws and never waits;
// a failed flush is logged at warn and dropped.
export function createProblemRecorder({ repo, clock, logger, flushMs = 10_000, maxRows = 100 }) {
  let pending = new Map();
  let timer = null;

  function record(input) {
    try {
      if (!input || !KINDS.has(input.kind) || !input.area) return;
      const item = { kind: input.kind, area: cut(input.area, 120), errName: cut(input.errName, 80), errCode: cut(input.errCode, 40) };
      const fingerprint = fingerprintOf(item);
      const now = clock.now();
      let entry = pending.get(fingerprint);
      if (!entry) {
        if (pending.size >= MAX_PENDING) return;
        entry = { fingerprint, ...item, count: 0, people: new Set(), firstAt: now, lastAt: now, lastRequestId: null };
        pending.set(fingerprint, entry);
      }
      entry.count += 1;
      entry.lastAt = now;
      if (input.requestId) entry.lastRequestId = cut(input.requestId, 64);
      if (input.actorId && entry.people.size < PEOPLE_PER_FLUSH) entry.people.add(hashActor(input.actorId));
      if (!timer) {
        timer = setTimeout(() => {
          timer = null;
          flush();
        }, flushMs);
        timer.unref?.();
      }
    } catch {
      // recording must never break the request that hit the problem
    }
  }

  async function flush() {
    const batch = [...pending.values()];
    pending = new Map();
    for (const e of batch) {
      try {
        await repo.bump({
          fingerprint: e.fingerprint,
          kind: e.kind,
          area: e.area,
          errName: e.errName,
          errCode: e.errCode,
          count: e.count,
          people: [...e.people],
          firstAt: e.firstAt,
          lastAt: e.lastAt,
          lastRequestId: e.lastRequestId,
          maxRows,
        });
      } catch (err) {
        logger.warn({ errName: err?.name, errCode: err?.code, kind: e.kind }, 'problem not recorded');
      }
    }
  }

  // On shutdown: one last flush, but never longer than timeoutMs (a database outage would make each pending kind
  // wait for the driver's server selection in turn; final review)
  async function stop({ timeoutMs = 3000 } = {}) {
    if (timer) clearTimeout(timer);
    timer = null;
    let limit;
    await Promise.race([flush(), new Promise((resolve) => (limit = setTimeout(resolve, timeoutMs)))]);
    clearTimeout(limit);
  }

  return { record, flush, stop };
}
