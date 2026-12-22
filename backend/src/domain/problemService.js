import { causeOf, EMAIL_CAUSES } from './emailCauses.js';
import { domainError } from './domainErrors.js';

const RETRY_BATCH = 100;
const LATEST = 5;

// The Problems page (B6c, F7B-D/E): failed emails grouped by cause, read live from the
// email queue, and the stored server-side problems.
export function createProblemService({ repos, clock }) {
  const { problems, outbox } = repos;

  // { cause → [lastError values] } for the failed emails there are now
  async function causes() {
    const groups = await outbox.deadByError();
    const byCause = new Map();
    for (const g of groups) {
      const cause = causeOf(g._id);
      const entry = byCause.get(cause) ?? { cause, lastErrors: [], count: 0, lastAt: null };
      entry.lastErrors.push(g._id);
      entry.count += g.count;
      if (!entry.lastAt || g.lastAt > entry.lastAt) entry.lastAt = g.lastAt;
      byCause.set(cause, entry);
    }
    return byCause;
  }

  async function emailGroups() {
    const byCause = await causes();
    const groups = [...byCause.values()].sort((a, b) => EMAIL_CAUSES.indexOf(a.cause) - EMAIL_CAUSES.indexOf(b.cause));
    return Promise.all(groups.map(async (g) => ({ ...g, latest: await outbox.latestDead({ lastErrors: g.lastErrors, limit: LATEST }) })));
  }

  async function unseen() {
    const [count, byCause] = await Promise.all([problems.countUnseen(), causes()]);
    return count + byCause.size;
  }

  async function overview() {
    const [groups, rows, unseenCount] = await Promise.all([emailGroups(), problems.list(), unseen()]);
    return { emailGroups: groups, problems: rows, unseen: unseenCount };
  }

  async function markSeen({ actor, id, requestId }) {
    const row = await problems.markSeen({ id, now: clock.now(), actor, requestId });
    if (!row) throw domainError('NOT_FOUND');
    return row;
  }

  // Each email is retried as a single owner retry (new send round, its own audit row)
  async function retryCause({ actor, cause, requestId }) {
    const group = (await causes()).get(cause);
    if (!group) return { retried: 0, remaining: 0 };
    const ids = await outbox.deadIds({ lastErrors: group.lastErrors, limit: RETRY_BATCH });
    let retried = 0;
    for (const { _id } of ids) {
      if (await outbox.retry({ id: _id, actor, now: clock.now(), requestId })) retried += 1;
    }
    const remaining = await outbox.countDead({ lastErrors: group.lastErrors });
    return { retried, remaining };
  }

  return { overview, markSeen, retryCause, unseen };
}
