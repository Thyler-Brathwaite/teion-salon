import { decodeCursor, encodeCursor, filterHashOf } from '../lib/cursor.js';
import { domainError } from './domainErrors.js';

// Owner view of the email outbox: list rows by status, retry a dead one.
export function createNotificationService({ repos, clock }) {
  const outbox = repos.outbox;

  async function list({ status, cursor, limit }) {
    const filterHash = filterHashOf({ status });
    const after = cursor ? decodeCursor(cursor, filterHash) : null;
    const rows = await outbox.list({ status, after, limit: limit + 1 });
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    const nextCursor = rows.length > limit ? encodeCursor({ at: last.createdAt, id: String(last._id) }, filterHash) : null;
    return { rows: page, nextCursor };
  }

  // Only a dead row can be retried; the conditional update decides, so two
  // retries at once cannot both win.
  async function retry({ actor, id, requestId }) {
    const row = await outbox.retry({ id, actor, now: clock.now(), requestId });
    if (row) return row;
    if (!(await outbox.findById(id))) throw domainError('NOT_FOUND');
    throw domainError('INVALID_STATE_TRANSITION', { reason: 'not_dead' });
  }

  return { list, retry };
}
