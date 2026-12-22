// Salon-time words for the admin, from the server's instants and its IANA zone (never the device's).
import { useEffect, useState } from 'react'
import { formatClock, formatDayShort, isRealDate, localTimeOf, salonDateOf } from '../../lib/salonTime.js'

export const TZ_FALLBACK = 'America/Port_of_Spain'

export const clock = (iso, tz = TZ_FALLBACK) => formatClock(localTimeOf(iso, tz), { minutes: true }) // '1:30 PM'
export const range = (startAt, endAt, tz = TZ_FALLBACK) => `${clock(startAt, tz)} – ${clock(endAt, tz)}`
export const shortName = (c) => (c ? `${c.firstName} ${c.lastName ? `${c.lastName[0]}.` : ''}`.trim() : '')
export const fullName = (c) => (c ? `${c.firstName} ${c.lastName}`.trim() : '')

export function addDays(date, n) {
  const [y, mo, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1, d + n)).toISOString().slice(0, 10)
}

// 'Mon 2 Nov, 2:00 PM'
export const dayAndTime = (iso, tz = TZ_FALLBACK) => `${formatDayShort(salonDateOf(iso, tz))}, ${clock(iso, tz)}`

// 'Starts in 25 min' / 'Starts in 3 h' / 'Starts in 1 h 15 min' (display only, from the device clock)
export function startsIn(iso, now) {
  const minutes = Math.max(0, Math.ceil((Date.parse(iso) - now) / 60_000))
  if (minutes < 60) return `Starts in ${minutes} min`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return `Starts in ${h} h${m ? ` ${m} min` : ''}`
}

// The device clock, re-read every `every` ms (for "starts in" and "updated … ago"; it asks the server nothing)
export function useNow(every = 60_000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), every)
    return () => clearInterval(id)
  }, [every])
  return now
}

// The salon-local days a preset names (FE-ADM-05): this week runs Monday to Sunday
export function presetRange(preset, today, custom = {}) {
  if (preset === 'today') return { from: today, to: today }
  if (preset === 'next7') return { from: today, to: addDays(today, 6) }
  if (preset === 'week') {
    const weekday = new Date(`${today}T12:00:00Z`).getUTCDay()
    const monday = addDays(today, -((weekday + 6) % 7))
    return { from: monday, to: addDays(monday, 6) }
  }
  if (preset === 'custom' && isRealDate(custom.from) && isRealDate(custom.to) && custom.from <= custom.to) return { from: custom.from, to: custom.to }
  return {}
}
