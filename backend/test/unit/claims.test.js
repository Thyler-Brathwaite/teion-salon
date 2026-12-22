import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { claimKeys, overlaps } from '../../src/domain/claims.js';
import { tt, MINUTE } from '../support/fixtures.js';

const range = (from, to) => ({ startAt: tt(from), endAt: tt(to) });

describe('slot claims (U-CLM)', () => {
  it('U-CLM-01 claims every 15-minute granule in [start, end), excluding the end', () => {
    const keys = claimKeys(tt('2026-11-04T10:00'), tt('2026-11-04T11:15'));
    expect(keys.map((k) => k.toISOString())).toEqual([
      '2026-11-04T14:00:00.000Z',
      '2026-11-04T14:15:00.000Z',
      '2026-11-04T14:30:00.000Z',
      '2026-11-04T14:45:00.000Z',
      '2026-11-04T15:00:00.000Z',
    ]);
  });

  it.each([
    ['start', tt('2026-11-04T10:05'), tt('2026-11-04T11:15')],
    ['end', tt('2026-11-04T10:00'), tt('2026-11-04T11:10')],
    ['start by 1 ms', new Date(tt('2026-11-04T10:00').getTime() + 1), tt('2026-11-04T11:15')],
  ])('U-CLM-02 a misaligned %s throws SLOT_MISALIGNED', (_label, start, end) => {
    expect(() => claimKeys(start, end)).toThrow(expect.objectContaining({ code: 'SLOT_MISALIGNED', status: 422 }));
  });

  it('refuses an empty or reversed range (it would claim nothing)', () => {
    expect(() => claimKeys(tt('2026-11-04T10:00'), tt('2026-11-04T10:00'))).toThrow();
    expect(() => claimKeys(tt('2026-11-04T11:00'), tt('2026-11-04T10:00'))).toThrow();
  });

  it('U-CLM-03 overlap ⇔ shared claim, for random aligned ranges (Lemma 1)', () => {
    const base = tt('2026-11-04T00:00').getTime();
    const aligned = fc
      .tuple(fc.integer({ min: 0, max: 96 }), fc.integer({ min: 1, max: 24 }))
      .map(([start, length]) => ({
        startAt: new Date(base + start * 15 * MINUTE),
        endAt: new Date(base + (start + length) * 15 * MINUTE),
      }));
    fc.assert(
      fc.property(aligned, aligned, (a, b) => {
        const keysA = new Set(claimKeys(a.startAt, a.endAt).map((k) => k.getTime()));
        const shared = claimKeys(b.startAt, b.endAt).some((k) => keysA.has(k.getTime()));
        expect(overlaps(a, b)).toBe(shared);
      }),
      { numRuns: 2000 },
    );
  });

  it.each([
    ['same range', '10:00', '11:00', true],
    ['partial overlap at the start', '09:30', '10:30', true],
    ['partial overlap at the end', '10:30', '11:30', true],
    ['contains it', '09:00', '11:15', true],
    ['contained by it', '10:15', '10:45', true],
    ['ends exactly at its start', '09:00', '10:00', false],
    ['starts exactly at its end', '11:00', '12:00', false],
  ])('U-CLM-04 candidate that %s (%s–%s) vs existing 10:00–11:00 → conflict %s', (_label, from, to, conflict) => {
    const existing = range('2026-11-04T10:00', '2026-11-04T11:00');
    const candidate = range(`2026-11-04T${from}`, `2026-11-04T${to}`);
    expect(overlaps(candidate, existing)).toBe(conflict);
    expect(overlaps(existing, candidate)).toBe(conflict);
  });
});
