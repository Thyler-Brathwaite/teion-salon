import { randomBytes } from 'node:crypto';
import { domainError } from './domainErrors.js';
import { auditRow } from './records.js';

const ON_FOR_MS = 30 * 24 * 3_600_000;

// Whether a code opens the door right now. Pure: the join transaction calls it with the link it read.
export const linkWorks = (link, code, now) => Boolean(link) && link.on && link.code === code && now < link.expiresAt;

// The private link Teion sends his regulars (01 §3.58, OD-37). The code is a secret: it is in no audit row.
export function createRegularsLinkService({ repos, clock }) {
  const db = repos.regularsLink;
  const view = (link, now) => (link ? { code: link.code, works: linkWorks(link, link.code, now), expiresAt: link.expiresAt } : null);
  const audit = (now, actor, action, changes, requestId) => auditRow({ now, actor, action: `regulars_link.${action}`, entityType: 'regulars_link', entityId: null, changes, requestId });
  const stops = (before, after) => ({ expiresAt: [before?.expiresAt.toISOString() ?? null, after.expiresAt.toISOString()] });

  async function get() {
    return view(await db.find(), clock.now());
  }

  async function check(code) {
    return linkWorks(await db.find(), code, clock.now());
  }

  // The first link, or a new code in place of the old one
  async function make({ actor, requestId }) {
    const now = clock.now();
    // Hex only: WhatsApp can drop a "-" or "_" at the end of a link
    const code = randomBytes(16).toString('hex');
    return db.transaction(async (session) => {
      const before = await db.find(session);
      const link = await db.replace({ code, expiresAt: new Date(now.getTime() + ON_FOR_MS) }, session);
      await db.insertAudit(audit(now, actor, before ? 'replace' : 'make', stops(before, link), requestId), session);
      return view(link, now);
    });
  }

  // The same code again, for another 30 days
  async function turnOn({ actor, requestId }) {
    const now = clock.now();
    return db.transaction(async (session) => {
      const before = await db.find(session);
      if (!before) throw domainError('NOT_FOUND');
      const link = await db.setOn({ on: true, expiresAt: new Date(now.getTime() + ON_FOR_MS) }, session);
      await db.insertAudit(audit(now, actor, 'on', stops(before, link), requestId), session);
      return view(link, now);
    });
  }

  async function turnOff({ actor, requestId }) {
    const now = clock.now();
    return db.transaction(async (session) => {
      const before = await db.find(session);
      if (!before) throw domainError('NOT_FOUND');
      if (!before.on) return view(before, now);
      const link = await db.setOn({ on: false, expiresAt: before.expiresAt }, session);
      await db.insertAudit(audit(now, actor, 'off', { on: [true, false] }, requestId), session);
      return view(link, now);
    });
  }

  return { get, check, make, turnOn, turnOff };
}
