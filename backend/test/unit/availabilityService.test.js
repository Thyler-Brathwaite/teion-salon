import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { dayAvailability, monthAvailability } from '../../src/domain/availabilityService.js';
import { evaluateBookingRules } from '../../src/domain/bookingRules.js';
import { claimKeys } from '../../src/domain/claims.js';
import { SETTINGS, HOURS, HRS_BRK, STY, WIG, MKO, Z60, ARC, T0, WED, NY, MINUTE, tt } from '../support/fixtures.js';

// B2 tests the pure layer: reservations are passed in. The HTTP + database
// versions of these IDs (and AVL-12's "book it" step) are added in B3.
const day = (changes = {}) =>
  dayAvailability({ date: WED, service: STY, settings: SETTINGS, weeklyHours: HOURS, reservations: [], closures: [], now: T0, ...changes });
const month = (changes = {}) =>
  monthAvailability({ month: '2026-11', service: STY, settings: SETTINGS, weeklyHours: HOURS, reservations: [], closures: [], now: T0, ...changes });
const times = (result) => result.startTimes.map((s) => s.localTime);
const stateOf = (result, date) => result.days.find((d) => d.date === date).state;
const block = (from, to, extra = {}) => ({ startAt: tt(`${WED}T${from}`), endAt: tt(`${WED}T${to}`), ...extra });

describe('AvailabilityService (AVL)', () => {
  it('day view returns UTC instants with salon-local labels', () => {
    const result = day();
    expect(result.date).toBe(WED);
    expect(result.timezone).toBe('America/Port_of_Spain');
    expect(result.startTimes[0]).toEqual({ startAt: new Date('2026-11-04T13:00:00.000Z'), localTime: '09:00' });
  });

  it('AVL-01 month 2026-11: every Tue and Sun is closed', () => {
    const states = month().days.map((d) => `${d.date.slice(8)} ${d.state}`);
    expect(states).toEqual([
      '01 past', '02 full', '03 closed', '04 available', '05 available', '06 available', '07 available',
      '08 closed', '09 available', '10 closed', '11 available', '12 available', '13 available', '14 available',
      '15 closed', '16 available', '17 closed', '18 available', '19 available', '20 available', '21 available',
      '22 closed', '23 available', '24 closed', '25 available', '26 available', '27 available', '28 available',
      '29 closed', '30 available',
    ]);
  });

  it('AVL-02 on the day itself, 12 h notice leaves nothing: day view empty, month state full', () => {
    const now = tt('2026-11-04T08:00');
    expect(day({ now }).startTimes).toEqual([]);
    const result = month({ now });
    expect(['01', '02', '03'].map((d) => stateOf(result, `2026-11-${d}`))).toEqual(['past', 'past', 'past']);
    expect(stateOf(result, WED)).toBe('full');
  });

  it('AVL-03 the horizon ends on the same date 3 months ahead, clamped to month end', () => {
    const lateNov = tt('2026-11-30T08:00');
    const feb = month({ month: '2027-02', now: lateNov });
    expect(feb.days.at(-1)).toEqual({ date: '2027-02-28', state: 'closed' }); // a Sunday, but not outside_window
    expect(feb.days.some((d) => d.state === 'outside_window')).toBe(false);
    expect(stateOf(feb, '2027-02-27')).toBe('available');

    const early = month({ month: '2027-02' });
    expect(['01', '02', '03', '04'].map((d) => stateOf(early, `2027-02-${d}`))).toEqual(['available', 'closed', 'outside_window', 'outside_window']);
  });

  it.each([
    ['after the horizon month', '2027-03', tt('2026-11-30T08:00')],
    ['before the current month', '2026-10', T0],
    ['malformed', '2026-13', T0],
  ])('AVL-03 a month %s → 400', (_label, value, now) => {
    expect(() => month({ month: value, now })).toThrow(expect.objectContaining({ code: 'VALIDATION_FAILED', status: 400 }));
  });

  it('AVL-04 the buffer must fit before closing (OD-1): WIG last start is 14:30', () => {
    expect(times(day({ service: WIG }))).toEqual([
      '09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '12:00', '12:30', '13:00', '13:30', '14:00', '14:30',
    ]);
  });

  it('AVL-05 no block crosses the break', () => {
    expect(times(day({ weeklyHours: HRS_BRK }))).toEqual([
      '09:00', '09:30', '10:00', '10:30', '13:00', '13:30', '14:00', '14:30', '15:00', '15:30',
    ]);
  });

  it('AVL-06 an existing STY at 10:00 blocks until 11:15 (buffer included)', () => {
    const reservations = [block('10:00', '11:15')];
    expect(times(day({ reservations }))).toEqual(['11:30', '12:00', '12:30', '13:00', '13:30', '14:00', '14:30', '15:00', '15:30']);
    const admin = times(day({ reservations, audience: 'admin' }));
    expect(admin[0]).toBe('11:15');
    expect(admin).not.toContain('11:00');
    expect(admin.at(-1)).toBe('15:45');
  });

  it('AVL-07 a partial closure removes every start whose block would overlap it', () => {
    const closures = [block('13:00', '15:00')];
    expect(times(day({ closures }))).toEqual(['09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '15:00', '15:30']);
    expect(stateOf(month({ closures }), WED)).toBe('limited');
  });

  it('AVL-07b a full-day closure makes the day closed', () => {
    const closures = [{ startAt: tt(`${WED}T00:00`), endAt: tt('2026-11-05T00:00') }];
    expect(day({ closures }).startTimes).toEqual([]);
    expect(stateOf(month({ closures }), WED)).toBe('closed');
  });

  describe('AVL-08 month states', () => {
    it('a fully booked day is full', () => {
      expect(stateOf(month({ reservations: [block('09:00', '17:00')] }), WED)).toBe('full');
    });

    // Pinned threshold: limited when 60% or fewer of the day's start times remain.
    // STY on a 09:00–17:00 day has 14 starts.
    it('8 of 14 starts left (57%) is limited', () => {
      expect(stateOf(month({ reservations: [block('09:00', '12:00')] }), WED)).toBe('limited');
    });

    it('9 of 14 starts left (64%) is still available', () => {
      expect(stateOf(month({ reservations: [block('09:00', '11:30')] }), WED)).toBe('available');
    });
  });

  it('AVL-09 new starts use the current duration; existing reservations keep their own length', () => {
    const longerSty = { ...STY, durationMinutes: 90 };
    const reservations = [block('10:00', '11:15')]; // booked when STY was 60 + 15
    expect(times(day({ service: longerSty, reservations }))).toEqual(['11:30', '12:00', '12:30', '13:00', '13:30', '14:00', '14:30', '15:00']);
  });

  describe('AVL-10 DST days (America/New_York fixture)', () => {
    const settings = { ...SETTINGS, timezone: NY };
    const weeklyHours = [{ weekday: 0, intervals: [{ start: '01:00', end: '04:00' }], effectiveFrom: null }];
    const nyDay = (date, now) => dayAvailability({ date, service: Z60, settings, weeklyHours, reservations: [], closures: [], now });

    it('23-hour day: nothing is offered in the gap', () => {
      const result = nyDay('2027-03-14', new Date('2027-03-01T12:00:00Z'));
      expect(result.startTimes.map((s) => [s.startAt.toISOString(), s.localTime])).toEqual([
        ['2027-03-14T06:00:00.000Z', '01:00'],
        ['2027-03-14T06:30:00.000Z', '01:30'],
        ['2027-03-14T07:00:00.000Z', '03:00'],
      ]);
    });

    it('25-hour day: the repeated hour is offered twice, as distinct instants', () => {
      const result = nyDay('2026-11-01', new Date('2026-10-20T12:00:00Z'));
      expect(result.startTimes.map((s) => [s.startAt.toISOString(), s.localTime])).toEqual([
        ['2026-11-01T05:00:00.000Z', '01:00'],
        ['2026-11-01T05:30:00.000Z', '01:30'],
        ['2026-11-01T06:00:00.000Z', '01:00'],
        ['2026-11-01T06:30:00.000Z', '01:30'],
        ['2026-11-01T07:00:00.000Z', '02:00'],
        ['2026-11-01T07:30:00.000Z', '02:30'],
        ['2026-11-01T08:00:00.000Z', '03:00'],
      ]);
    });
  });

  it('AVL-11 an archived service → 422 SERVICE_UNAVAILABLE', () => {
    const error = expect.objectContaining({ code: 'SERVICE_UNAVAILABLE', status: 422 });
    expect(() => day({ service: ARC })).toThrow(error);
    expect(() => month({ service: ARC })).toThrow(error);
  });

  it('AVL-15 an active owner hold hides its slot; an expired one does not', () => {
    const hold = (expiresAt) => block('10:00', '11:15', { expiresAt });
    expect(times(day({ reservations: [hold(new Date(T0.getTime() + 20 * MINUTE))] }))).not.toContain('10:00');
    expect(times(day({ reservations: [hold(T0)] }))).toContain('10:00');
  });

  it('AVL-12 every offered start passes booking validation and shares no claim with a reservation', () => {
    const dayStart = tt(`${WED}T00:00`).getTime();
    const granule = 15 * MINUTE;
    const reservation = fc
      .tuple(fc.integer({ min: 30, max: 76 }), fc.integer({ min: 1, max: 16 }))
      .map(([start, length]) => ({ startAt: new Date(dayStart + start * granule), endAt: new Date(dayStart + (start + length) * granule) }));
    const scenario = fc.record({
      service: fc.constantFrom(STY, WIG, MKO, Z60),
      weeklyHours: fc.constantFrom(HOURS, HRS_BRK),
      reservations: fc.array(reservation, { maxLength: 5 }),
      closures: fc.array(reservation, { maxLength: 1 }),
      nowOffsetMinutes: fc.integer({ min: 0, max: 72 * 60 }),
    });

    fc.assert(
      fc.property(scenario, ({ service, weeklyHours, reservations, closures, nowOffsetMinutes }) => {
        const now = new Date(T0.getTime() + nowOffsetMinutes * MINUTE);
        const { startTimes } = day({ service, weeklyHours, reservations, closures, now });
        const taken = new Set([...reservations, ...closures].flatMap((r) => claimKeys(r.startAt, r.endAt).map((k) => k.getTime())));
        for (const { startAt } of startTimes) {
          const booking = evaluateBookingRules({
            now,
            settings: SETTINGS,
            weeklyHours,
            actor: 'customer',
            client: { status: 'approved', tier: 'returning' },
            newClientWindow: null,
            service,
            startAt,
            upcomingCount: 0,
            overrides: [],
          });
          const clash = claimKeys(booking.startAt, booking.blockEndAt).some((k) => taken.has(k.getTime()));
          expect(clash, startAt.toISOString()).toBe(false);
        }
      }),
      { numRuns: 300 },
    );
  });
});
