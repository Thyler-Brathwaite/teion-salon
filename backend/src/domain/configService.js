import { domainError } from './domainErrors.js';
import { auditRow } from './records.js';
import { openingIntervals } from './openingHours.js';
import { salonDateOf } from './time.js';

// The owner's configuration (B6b): services (B6B-F), booking settings (B6B-G) and opening hours (B6B-H).
// Each write is one transaction with its audit row; after it commits, onConfigWrite() clears the
// availability caches so the public site shows the change at once (B6B-L).

const invalid = (path, message) => domainError('VALIDATION_FAILED', { fields: [{ location: 'body', path, message }] });
const minutesOf = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
const show = (value) => (value instanceof Date ? value.toISOString() : value);

// "Silk Press!" -> "silk-press"; never empty
export function slugify(name) {
  const slug = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || 'service';
}

// P2-D: the checks that span fields, on the document as it would be saved (create: the input with defaults;
// edit: the stored service with the changes). `fields` is what the request sent.
export function checkServiceShape(merged, { creating = false, fields = merged } = {}) {
  if (merged.kind === 'consultation') {
    if (merged.group != null) throw invalid('group', 'a consultation has no group');
    if ((merged.consultation ?? 'none') !== 'none') throw invalid('consultation', 'a consultation needs no consultation');
    if ((merged.questions ?? []).length) throw invalid('questions', 'a consultation asks no hair questions');
  } else {
    if (creating && merged.group == null) throw invalid('group', 'choose a group');
    if ('group' in fields && fields.group === null) throw invalid('group', 'choose a group');
  }
  const type = merged.priceType ?? 'fixed';
  if (type === 'consultation' && merged.priceCents != null) throw invalid('priceCents', 'no amount with a price at consultation');
  if (type === 'from' && merged.priceCents == null) throw invalid('priceCents', 'enter an amount');
  if (merged.shortestMinutes != null && merged.shortestMinutes > merged.durationMinutes) {
    throw invalid('shortestMinutes', 'the shortest time can not be longer than the time held');
  }
}

const FREE_TEXT = ['name', 'description', 'extrasNote'];

export function createConfigService({ repos, clock, onConfigWrite = () => {}, hooks = {} }) {
  const db = repos.config;
  const audit = (now, actor, action, entityType, entityId, changes, requestId) => auditRow({ now, actor, action, entityType, entityId, changes, requestId });

  // P2-E: the order that puts a service after every other in its group (0 in an empty group)
  async function lastInGroup({ kind, group }, session) {
    const rows = await db.servicesInGroup({ kind, group }, session);
    return rows.length ? Math.max(...rows.map((r) => r.displayOrder)) + 10 : 0;
  }

  // P2-G: the booking pages lead to the consultation, so the only active one stays
  async function keepAConsultation(current, session) {
    if (current.kind !== 'consultation' || !current.active || current.archivedAt) return;
    if ((await db.otherActiveConsultations(current._id, session)) === 0) throw domainError('INVALID_STATE_TRANSITION', { reason: 'only_consultation' });
  }

  async function committed(result) {
    onConfigWrite();
    await hooks.afterConfigCommit?.();
    return result;
  }

  // ADM-02: duration + buffer must fit the longest opening interval of the week
  async function checkFitsADay({ durationMinutes, bufferAfterMinutes }, session) {
    const days = await db.weeklyHours(session);
    const longest = Math.max(0, ...days.flatMap((d) => d.intervals.map((i) => minutesOf(i.end) - minutesOf(i.start))));
    if (durationMinutes + bufferAfterMinutes > longest) {
      throw invalid('durationMinutes', `duration and buffer together must fit the longest opening period (${longest} minutes)`);
    }
  }

  async function freeSlug(name, session) {
    const base = slugify(name);
    for (let n = 1; ; n += 1) {
      const slug = n === 1 ? base : `${base}-${n}`;
      if (!(await db.slugTaken(slug, session))) return slug;
    }
  }

  const listServices = () => db.listServices();

  async function createService({ actor, input, requestId }) {
    const now = clock.now();
    return committed(
      await db.transaction(async (session) => {
        await checkFitsADay(input, session);
        const doc = {
          slug: await freeSlug(input.name, session),
          name: input.name,
          description: input.description ?? '',
          durationMinutes: input.durationMinutes,
          bufferAfterMinutes: input.bufferAfterMinutes,
          priceCents: input.priceCents ?? null,
          currency: 'TTD',
          kind: input.kind ?? 'service',
          active: input.active ?? true,
          archivedAt: null,
          // Last in its group unless an order is sent (final review, Important 2), as for a group change
          displayOrder: input.displayOrder ?? (await lastInGroup({ kind: input.kind ?? 'service', group: input.group ?? null }, session)),
          createdByOwner: true,
          version: 1,
          group: input.group ?? null,
          shortestMinutes: input.shortestMinutes ?? null,
          priceType: input.priceType ?? 'fixed',
          consultation: input.consultation ?? 'none',
          questions: input.questions ?? [],
          extrasNote: input.extrasNote ?? '',
        };
        checkServiceShape(doc, { creating: true, fields: input });
        const service = await db.insertService(doc, session);
        const changes = Object.fromEntries(['name', 'kind', 'durationMinutes', 'bufferAfterMinutes', 'priceCents', 'active', 'displayOrder', 'group', 'priceType', 'consultation'].map((k) => [k, [null, service[k]]]));
        await db.insertAudit(audit(now, actor, 'service.created', 'service', service._id, changes, requestId), session);
        return service;
      }),
    );
  }

  // Edits never touch booked appointments: they hold a snapshot. The slug never changes, so links stay.
  async function updateService({ actor, serviceId, version, fields, requestId }) {
    const now = clock.now();
    return committed(
      await db.transaction(async (session) => {
        const current = await db.findService(serviceId, session);
        if (!current) throw domainError('NOT_FOUND');
        if (current.version !== version) throw domainError('VERSION_CONFLICT');
        // "At consultation" stores no amount: one left from the old price type goes with it (P2-D)
        if (fields.priceType === 'consultation' && !('priceCents' in fields)) fields = { ...fields, priceCents: null };
        checkServiceShape({ ...current, ...fields }, { fields });
        if (fields.active === false) await keepAConsultation(current, session);
        // P2-E: a service moved to another group goes last in it, unless an order was sent
        if ('group' in fields && fields.group !== (current.group ?? null) && !('displayOrder' in fields)) {
          fields = { ...fields, displayOrder: await lastInGroup({ kind: current.kind, group: fields.group }, session) };
        }
        // Only a new duration or buffer is checked, so a service the shortened hours no longer fit can still be
        // renamed or repriced (final review)
        if ('durationMinutes' in fields || 'bufferAfterMinutes' in fields) await checkFitsADay({ ...current, ...fields }, session);
        const service = await db.updateService({ id: current._id, version, set: fields }, session);
        if (!service) throw domainError('VERSION_CONFLICT');
        // Free text (name, description) is named, not copied (07 §5)
        const changes = Object.fromEntries(Object.keys(fields).map((k) => [k, FREE_TEXT.includes(k) ? 'changed' : [current[k], service[k]]]));
        await db.insertAudit(audit(now, actor, 'service.updated', 'service', service._id, changes, requestId), session);
        return service;
      }),
    );
  }

  async function archiveService({ actor, serviceId, requestId }) {
    const now = clock.now();
    return committed(
      await db.transaction(async (session) => {
        const current = await db.findService(serviceId, session);
        if (!current) throw domainError('NOT_FOUND');
        await keepAConsultation(current, session);
        const service = await db.archiveService({ id: current._id, now }, session);
        if (!service) throw domainError('INVALID_STATE_TRANSITION', { reason: 'already_archived' });
        await db.insertAudit(audit(now, actor, 'service.archived', 'service', service._id, { active: [current.active, false], archivedAt: [null, show(now)] }, requestId), session);
        return service;
      }),
    );
  }

  // Refused while anything still uses it (owner, 2026-11-07); past appointments keep their own snapshot
  async function deleteService({ actor, serviceId, requestId }) {
    const now = clock.now();
    return committed(
      await db.transaction(async (session) => {
        const current = await db.findService(serviceId, session);
        if (!current) throw domainError('NOT_FOUND');
        await keepAConsultation(current, session);
        const use = await db.serviceUse(current._id, now, session);
        if (use.upcomingAppointments || use.waitingStandby || use.activeHolds) throw domainError('SERVICE_IN_USE', use);
        await db.deleteService(current._id, session);
        // The name stays in the log so it still says what was deleted
        await db.insertAudit(audit(now, actor, 'service.deleted', 'service', current._id, { name: [current.name, null], slug: [current.slug, null] }, requestId), session);
        return current;
      }),
    );
  }

  // B6B-G: every field except timezone and slotGranularityMinutes (migration-only); the route checks ranges
  const getSettings = () => db.settings();

  async function updateSettings({ actor, version, fields, requestId }) {
    const now = clock.now();
    return committed(
      await db.transaction(async (session) => {
        const current = await db.settings(session);
        if (current.version !== version) throw domainError('VERSION_CONFLICT');
        // "At consultation" stores no amount: one left from the old price type goes with it (P2-D)
        if (fields.priceType === 'consultation' && !('priceCents' in fields)) fields = { ...fields, priceCents: null };
        checkServiceShape({ ...current, ...fields }, { fields });
        const settings = await db.updateSettings({ version, set: fields }, session);
        if (!settings) throw domainError('VERSION_CONFLICT');
        // None of these are free text, so before and after are kept (07 §5); unchanged fields are left out
        const changes = {};
        for (const key of Object.keys(fields)) {
          if (JSON.stringify(current[key]) !== JSON.stringify(settings[key])) changes[key] = [current[key], settings[key]];
        }
        await db.insertAudit(audit(now, actor, 'settings.updated', 'settings', null, changes, requestId), session);
        return settings;
      }),
    );
  }

  // B6B-H: one version for the whole week (every row moves together)
  const weekOf = (rows) => ({
    days: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, intervals: (rows.find((r) => r.weekday === weekday)?.intervals ?? []).map(({ start, end }) => ({ start, end })) })),
    version: Math.max(1, ...rows.map((r) => r.version ?? 1)),
  });

  const getHours = async () => weekOf(await db.weeklyHours());

  async function updateHours({ actor, days, version, requestId }) {
    const now = clock.now();
    const result = await db.transaction(async (session) => {
      const current = weekOf(await db.weeklyHours(session));
      if (current.version !== version) throw domainError('VERSION_CONFLICT');
      const rows = [];
      for (const { weekday, intervals } of days) {
        const row = await db.updateHoursDay({ weekday, version, intervals }, session);
        if (!row) throw domainError('VERSION_CONFLICT');
        rows.push(row);
      }
      const changed = days.filter((d) => JSON.stringify(d.intervals) !== JSON.stringify(current.days[d.weekday].intervals)).map((d) => d.weekday);
      await db.insertAudit(audit(now, actor, 'openingHours.updated', 'openingHours', null, { weekdays: changed }, requestId), session);
      return weekOf(rows);
    });
    await committed(result);
    // After the commit (07 §7): upcoming confirmed appointments whose whole block no longer fits. They stay confirmed.
    const settings = await db.settings();
    const weeklyHours = result.days.map((d) => ({ ...d, effectiveFrom: null }));
    const outside = (await db.upcomingConfirmed(now)).filter(
      (a) => !openingIntervals(salonDateOf(a.startAt, settings.timezone), weeklyHours, settings.timezone).some((i) => i.startAt <= a.startAt && a.blockEndAt <= i.endAt),
    );
    const clients = await repos.booking.findClientsByIds([...new Set(outside.map((a) => String(a.clientId)))]);
    const byId = new Map(clients.map((c) => [String(c._id), c]));
    return { ...result, outside: outside.map((appointment) => ({ appointment, client: byId.get(String(appointment.clientId)) ?? null })), settings, now };
  }

  // P2-E: swap with the neighbour in its group; tied orders are renumbered 10, 20, 30... first
  async function moveService({ actor, serviceId, direction, version, requestId }) {
    const now = clock.now();
    return committed(
      await db.transaction(async (session) => {
        const current = await db.findService(serviceId, session);
        if (!current) throw domainError('NOT_FOUND');
        if (current.version !== version) throw domainError('VERSION_CONFLICT');
        if (current.archivedAt) throw domainError('INVALID_STATE_TRANSITION', { reason: 'archived' });
        let rows = await db.servicesInGroup(current, session);
        if (new Set(rows.map((r) => r.displayOrder)).size !== rows.length) {
          rows = rows.map((r, i) => ({ ...r, displayOrder: (i + 1) * 10 }));
          await db.setDisplayOrders(rows.map((r) => ({ id: r._id, displayOrder: r.displayOrder })), session);
        }
        const at = rows.findIndex((r) => String(r._id) === String(current._id));
        const other = rows[direction === 'up' ? at - 1 : at + 1];
        if (!other) throw domainError('INVALID_STATE_TRANSITION', { reason: 'at_edge' });
        const mine = rows[at];
        const moved = await db.moveService({ id: mine._id, version: mine.version, displayOrder: other.displayOrder }, session);
        const swapped = await db.moveService({ id: other._id, version: other.version, displayOrder: mine.displayOrder }, session);
        if (!moved || !swapped) throw domainError('VERSION_CONFLICT');
        await db.insertAudit(audit(now, actor, 'service.moved', 'service', mine._id, { displayOrder: [mine.displayOrder, other.displayOrder] }, requestId), session);
        return moved;
      }),
    );
  }

  // P2-F: back from the archive, shown again, in its old place
  async function restoreService({ actor, serviceId, requestId }) {
    const now = clock.now();
    return committed(
      await db.transaction(async (session) => {
        const current = await db.findService(serviceId, session);
        if (!current) throw domainError('NOT_FOUND');
        if (!current.archivedAt) throw domainError('INVALID_STATE_TRANSITION', { reason: 'not_archived' });
        await checkFitsADay(current, session);
        const service = await db.restoreService({ id: current._id }, session);
        if (!service) throw domainError('INVALID_STATE_TRANSITION', { reason: 'not_archived' });
        await db.insertAudit(audit(now, actor, 'service.restored', 'service', service._id, { active: [current.active, true], archivedAt: [show(current.archivedAt), null] }, requestId), session);
        return service;
      }),
    );
  }

  return { moveService, restoreService, listServices, createService, updateService, archiveService, deleteService, getSettings, updateSettings, getHours, updateHours };
}
