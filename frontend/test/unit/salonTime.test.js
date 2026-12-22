import { describe, it, expect } from 'vitest'
import {
  WEEKDAYS,
  salonToday,
  formatClock,
  formatInterval,
  formatDuration,
  openStatus,
  summarizeHours,
} from '../../src/lib/salonTime.js'
import { salonFixture } from '../support/fixtures/salon.js'

const tz = 'America/Port_of_Spain'
const { hours } = salonFixture()
// Port of Spain is UTC-4 all year; 2 Nov 2026 is a Monday.
const at = (iso) => new Date(iso)
const status = (iso, closures = [], timezone = tz) => openStatus({ hours, closures, timezone }, at(iso))
const closure = (startAt, endAt, publicLabel = 'Staff training') => ({ startAt, endAt, publicLabel })

describe('FE-HOME-05 openStatus', () => {
  it('is open on Monday morning', () => {
    expect(status('2026-11-02T14:42:00Z')).toEqual({ state: 'open', text: 'Open now · until 5 PM' })
  })
  it('after closing on Monday opens Wednesday', () => {
    expect(status('2026-11-02T21:30:00Z')).toEqual({ state: 'closed', text: 'Closed now · opens Wednesday at 9 AM' })
  })
  it('on Tuesday opens Wednesday', () => {
    expect(status('2026-11-03T16:00:00Z').text).toBe('Closed now · opens Wednesday at 9 AM')
  })
  it('before opening on Wednesday opens today', () => {
    expect(status('2026-11-04T11:00:00Z').text).toBe('Closed now · opens today at 9 AM')
  })
  it('on Saturday evening opens Monday', () => {
    expect(status('2026-11-07T22:00:00Z').text).toBe('Closed now · opens Monday at 9 AM')
  })
  it('after closing on Wednesday opens tomorrow', () => {
    expect(status('2026-11-04T21:30:00Z').text).toBe('Closed now · opens tomorrow at 9 AM')
  })
  it('a closure covering now wins', () => {
    const c = closure('2026-11-02T17:00:00Z', '2026-11-02T19:00:00Z')
    expect(status('2026-11-02T17:30:00Z', [c])).toEqual({ state: 'closed-today', text: 'Closed today · Staff training' })
  })
  it('a closure later in the day cuts the open interval short', () => {
    const c = closure('2026-11-02T17:00:00Z', '2026-11-02T19:00:00Z')
    expect(status('2026-11-02T14:42:00Z', [c]).text).toBe('Open now · until 1 PM')
  })
  it('skips closed days covered by a closure', () => {
    const c = closure('2026-11-04T04:00:00Z', '2026-11-06T04:00:00Z')
    expect(status('2026-11-02T21:30:00Z', [c]).text).toBe('Closed now · opens Friday at 9 AM')
  })
  it('an empty label gives plain text', () => {
    const c = closure('2026-11-02T17:00:00Z', '2026-11-02T19:00:00Z', '')
    expect(status('2026-11-02T17:30:00Z', [c]).text).toBe('Closed today')
  })
  it('finds nothing within 14 days', () => {
    const none = Array.from({ length: 7 }, (_, weekday) => ({ weekday, intervals: [] }))
    expect(openStatus({ hours: none, closures: [], timezone: tz }, at('2026-11-02T14:42:00Z')).text).toBe('Closed now')
  })
  it('uses the API timezone, not the device one', () => {
    const pos = status('2026-11-02T14:42:00Z')
    const tokyo = status('2026-11-02T14:42:00Z', [], 'Asia/Tokyo')
    expect(tokyo).not.toEqual(pos)
  })
})

describe('salon time helpers', () => {
  it('lists weekdays from Sunday', () => {
    expect(WEEKDAYS[0]).toBe('Sunday')
    expect(WEEKDAYS[6]).toBe('Saturday')
  })
  it('gives the salon-local day', () => {
    expect(salonToday(at('2026-11-03T02:00:00Z'), tz)).toEqual({ weekday: 1, date: '2026-11-02' })
  })
  it('formats clocks and intervals', () => {
    expect(formatClock('17:00')).toBe('5 PM')
    expect(formatClock('09:30')).toBe('9:30 AM')
    expect(formatClock('12:00')).toBe('12 PM')
    expect(formatInterval({ start: '09:00', end: '17:00' })).toBe('9 AM – 5 PM')
  })
  it('formats durations', () => {
    expect(formatDuration(45)).toBe('45 minutes')
    expect(formatDuration(60)).toBe('1 hour')
    expect(formatDuration(90)).toBe('1 hour 30 minutes')
    expect(formatDuration(120)).toBe('2 hours')
    expect(formatDuration(180)).toBe('3 hours')
  })
})

import { formatLongDate, formatWindowOpens } from '../../src/lib/salonTime.js'
import { longDateCases, windowCases, TZ } from './salonDates.cases.js'

describe('salon dates (F3)', () => {
  it.each(longDateCases)('formatLongDate(%s) = %s', (iso, text) => {
    expect(formatLongDate(iso, TZ)).toBe(text)
  })
  it.each(windowCases)('formatWindowOpens(%s) = %s', (iso, text) => {
    expect(formatWindowOpens(iso, TZ)).toBe(text)
  })
})

// Small fixes (2026-12-07): the footer's lines from GET /salon's week (FE-HRS-FOOT-01)
describe('summarizeHours (FE-HRS-FOOT-01)', () => {
  const week = (open, intervals = [{ start: '09:00', end: '17:00' }]) =>
    [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, intervals: open.includes(weekday) ? intervals : [] }))

  it('01a: the real week reads like the fixed text', () => {
    expect(summarizeHours(week([1, 3, 4, 5, 6]))).toEqual(['Monday and Wednesday to Saturday, 9 AM to 5 PM', 'Closed Tuesday and Sunday'])
  })
  it('01b: the test week (closed Friday, open Tuesday)', () => {
    expect(summarizeHours(week([1, 2, 3, 4, 6]))).toEqual(['Monday to Thursday and Saturday, 9 AM to 5 PM', 'Closed Friday and Sunday'])
  })
  it('01c: days with different hours get a line each, in week order', () => {
    const w = week([1, 3, 4, 5, 6])
    w[6] = { weekday: 6, intervals: [{ start: '08:00', end: '14:30' }] }
    expect(summarizeHours(w)).toEqual(['Monday and Wednesday to Friday, 9 AM to 5 PM', 'Saturday, 8 AM to 2:30 PM', 'Closed Tuesday and Sunday'])
  })
  it('01d: a break lists both times; two adjacent days are listed, not ranged', () => {
    expect(summarizeHours(week([1, 2], [{ start: '09:00', end: '12:00' }, { start: '13:00', end: '17:00' }]))[0]).toBe(
      'Monday and Tuesday, 9 AM to 12 PM and 1 PM to 5 PM',
    )
  })
  it('01e: 24:00 reads midnight; every day open has no closed line; none open reads closed', () => {
    expect(summarizeHours(week([0, 1, 2, 3, 4, 5, 6], [{ start: '18:00', end: '24:00' }]))).toEqual(['Monday to Sunday, 6 PM to midnight'])
    expect(summarizeHours(week([]))).toEqual(['Closed every day'])
  })
})
