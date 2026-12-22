// Times and days on the Schedule page (F7c part 1). Salon-local always: instants come from zonedInstant, never
// from the device's zone.
import { formatDayShort, localTimeOf, salonDateOf, zonedInstant } from '../../lib/salonTime.js'
import { addDays, dayAndTime, range } from './adminTime.js'

export const minutesOf = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))
export const hhmmOf = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
// 6:00 AM to 10:00 PM in 15-minute steps (F7C1-D), the admin day view's range
export const TIMES = Array.from({ length: 65 }, (_, i) => hhmmOf(6 * 60 + i * 15))

// The ISO instant of a salon day and wall-clock time
export const salonIso = (date, hhmm, tz) => new Date(zonedInstant(date, hhmm, tz)).toISOString()

// Today's salon date
export const salonTodayOf = (tz) => salonDateOf(new Date().toISOString(), tz)

// A span of time as the owner reads it: { days: 'Thu 12 Nov' | 'Thu 12 Nov – Fri 13 Nov', when: 'All day' |
// '3:30 PM – 5:00 PM' }, or for a part-day span over midnight both ends in full
export function spanOf(startAt, endAt, tz, allDay) {
  const first = salonDateOf(startAt, tz)
  const last = salonDateOf(new Date(Date.parse(endAt) - 1).toISOString(), tz)
  const whole = localTimeOf(startAt, tz) === '00:00' && localTimeOf(endAt, tz) === '00:00'
  if (whole) return { first, last, days: first === last ? formatDayShort(first) : `${formatDayShort(first)} – ${formatDayShort(last)}`, when: allDay }
  if (first === last) return { first, last, days: formatDayShort(first), when: range(startAt, endAt, tz) }
  return { first, last, days: `${dayAndTime(startAt, tz)} – ${dayAndTime(endAt, tz)}`, when: null }
}

// Whole salon days [first, last] as instants: 00:00 of the first to 00:00 after the last
export const wholeDays = (first, last, tz) => ({ startAt: salonIso(first, '00:00', tz), endAt: salonIso(addDays(last, 1), '00:00', tz) })
