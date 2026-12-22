import { describe, it, expect } from 'vitest';
import { openingIntervals, weeklyHoursOn, DEFAULT_WEEKLY_HOURS } from '../../src/domain/openingHours.js';
import { HOURS, HRS_BRK, ZONE } from '../support/fixtures.js';

const iso = (intervals) => intervals.map(({ startAt, endAt }) => [startAt.toISOString(), endAt.toISOString()]);

describe('opening hours (U-HRS)', () => {
  it('U-HRS-01 the seed matches the homepage: Mon, Wed–Sat 09:00–17:00; Tue and Sun closed', () => {
    const week = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07']; // Sun..Sat
    const open = week.map((date) => openingIntervals(date, DEFAULT_WEEKLY_HOURS, ZONE).length > 0);
    expect(open).toEqual([false, true, false, true, true, true, true]);
    expect(iso(openingIntervals('2026-11-04', DEFAULT_WEEKLY_HOURS, ZONE))).toEqual([
      ['2026-11-04T13:00:00.000Z', '2026-11-04T21:00:00.000Z'],
    ]);
  });

  it('U-HRS-02 a break splits the day into two intervals', () => {
    expect(iso(openingIntervals('2026-11-04', HRS_BRK, ZONE))).toEqual([
      ['2026-11-04T13:00:00.000Z', '2026-11-04T16:00:00.000Z'],
      ['2026-11-04T17:00:00.000Z', '2026-11-04T21:00:00.000Z'],
    ]);
  });

  it('U-HRS-03 a future-dated change applies from its effectiveFrom date on', () => {
    const hours = [...HOURS, { weekday: 3, intervals: [{ start: '10:00', end: '14:00' }], effectiveFrom: '2026-12-02' }];
    expect(iso(openingIntervals('2026-11-25', hours, ZONE))).toEqual([['2026-11-25T13:00:00.000Z', '2026-11-25T21:00:00.000Z']]);
    expect(iso(openingIntervals('2026-12-02', hours, ZONE))).toEqual([['2026-12-02T14:00:00.000Z', '2026-12-02T18:00:00.000Z']]);
  });

  it('a weekday with no document is closed', () => {
    expect(openingIntervals('2026-11-04', HOURS.filter((d) => d.weekday !== 3), ZONE)).toEqual([]);
  });
});

describe('weekly hours on a date (B6a, GET /salon)', () => {
  const NINE_TO_FIVE = [{ start: '09:00', end: '17:00' }];

  it('lists all seven weekdays in order, closed days empty', () => {
    const week = weeklyHoursOn('2026-11-04', HOURS);
    expect(week.map((d) => d.weekday)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(week[0].intervals).toEqual([]);
    expect(week[2].intervals).toEqual([]);
    expect(week[3].intervals).toEqual(NINE_TO_FIVE);
  });

  it('uses the template in effect on the date, not a future one', () => {
    const hours = [...HOURS, { weekday: 3, intervals: [{ start: '10:00', end: '14:00' }], effectiveFrom: '2026-12-01' }];
    expect(weeklyHoursOn('2026-11-04', hours)[3].intervals).toEqual(NINE_TO_FIVE);
    expect(weeklyHoursOn('2026-12-02', hours)[3].intervals).toEqual([{ start: '10:00', end: '14:00' }]);
  });
});
