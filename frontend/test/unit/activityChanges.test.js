// Small fixes (2026-12-07): Activity's Details in plain words (FE-ADM-63).
import { describe, expect, it } from 'vitest'
import { changeLines } from '../../src/features/admin/activityChanges.js'

const tz = 'America/Port_of_Spain'

it("FE-ADM-71: the regulars' link: when it stops, and whether it is on", () => {
  expect(changeLines({ expiresAt: [null, '2026-12-04T14:30:00.000Z'] }, { entityType: 'regulars_link', tz })).toEqual([expect.stringMatching(/^Stops: — → Fri 4 Dec/)])
  expect(changeLines({ on: [true, false] }, { entityType: 'regulars_link', tz })).toEqual(['On: Yes → No'])
})

describe('changeLines (FE-ADM-63)', () => {
  it("63a: booking settings read in the form's words", () => {
    expect(changeLines({ remindersEnabled: [true, false], minNoticeMinutes: [720, 1440], horizonMonths: [3, 1] }, { entityType: 'settings', tz })).toEqual([
      'Reminders: On → Off',
      'Minimum notice: 12 hours → 24 hours',
      'Book ahead up to: 3 months → 1 month',
    ])
  })

  it('63b: the cancel rule splits into its changed parts', () => {
    const before = { afterBookingHours: 48, beforeAppointmentHours: 48, lateBehavior: 'block' }
    expect(changeLines({ cancellationPolicy: [before, { ...before, afterBookingHours: 24 }] }, { entityType: 'settings', tz })).toEqual([
      'Cancel online up to, after booking: 48 hours → 24 hours',
    ])
  })

  it('63c: service fields', () => {
    expect(
      changeLines(
        { priceCents: [25000, 30000], group: ['colour', 'keratin'], active: [true, false], name: 'changed', priceType: ['fixed', 'from'] },
        { entityType: 'service', tz },
      ),
    ).toEqual(['Price: TTD 250 → TTD 300', 'Group: Colour → Keratin', 'Shown: Yes → No', 'Changed: Name', 'Price type: Fixed → From'])
  })

  it('63d: unknown keys and other entities behave as before', () => {
    expect(changeLines({ status: ['confirmed', 'cancelled'], fields: ['email', 'phone'], brandNew: [1, 2] }, { entityType: 'client', tz })).toEqual([
      'Status: confirmed → cancelled',
      'Changed: email, phone',
      'brandNew: 1 → 2',
    ])
  })

  it("63f: a deleted service shows its name, never its web address code", () => {
    expect(changeLines({ name: ['Silk press', null], slug: ['silk-press', null] }, { entityType: 'service', tz })).toEqual(['Name: Silk press → —'])
  })
})

// Known issues (2026-12-07): the rest of the codes, and the forms' own words (FE-ADM-64)
describe('changeLines (FE-ADM-64)', () => {
  it("64a: a public holiday kept open reads as that day", () => {
    expect(changeLines({ holidaysKeptOpen: [null, '2027-01-01'] }, { entityType: 'settings', tz })).toEqual(['Public holiday kept open: Fri 1 Jan'])
  })
  it('64b: a pair empty on both sides is left out', () => {
    expect(changeLines({ group: [null, null], priceCents: [null, null], name: [null, 'Consultation'] }, { entityType: 'service', tz })).toEqual(['Name: — → Consultation'])
  })
  it("64c: the forms' words for start times, the shortest time, months and none", () => {
    expect(changeLines({ startIncrementMinutes: [30, 15], defaultBufferMinutes: [15, 0], horizonMonths: [1, 2] }, { entityType: 'settings', tz })).toEqual([
      'Start times: Every 30 minutes → Every 15 minutes',
      'Gap after each appointment: 15 minutes → None',
      'Book ahead up to: 1 month → 2 months',
    ])
    expect(changeLines({ shortestMinutes: [null, 60] }, { entityType: 'service', tz })).toEqual(['Shortest time: Same as time held → 1 hour'])
  })
})
