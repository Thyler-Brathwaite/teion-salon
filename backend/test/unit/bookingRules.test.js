import { describe, it, expect } from 'vitest';
import { evaluateBookingRules } from '../../src/domain/bookingRules.js';
import { SETTINGS, HOURS, HRS_BRK, STY, ARC, T0, tt } from '../support/fixtures.js';

// A booking that passes rules 3–10 (04 §3); each test changes only what it needs.
const valid = (overrides = {}) => ({
  now: T0,
  settings: SETTINGS,
  weeklyHours: HOURS,
  actor: 'customer',
  client: { status: 'approved', tier: 'returning' },
  newClientWindow: null,
  service: STY,
  startAt: tt('2026-11-04T10:00'),
  upcomingCount: 0,
  overrides: [],
  ...overrides,
});

const rejects = (ctx, code, status) =>
  expect(() => evaluateBookingRules(ctx)).toThrow(expect.objectContaining({ code, status }));

describe('booking rule evaluator (U-POL-05..07)', () => {
  it('a valid booking returns the derived reservation', () => {
    expect(evaluateBookingRules(valid())).toEqual({
      startAt: new Date('2026-11-04T14:00:00.000Z'),
      endAt: new Date('2026-11-04T15:00:00.000Z'),
      blockEndAt: new Date('2026-11-04T15:15:00.000Z'),
      salonDate: '2026-11-04',
      policyOverrides: [],
      takesWindowPlace: false,
    });
  });

  describe('U-POL-05 each rule failing alone gives its code', () => {
    it.each(['pending', 'rejected', 'suspended'])('rule 3: %s client → 403 CLIENT_NOT_APPROVED with the status', (status) => {
      expect(() => evaluateBookingRules(valid({ client: { status, tier: 'new' } }))).toThrow(
        expect.objectContaining({ code: 'CLIENT_NOT_APPROVED', status: 403, details: { status } }),
      );
    });

    it('rule 3: new client outside an open window → 403 NEW_CLIENT_WINDOW_CLOSED with the next opening', () => {
      const nextWindowOpensAt = new Date('2026-12-01T13:00:00Z');
      const ctx = valid({ client: { status: 'approved', tier: 'new' }, newClientWindow: { open: false, nextWindowOpensAt } });
      expect(() => evaluateBookingRules(ctx)).toThrow(
        expect.objectContaining({ code: 'NEW_CLIENT_WINDOW_CLOSED', status: 403, details: { nextWindowOpensAt } }),
      );
      rejects(valid({ client: { status: 'approved', tier: 'new' }, newClientWindow: null }), 'NEW_CLIENT_WINDOW_CLOSED', 403);
    });

    it('rule 3: new client inside an open window passes; returning clients ignore windows', () => {
      const newClient = valid({ client: { status: 'approved', tier: 'new' }, newClientWindow: { open: true, hasPlace: true, nextWindowOpensAt: null } });
      expect(evaluateBookingRules(newClient).startAt).toEqual(tt('2026-11-04T10:00'));
      const returning = valid({ newClientWindow: { open: false, nextWindowOpensAt: null } });
      expect(evaluateBookingRules(returning).startAt).toEqual(tt('2026-11-04T10:00'));
    });

    describe('rule 3: the new-client window cap (customers only, not overridable)', () => {
      const newClient = { status: 'approved', tier: 'new' };
      const full = { open: true, windowId: 'W1', hasPlace: false, nextWindowOpensAt: null };
      const roomy = { open: true, windowId: 'W1', hasPlace: true, nextWindowOpensAt: null };

      it('a customer in an open window with no place left → 409 LIMIT_REACHED (new_client_window)', () => {
        expect(() => evaluateBookingRules(valid({ actor: 'client', client: newClient, newClientWindow: full }))).toThrow(
          expect.objectContaining({ code: 'LIMIT_REACHED', status: 409, details: { limit: 'new_client_window' } }),
        );
      });

      it('the owner with the same facts passes and takes no place', () => {
        const result = evaluateBookingRules(valid({ actor: 'owner', client: newClient, newClientWindow: full }));
        expect(result.takesWindowPlace).toBe(false);
        expect(result.policyOverrides).toEqual([]);
      });

      it('a customer in an open window with a place takes it', () => {
        expect(evaluateBookingRules(valid({ actor: 'client', client: newClient, newClientWindow: roomy })).takesWindowPlace).toBe(true);
      });

      it('a returning customer never takes a place', () => {
        expect(evaluateBookingRules(valid({ actor: 'client', newClientWindow: roomy })).takesWindowPlace).toBe(false);
      });

      it('an owner LIMIT_REACHED override is not needed and not recorded', () => {
        const overrides = [{ rule: 'LIMIT_REACHED', reason: 'x' }];
        expect(evaluateBookingRules(valid({ actor: 'owner', client: newClient, newClientWindow: full, overrides })).policyOverrides).toEqual([]);
      });
    });

    it('rule 4: archived or inactive service → 422 SERVICE_UNAVAILABLE', () => {
      rejects(valid({ service: ARC }), 'SERVICE_UNAVAILABLE', 422);
      rejects(valid({ service: { ...STY, active: false } }), 'SERVICE_UNAVAILABLE', 422);
      rejects(valid({ service: { ...STY, archivedAt: new Date('2026-10-01T00:00:00Z') } }), 'SERVICE_UNAVAILABLE', 422);
    });

    it('rule 5: customers must use the 30-min increment; the owner any 15-min boundary', () => {
      rejects(valid({ startAt: tt('2026-11-04T10:15') }), 'SLOT_MISALIGNED', 422);
      expect(evaluateBookingRules(valid({ actor: 'owner', startAt: tt('2026-11-04T10:15') })).startAt).toEqual(tt('2026-11-04T10:15'));
      rejects(valid({ actor: 'owner', startAt: tt('2026-11-04T10:10') }), 'SLOT_MISALIGNED', 422);
    });

    it('rule 6: a start at or before now → 422 SLOT_IN_PAST', () => {
      const now = tt('2026-11-04T10:00');
      rejects(valid({ now, startAt: now }), 'SLOT_IN_PAST', 422);
      rejects(valid({ now, startAt: tt('2026-11-04T09:30') }), 'SLOT_IN_PAST', 422);
    });

    it('rule 7: less than 12 h notice → 422 INSUFFICIENT_NOTICE; exactly 12 h passes', () => {
      rejects(valid({ now: tt('2026-11-03T22:30') }), 'INSUFFICIENT_NOTICE', 422);
      expect(evaluateBookingRules(valid({ now: tt('2026-11-03T22:00') })).startAt).toEqual(tt('2026-11-04T10:00'));
    });

    it('rule 8: after the last horizon day → 422 OUTSIDE_BOOKING_HORIZON; the last day passes', () => {
      rejects(valid({ startAt: tt('2027-02-03T10:00') }), 'OUTSIDE_BOOKING_HORIZON', 422);
      expect(evaluateBookingRules(valid({ startAt: tt('2027-02-01T15:30') })).salonDate).toBe('2027-02-01');
    });

    it('rule 9: block must fit inside one opening interval → 422 OUTSIDE_OPENING_HOURS', () => {
      rejects(valid({ startAt: tt('2026-11-04T16:00') }), 'OUTSIDE_OPENING_HOURS', 422); // buffer runs to 17:15 (OD-1)
      rejects(valid({ startAt: tt('2026-11-10T10:00') }), 'OUTSIDE_OPENING_HOURS', 422); // Tuesday, closed
      rejects(valid({ startAt: tt('2026-11-04T08:30') }), 'OUTSIDE_OPENING_HOURS', 422); // before opening
      rejects(valid({ weeklyHours: HRS_BRK, startAt: tt('2026-11-04T11:00') }), 'OUTSIDE_OPENING_HOURS', 422); // crosses the break
      expect(evaluateBookingRules(valid({ startAt: tt('2026-11-04T15:30') })).blockEndAt).toEqual(tt('2026-11-04T16:45'));
      expect(evaluateBookingRules(valid({ weeklyHours: HRS_BRK, startAt: tt('2026-11-04T13:00') })).startAt).toEqual(tt('2026-11-04T13:00'));
    });

    it('rule 10: 3 upcoming bookings already → 409 LIMIT_REACHED (max_upcoming)', () => {
      expect(() => evaluateBookingRules(valid({ upcomingCount: 3 }))).toThrow(
        expect.objectContaining({ code: 'LIMIT_REACHED', status: 409, details: { limit: 'max_upcoming' } }),
      );
      expect(evaluateBookingRules(valid({ upcomingCount: 2 })).startAt).toEqual(tt('2026-11-04T10:00'));
    });

    it.each([
      ['client status before service', { client: { status: 'pending', tier: 'new' }, service: ARC, startAt: tt('2026-10-01T10:00') }, 'CLIENT_NOT_APPROVED'],
      ['service before alignment', { service: ARC, startAt: tt('2026-11-04T10:15') }, 'SERVICE_UNAVAILABLE'],
      ['alignment before past', { startAt: tt('2026-11-01T10:15') }, 'SLOT_MISALIGNED'],
      ['past before notice', { startAt: tt('2026-11-02T07:00') }, 'SLOT_IN_PAST'],
      ['notice before hours', { startAt: tt('2026-11-02T19:00') }, 'INSUFFICIENT_NOTICE'],
      ['horizon before hours', { startAt: tt('2027-02-07T10:00') }, 'OUTSIDE_BOOKING_HORIZON'],
      ['hours before the booking cap', { startAt: tt('2026-11-10T10:00'), upcomingCount: 3 }, 'OUTSIDE_OPENING_HOURS'],
    ])('when several fail, the first in 04 §3 order wins: %s', (_label, changes, code) => {
      expect(() => evaluateBookingRules(valid(changes))).toThrow(expect.objectContaining({ code }));
    });
  });

  describe('kind', () => {
    it('reschedule skips eligibility, service status and the booking cap (the appointment already exists)', () => {
      const ctx = valid({ kind: 'reschedule', actor: 'owner', client: { status: 'pending', tier: 'new' }, service: ARC, upcomingCount: 3 });
      expect(evaluateBookingRules(ctx).blockEndAt).toEqual(tt('2026-11-04T11:15'));
    });

    it('reschedule still enforces opening hours', () => {
      rejects(valid({ kind: 'reschedule', actor: 'owner', startAt: tt('2026-11-04T16:00') }), 'OUTSIDE_OPENING_HOURS', 422);
    });

    it('hold skips eligibility and the cap but still needs a bookable service', () => {
      const ok = valid({ kind: 'hold', actor: 'owner', client: { status: 'pending', tier: 'new' }, upcomingCount: 3 });
      expect(evaluateBookingRules(ok).startAt).toEqual(tt('2026-11-04T10:00'));
      rejects(valid({ kind: 'hold', actor: 'owner', service: ARC }), 'SERVICE_UNAVAILABLE', 422);
    });

    it('OD17-01 a hold skips the minimum notice; past time, hours and horizon still apply', () => {
      const soon = { kind: 'hold', actor: 'owner', now: tt('2026-11-04T08:00') }; // 2 h before Wed 10:00
      expect(evaluateBookingRules(valid(soon)).policyOverrides).toEqual([]);
      rejects(valid({ ...soon, now: tt('2026-11-04T10:00') }), 'SLOT_IN_PAST', 422);
      rejects(valid({ ...soon, startAt: tt('2026-11-04T16:30') }), 'OUTSIDE_OPENING_HOURS', 422);
    });

    it('OD17-02 noticeWaived (converting a hold) skips only the notice', () => {
      const soon = { actor: 'owner', now: tt('2026-11-04T08:00'), noticeWaived: true };
      expect(evaluateBookingRules(valid(soon)).policyOverrides).toEqual([]);
      rejects(valid({ ...soon, startAt: tt('2026-11-04T16:30') }), 'OUTSIDE_OPENING_HOURS', 422);
      rejects(valid({ actor: 'owner', now: tt('2026-11-04T08:00') }), 'INSUFFICIENT_NOTICE', 422);
    });

    it('hold accepts no overrides → 400', () => {
      rejects(
        valid({ kind: 'hold', actor: 'owner', upcomingCount: 3, overrides: [{ rule: 'LIMIT_REACHED', reason: 'Owner decision' }] }),
        'VALIDATION_FAILED',
        400,
      );
    });
  });

  describe('owner overrides', () => {
    const owner = (changes) => valid({ actor: 'owner', ...changes });

    it('an override skips that rule and is recorded', () => {
      const overrides = [{ rule: 'INSUFFICIENT_NOTICE', reason: 'Client called, Teion agreed' }];
      const result = evaluateBookingRules(owner({ now: tt('2026-11-04T08:00'), overrides }));
      expect(result.policyOverrides).toEqual(overrides);
    });

    it.each([
      ['NEW_CLIENT_WINDOW_CLOSED', { client: { status: 'approved', tier: 'new' }, newClientWindow: null }],
      ['OUTSIDE_BOOKING_HORIZON', { startAt: tt('2027-02-03T10:00') }],
      ['OUTSIDE_OPENING_HOURS', { startAt: tt('2026-11-04T16:30') }],
      ['LIMIT_REACHED', { upcomingCount: 3 }],
    ])('%s can be overridden by the owner', (rule, changes) => {
      const overrides = [{ rule, reason: 'Owner decision' }];
      expect(evaluateBookingRules(owner({ ...changes, overrides })).policyOverrides).toEqual(overrides);
    });

    it('an override covers only its own rule', () => {
      const overrides = [{ rule: 'INSUFFICIENT_NOTICE', reason: 'Agreed by phone' }];
      rejects(owner({ now: tt('2026-11-04T08:00'), upcomingCount: 3, overrides }), 'LIMIT_REACHED', 409);
    });

    it('an override for a rule that did not fail is not recorded', () => {
      const result = evaluateBookingRules(owner({ overrides: [{ rule: 'LIMIT_REACHED', reason: 'Just in case' }] }));
      expect(result.policyOverrides).toEqual([]);
    });

    it.each(['SLOT_IN_PAST', 'SLOT_UNAVAILABLE', 'SLOT_MISALIGNED', 'CLIENT_NOT_APPROVED', 'SERVICE_UNAVAILABLE', 'NOT_A_RULE'])(
      'U-POL-06 %s is never overridable → 400',
      (rule) => {
        rejects(owner({ overrides: [{ rule, reason: 'Please' }] }), 'VALIDATION_FAILED', 400);
      },
    );

    it.each([
      ['missing', undefined],
      ['empty', ''],
      ['blank', '   '],
      ['over 300 characters', 'x'.repeat(301)],
    ])('U-POL-07 an override reason that is %s → 400', (_label, reason) => {
      rejects(owner({ upcomingCount: 3, overrides: [{ rule: 'LIMIT_REACHED', reason }] }), 'VALIDATION_FAILED', 400);
    });

    it('U-POL-07 a 300-character reason is accepted', () => {
      const overrides = [{ rule: 'LIMIT_REACHED', reason: 'x'.repeat(300) }];
      expect(evaluateBookingRules(owner({ upcomingCount: 3, overrides })).policyOverrides).toEqual(overrides);
    });

    it('the same rule twice → 400', () => {
      const overrides = [
        { rule: 'LIMIT_REACHED', reason: 'one' },
        { rule: 'LIMIT_REACHED', reason: 'two' },
      ];
      rejects(owner({ upcomingCount: 3, overrides }), 'VALIDATION_FAILED', 400);
    });

    it('customers can never send overrides → 400', () => {
      rejects(valid({ upcomingCount: 3, overrides: [{ rule: 'LIMIT_REACHED', reason: 'Please' }] }), 'VALIDATION_FAILED', 400);
    });
  });
});

describe('rule 4b: the consultation rule (P1-F)', () => {
  const ROOTS = { ...STY, group: 'colour', consultation: 'required' };
  it('a client booking of a required service is refused with the group and phone', () => {
    expect(() => evaluateBookingRules(valid({ service: ROOTS, settings: { ...SETTINGS, salonPhone: '(868) 752-3174' } }))).toThrow(
      expect.objectContaining({ code: 'CONSULTATION_REQUIRED', status: 403, details: { group: 'colour', phone: '(868) 752-3174' } }),
    );
  });
  it('recommended and none pass; the owner, a hold and a reschedule ignore the rule', () => {
    expect(evaluateBookingRules(valid({ service: { ...ROOTS, consultation: 'recommended' } })).startAt).toEqual(tt('2026-11-04T10:00'));
    expect(evaluateBookingRules(valid({ service: ROOTS, actor: 'owner' })).startAt).toEqual(tt('2026-11-04T10:00'));
    expect(evaluateBookingRules(valid({ kind: 'hold', actor: 'owner', service: ROOTS })).startAt).toEqual(tt('2026-11-04T10:00'));
    expect(evaluateBookingRules(valid({ kind: 'reschedule', service: ROOTS })).startAt).toEqual(tt('2026-11-04T10:00'));
  });
  it('an override cannot name it', () => {
    rejects(valid({ actor: 'owner', service: ROOTS, overrides: [{ rule: 'CONSULTATION_REQUIRED', reason: 'x' }] }), 'VALIDATION_FAILED', 400);
  });
});
