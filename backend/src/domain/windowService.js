import { domainError } from './domainErrors.js';
import { auditRow } from './records.js';

const invalid = (path, message) => domainError('VALIDATION_FAILED', { fields: [{ location: 'body', path, message }] });
const show = (value) => (value instanceof Date ? value.toISOString() : value);

// New-client windows (02 §2.9): owner CRUD. Places inside a window are taken
// and freed by the BookingService only.
export function createWindowService({ repos, clock, hooks = {} }) {
  const windows = repos.windows;
  const audit = (now, actor, action, entityId, changes, requestId) => auditRow({ now, actor, action, entityType: 'new_client_window', entityId, changes, requestId });

  async function checkShape(fields, excludeId, session) {
    if (fields.opensAt >= fields.closesAt) throw invalid('closesAt', 'must be after opensAt');
    if (await windows.findOverlapping({ opensAt: fields.opensAt, closesAt: fields.closesAt, excludeId }, session)) {
      throw invalid('opensAt', 'overlaps another new-client window');
    }
    await hooks.afterWindowOverlapCheck?.();
    await windows.serializeWindowWrites(session);
  }

  const list = () => windows.list();

  async function create({ actor, fields, requestId }) {
    const now = clock.now();
    return windows.transaction(async (session) => {
      const values = { note: '', ...fields };
      await checkShape(values, null, session);
      const window = await windows.insert(values, session);
      const changes = Object.fromEntries(['opensAt', 'closesAt', 'maxClients', 'active'].map((key) => [key, [null, show(window[key])]]));
      await windows.insertAudit(audit(now, actor, 'window.create', window._id, changes, requestId), session);
      return window;
    });
  }

  // Lowering maxClients below clientCount is allowed: places already taken
  // stay, only new ones are blocked (NCW-09).
  async function update({ actor, windowId, fields, version, requestId }) {
    const now = clock.now();
    return windows.transaction(async (session) => {
      const current = await windows.findById(windowId, session);
      if (!current) throw domainError('NOT_FOUND');
      if (current.version !== version) throw domainError('VERSION_CONFLICT');
      const values = { opensAt: current.opensAt, closesAt: current.closesAt, maxClients: current.maxClients, active: current.active, note: current.note, ...fields };
      await checkShape(values, current._id, session);
      const window = await windows.updateIfVersion(current._id, version, values, session);
      if (!window) throw domainError('VERSION_CONFLICT');
      const changes = Object.fromEntries(Object.keys(fields).map((key) => [key, [show(current[key]), show(window[key])]]));
      await windows.insertAudit(audit(now, actor, 'window.update', window._id, changes, requestId), session);
      return window;
    });
  }

  // Only an empty window can go; one with places taken is deactivated instead.
  async function remove({ actor, windowId, requestId }) {
    const now = clock.now();
    return windows.transaction(async (session) => {
      const current = await windows.findById(windowId, session);
      if (!current) throw domainError('NOT_FOUND');
      const window = await windows.deleteIfEmpty(current._id, session);
      if (!window) throw domainError('INVALID_STATE_TRANSITION', { reason: 'window_has_clients', clientCount: current.clientCount });
      await windows.insertAudit(audit(now, actor, 'window.delete', window._id, { opensAt: [show(window.opensAt), null], closesAt: [show(window.closesAt), null] }, requestId), session);
      return window;
    });
  }

  return { list, create, update, remove };
}
