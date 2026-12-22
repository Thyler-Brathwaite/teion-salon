// B6B-E (ADM-10): the owner's day view, every 15-minute start from 06:00 to 21:45 with every reason it is
// blocked. Pure: the facts are passed in.
import { describe, it, expect } from 'vitest';
import { adminDayView } from '../../src/domain/availabilityService.js';
import { HOURS, SETTINGS, T0, tt } from '../support/fixtures.js';

const settings = { ...SETTINGS, defaultBufferMinutes: 15 };
const service = { durationMinutes: 60, bufferAfterMinutes: 15, active: true, archivedAt: null };
const weeklyHours = HOURS;
const id = (n) => `0000000000000000000000${String(n).padStart(2, '0')}`;

const at = (view, hhmm) => view.starts.find((s) => s.localTime === hhmm);
const codes = (start) => start.blockedBy.map((b) => b.code);

describe('adminDayView (ADM-10)', () => {
  const view = adminDayView({
    date: '2026-11-04', // Wed, 09:00–17:00
    service,
    settings,
    weeklyHours,
    appointments: [{ _id: id(1), startAt: tt('2026-11-04T10:00'), blockEndAt: tt('2026-11-04T11:15') }],
    holds: [],
    closures: [{ _id: id(2), startAt: tt('2026-11-04T15:00'), endAt: tt('2026-11-04T16:00'), publicLabel: 'Training' }],
    now: T0,
  });

  it('lists 64 starts from 06:00 to 21:45, 15 minutes apart', () => {
    expect(view.starts).toHaveLength(64);
    expect(view.starts[0].localTime).toBe('06:00');
    expect(view.starts.at(-1).localTime).toBe('21:45');
    expect(view.starts[1].startAt.getTime() - view.starts[0].startAt.getTime()).toBe(15 * 60_000);
    expect(view.timezone).toBe('America/Port_of_Spain');
  });

  it('06:00 is outside the opening hours, which the owner may override', () => {
    expect(at(view, '06:00').blockedBy).toEqual([{ code: 'OUTSIDE_OPENING_HOURS', overridable: true }]);
  });

  it('09:30 runs into the 10:00 appointment, which is never overridable', () => {
    expect(at(view, '09:30').blockedBy).toEqual([{ code: 'SLOT_UNAVAILABLE', overridable: false, appointmentId: id(1) }]);
  });

  it('11:15 (after the appointment and its buffer) is free', () => {
    expect(at(view, '11:15').blockedBy).toEqual([]);
  });

  it('15:00 is in the closure, with its public label', () => {
    expect(at(view, '15:00').blockedBy).toEqual([{ code: 'SLOT_UNAVAILABLE', overridable: false, closureId: id(2), publicLabel: 'Training' }]);
  });

  it('16:00 would end its buffer at 17:15, outside the hours', () => {
    expect(codes(at(view, '16:00'))).toEqual(['OUTSIDE_OPENING_HOURS']);
  });
});

describe('adminDayView edge days (ADM-10b)', () => {
  const base = { service, settings, weeklyHours, appointments: [], holds: [], closures: [] };

  it('a closed day: every start is outside the hours', () => {
    const view = adminDayView({ ...base, date: '2026-11-03', now: T0 }); // Tue
    expect(view.starts.every((s) => codes(s).join() === 'OUTSIDE_OPENING_HOURS')).toBe(true);
  });

  it('today at 18:00: earlier starts are past; later ones inside the notice', () => {
    const now = tt('2026-11-02T18:00');
    const view = adminDayView({ ...base, date: '2026-11-02', now });
    expect(codes(at(view, '17:45'))).toEqual(['SLOT_IN_PAST', 'OUTSIDE_OPENING_HOURS']);
    expect(at(view, '17:45').blockedBy[0].overridable).toBe(false);
    expect(codes(at(view, '18:15'))).toEqual(['INSUFFICIENT_NOTICE', 'OUTSIDE_OPENING_HOURS']);
    expect(at(view, '18:15').blockedBy[0].overridable).toBe(true);
  });

  it('a day past the horizon', () => {
    const view = adminDayView({ ...base, date: '2027-03-03', now: T0 }); // Wed, after 2 Feb 2027
    expect(codes(at(view, '10:00'))).toEqual(['OUTSIDE_BOOKING_HORIZON']);
  });

  it('an expired hold blocks nothing; an active one names itself', () => {
    const holds = [
      { _id: id(3), startAt: tt('2026-11-04T10:00'), blockEndAt: tt('2026-11-04T11:15'), expiresAt: tt('2026-11-02T07:00') },
      { _id: id(4), startAt: tt('2026-11-04T13:00'), blockEndAt: tt('2026-11-04T14:15'), expiresAt: tt('2026-11-02T08:20') },
    ];
    const view = adminDayView({ ...base, date: '2026-11-04', holds, now: T0 });
    expect(at(view, '10:00').blockedBy).toEqual([]);
    expect(at(view, '13:00').blockedBy).toEqual([{ code: 'SLOT_UNAVAILABLE', overridable: false, holdId: id(4) }]);
  });

  it('an inactive or archived service can still be viewed', () => {
    const view = adminDayView({ ...base, service: { ...service, active: false, archivedAt: new Date() }, date: '2026-11-04', now: T0 });
    expect(view.starts).toHaveLength(64);
  });
});
