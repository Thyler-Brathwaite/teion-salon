import { describe, it, expect, afterEach } from 'vitest';
import { Settings } from 'luxon';
import { toInstant, toSalonLocal, salonDateOf, horizonEnd, isAligned, gridInstants } from '../../src/domain/time.js';
import { ZONE, NY } from '../support/fixtures.js';

const iso = (dates) => dates.map((d) => d.toISOString());

describe('time utilities (U-TIM)', () => {
  it('U-TIM-01 converts salon-local wall time to UTC and back', () => {
    expect(toInstant('2026-11-04', '10:00', ZONE).toISOString()).toBe('2026-11-04T14:00:00.000Z');
    expect(toSalonLocal(new Date('2026-11-04T14:00:00Z'), ZONE)).toEqual({ salonDate: '2026-11-04', localTime: '10:00' });
  });

  it('U-TIM-02 salonDate uses the salon zone, not the UTC date', () => {
    expect(salonDateOf(new Date('2026-11-05T03:30:00Z'), ZONE)).toBe('2026-11-04');
  });

  it.each([
    ['2026-11-02T12:00:00Z', '2027-02-03T04:00:00.000Z'], // end of 2027-02-02 local
    ['2026-11-30T12:00:00Z', '2027-03-01T04:00:00.000Z'], // 02-30 clamps to 02-28
    ['2027-01-31T12:00:00Z', '2027-05-01T04:00:00.000Z'], // 04-31 clamps to 04-30
    ['2026-11-03T02:00:00Z', '2027-02-03T04:00:00.000Z'], // still Mon 2026-11-02 locally
  ])('U-TIM-03 horizon for now=%s ends (exclusive) at %s', (now, end) => {
    expect(horizonEnd(new Date(now), ZONE, 3).toISOString()).toBe(end);
  });

  it('U-TIM-04 isAligned checks the epoch grid to the millisecond', () => {
    expect(isAligned(new Date('2026-11-04T14:00:00Z'), 15)).toBe(true);
    expect(isAligned(new Date('2026-11-04T14:15:00Z'), 15)).toBe(true);
    expect(isAligned(new Date('2026-11-04T14:10:00Z'), 15)).toBe(false);
    expect(isAligned(new Date('2026-11-04T14:15:00.001Z'), 15)).toBe(false);
  });

  it('gridInstants starts at the first aligned instant at or after `from` and excludes `to`', () => {
    const starts = gridInstants(new Date('2026-11-04T13:10:00Z'), new Date('2026-11-04T14:30:00Z'), 30);
    expect(iso(starts)).toEqual(['2026-11-04T13:30:00.000Z', '2026-11-04T14:00:00.000Z']);
  });

  it('U-TIM-05 spring-forward gap: nonexistent local times are never produced', () => {
    const from = toInstant('2027-03-14', '01:00', NY);
    const to = toInstant('2027-03-14', '04:00', NY);
    const starts = gridInstants(from, to, 30);
    expect(iso(starts)).toEqual([
      '2027-03-14T06:00:00.000Z',
      '2027-03-14T06:30:00.000Z',
      '2027-03-14T07:00:00.000Z',
      '2027-03-14T07:30:00.000Z',
    ]);
    expect(starts.map((s) => toSalonLocal(s, NY).localTime)).toEqual(['01:00', '01:30', '03:00', '03:30']);
  });

  it('U-TIM-06 fall-back overlap: the repeated hour yields two distinct instants', () => {
    const from = toInstant('2026-11-01', '01:00', NY);
    const to = toInstant('2026-11-01', '02:00', NY);
    const starts = gridInstants(from, to, 30);
    expect(iso(starts)).toEqual([
      '2026-11-01T05:00:00.000Z',
      '2026-11-01T05:30:00.000Z',
      '2026-11-01T06:00:00.000Z',
      '2026-11-01T06:30:00.000Z',
    ]);
    expect(starts.map((s) => toSalonLocal(s, NY).localTime)).toEqual(['01:00', '01:30', '01:00', '01:30']);
  });

  // Luxon guesses an offset from the current date, so an ambiguous or missing wall
  // time once resolved differently depending on whether today was in summer or
  // winter time (CI failed from 2026-11-01). The result must not depend on today.
  describe("the result does not depend on today's date", () => {
    const realNow = Settings.now;
    afterEach(() => {
      Settings.now = realNow;
    });
    for (const today of ['2026-07-01T12:00:00Z', '2026-12-01T12:00:00Z']) {
      it(`with today ${today.slice(0, 10)}: fall-back takes the earlier instant, a gap moves forward`, () => {
        Settings.now = () => Date.parse(today);
        expect(toInstant('2026-11-01', '01:00', NY).toISOString()).toBe('2026-11-01T05:00:00.000Z');
        expect(toInstant('2026-11-01', '01:30', NY).toISOString()).toBe('2026-11-01T05:30:00.000Z');
        expect(toInstant('2027-03-14', '02:30', NY).toISOString()).toBe('2027-03-14T07:30:00.000Z');
        expect(toInstant('2026-11-04', '10:00', ZONE).toISOString()).toBe('2026-11-04T14:00:00.000Z');
      });
    }
  });
});
