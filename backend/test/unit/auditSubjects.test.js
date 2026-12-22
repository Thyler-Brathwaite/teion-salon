// ADM-19 (F7C1-J): a page of audit rows reads its subjects in one batch, never one read per row.
import { describe, it, expect, vi } from 'vitest';
import { createAdminQueries } from '../../src/domain/adminQueries.js';
import { createFixedClock } from '../../src/lib/clock.js';

const row = (n, entityType) => ({ _id: `a${String(n).padStart(3, '0')}`, at: new Date(Date.UTC(2026, 10, 2, 12, 0, 60 - n)), action: `${entityType}.x`, entityType, entityId: `${entityType}-${n % 7}` });

describe('listAudit subjects (ADM-19)', () => {
  it('50 mixed rows make one subjects read with the ids grouped by type', async () => {
    const types = ['appointment', 'client', 'standby', 'hold', 'service', 'closure', 'settings'];
    const rows = Array.from({ length: 50 }, (_, n) => row(n, types[n % types.length]));
    const subjectsFor = vi.fn(async (ids) => new Map(ids.appointment.map((id) => [`appointment:${id}`, { serviceName: 'S' }])));
    const auditPage = vi.fn(async () => rows);
    const queries = createAdminQueries({
      repos: { adminReads: { auditPage, subjectsFor }, booking: { loadContext: async () => ({ settings: { timezone: 'America/Port_of_Spain' } }) } },
      clock: createFixedClock(new Date('2026-11-02T14:00:00Z')),
    });
    const { data } = await queries.listAudit({ query: { limit: 50 } });

    expect(subjectsFor).toHaveBeenCalledTimes(1);
    const ids = subjectsFor.mock.calls[0][0];
    expect(Object.keys(ids).sort()).toEqual(['appointment', 'client', 'hold', 'service', 'standby']);
    expect(new Set(ids.appointment).size).toBe(ids.appointment.length);
    expect(data.find((r) => r.entityType === 'appointment').subject).toEqual({ serviceName: 'S' });
    expect(data.find((r) => r.entityType === 'closure').subject).toBeNull();
  });
});
