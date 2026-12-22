import { describe, it, expect } from 'vitest'
import { formatStandbyUntil, standbyDateBounds } from '../../src/lib/salonTime.js'

const TZ = 'America/Port_of_Spain'
const T0 = new Date('2026-11-02T12:00:00Z')

describe('FE-SBY-01 the removal time (F5-M)', () => {
  it('names the day before when the entry leaves at salon midnight', () =>
    expect(formatStandbyUntil('2026-11-14T04:00:00.000Z', TZ)).toBe('On the list until the end of Fri 13 Nov'))
  it('gives the date and time otherwise', () =>
    expect(formatStandbyUntil('2026-11-12T18:00:00.000Z', TZ)).toBe('On the list until Thu 12 Nov, 2:00 PM'))
})

describe('FE-SBY-02 the join dates (F5-N)', () => {
  it('is salon today + 3 to the horizon', () => expect(standbyDateBounds(T0, TZ)).toEqual({ min: '2026-11-05', max: '2027-02-02' }))
  it('uses the salon day, not the UTC one', () =>
    expect(standbyDateBounds(new Date('2026-11-03T03:30:00Z'), TZ)).toEqual({ min: '2026-11-05', max: '2027-02-02' }))
})
