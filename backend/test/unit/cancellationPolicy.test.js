import { describe, it, expect } from 'vitest';
import { cancellationDecision } from '../../src/domain/cancellationPolicy.js';
import { SETTINGS, T0, HOUR, tt } from '../support/fixtures.js';

const policy = SETTINGS.cancellationPolicy;
const at = (ms) => new Date(T0.getTime() + ms);
const untilOf = (appt) => cancellationDecision(appt, T0, policy).cancellableUntil.toISOString();
const allowedAt = (appt, now) => cancellationDecision(appt, now, policy).allowed;

describe('customer cancellation policy (U-POL-01..04)', () => {
  it('U-POL-01 far-off appointment: the 48 h after-booking limit comes first', () => {
    const appt = { createdAt: T0, startAt: tt('2026-11-20T10:00') };
    expect(untilOf(appt)).toBe('2026-11-04T12:00:00.000Z');
  });

  it('U-POL-02 appointment 60 h away: the 48 h before-appointment limit comes first', () => {
    const appt = { createdAt: T0, startAt: at(60 * HOUR) };
    expect(untilOf(appt)).toBe('2026-11-03T00:00:00.000Z');
  });

  it('U-POL-03 appointment 30 h away: the limit is before the booking, so it was never cancellable online', () => {
    const appt = { createdAt: T0, startAt: at(30 * HOUR) };
    expect(untilOf(appt)).toBe('2026-11-01T18:00:00.000Z');
    expect(allowedAt(appt, T0)).toBe(false);
  });

  it('U-POL-04 the limit itself is already too late (now < until)', () => {
    const appt = { createdAt: T0, startAt: tt('2026-11-20T10:00') };
    const until = Date.parse('2026-11-04T12:00:00.000Z');
    expect(allowedAt(appt, new Date(until - 1))).toBe(true);
    expect(allowedAt(appt, new Date(until))).toBe(false);
    expect(allowedAt(appt, new Date(until + 1))).toBe(false);
  });

  it('reports which limit closed the window (04 §4 details.reason)', () => {
    const farOff = { createdAt: T0, startAt: tt('2026-11-20T10:00') };
    expect(cancellationDecision(farOff, at(47 * HOUR), policy)).toEqual({
      allowed: true,
      cancellableUntil: new Date('2026-11-04T12:00:00.000Z'),
      reason: null,
    });
    expect(cancellationDecision(farOff, at(48 * HOUR), policy)).toMatchObject({ allowed: false, reason: 'after_booking_window' });

    const soon = { createdAt: T0, startAt: at(60 * HOUR) };
    expect(cancellationDecision(soon, at(12 * HOUR), policy)).toMatchObject({ allowed: false, reason: 'too_close_to_appointment' });
  });
});
