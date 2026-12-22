import { describe, it, expect } from 'vitest'
import {
  addMonthsClamped,
  formatClock,
  formatDayLong,
  formatDayShort,
  formatDuration,
  formatShortDateTime,
  formatTimeRange,
  formatUpdated,
  horizonLastDay,
  localTimeOf,
  salonDateOf,
} from '../../src/lib/salonTime.js'
import { TZ, localDateCases, rangeCases, salonDateCases, shortDateTimeCases } from './salonDates.cases.js'

describe('FE-SUM-01 durations (F4-D)', () => {
  it.each([
    [15, '15 minutes'],
    [45, '45 minutes'],
    [60, '1 hour'],
    [90, '1 hour 30 minutes'],
    [120, '2 hours'],
    [450, '7 hours 30 minutes'],
  ])('%i → %s', (m, text) => expect(formatDuration(m)).toBe(text))
})

describe('FE-SUM-02 time ranges', () => {
  it.each(rangeCases)('%s + %i min', (iso, min, text) => expect(formatTimeRange(iso, min, TZ)).toBe(text))
})

describe('FE-TZ-02 salon date', () => {
  it.each(salonDateCases)('%s is %s in Trinidad', (iso, date) => expect(salonDateOf(iso, TZ)).toBe(date))
  it('gives the salon-local clock', () => expect(localTimeOf('2026-11-12T15:00:00Z', TZ)).toBe('11:00'))
})

describe('FE-CAL-11 local dates never shift', () => {
  it.each(localDateCases)('%s', (date, long, short) => {
    expect(formatDayLong(date)).toBe(long)
    expect(formatDayShort(date)).toBe(short)
  })
})

describe('FE-CAL-12 horizon', () => {
  it('clamps to the month end', () => {
    expect(horizonLastDay('2026-11-30')).toBe('2027-02-28')
    expect(horizonLastDay('2026-11-02')).toBe('2027-02-02')
    expect(addMonthsClamped('2027-01-31', 1)).toBe('2027-02-28')
    expect(addMonthsClamped('2026-11-02', 3)).toBe('2027-02-02')
  })
})

describe('booking formatters', () => {
  it.each(shortDateTimeCases)('formatShortDateTime(%s)', (iso, text) => expect(formatShortDateTime(iso, TZ)).toBe(text))
  it('formats the freshness stamp', () => expect(formatUpdated(Date.parse('2026-11-02T14:42:00Z'), TZ)).toBe('10:42 AM'))
  it('shows minutes when asked (F4-E)', () => {
    expect(formatClock('09:00', { minutes: true })).toBe('9:00 AM')
    expect(formatClock('09:00')).toBe('9 AM')
    expect(formatClock('13:30', { minutes: true })).toBe('1:30 PM')
  })
})
