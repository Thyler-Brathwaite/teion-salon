// Salon-local time from the API's IANA timezone, via Intl only (10 §2). The device zone is never used.
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const WEEKDAY_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }
const formatters = new Map()

function partsFormatter(timezone) {
  let f = formatters.get(timezone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hourCycle: 'h23',
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
    formatters.set(timezone, f)
  }
  return f
}

function localParts(instant, timezone) {
  const out = {}
  for (const p of partsFormatter(timezone).formatToParts(instant)) out[p.type] = p.value
  return {
    weekday: WEEKDAY_INDEX[out.weekday],
    date: `${out.year}-${out.month}-${out.day}`,
    hour: Number(out.hour),
    minute: Number(out.minute),
  }
}

export function salonToday(now, timezone) {
  const { weekday, date } = localParts(now, timezone)
  return { weekday, date }
}

// The instant (epoch ms) at which the wall clock in `timezone` reads `date` + `hhmm`.
export function zonedInstant(date, hhmm, timezone) {
  const [y, mo, d] = date.split('-').map(Number)
  const [h, mi] = hhmm.split(':').map(Number)
  const wall = Date.UTC(y, mo - 1, d, h, mi)
  let guess = wall
  for (let i = 0; i < 2; i += 1) {
    const p = localParts(new Date(guess), timezone)
    const shown = Date.UTC(Number(p.date.slice(0, 4)), Number(p.date.slice(5, 7)) - 1, Number(p.date.slice(8)), p.hour, p.minute)
    guess += wall - shown
  }
  return guess
}

function addDays(date, n) {
  const [y, mo, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1, d + n)).toISOString().slice(0, 10)
}

// '09:00' → '9 AM'; with { minutes: true } → '9:00 AM' (booking times, F4-E).
export function formatClock(hhmm, { minutes = false } = {}) {
  const [h, m] = hhmm.split(':').map(Number)
  const hour = h % 12 === 0 ? 12 : h % 12
  return `${hour}${m || minutes ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`
}

export function formatInterval({ start, end }) {
  return `${formatClock(start)} – ${formatClock(end)}`
}

// "A", "A and B", "A, B and C"
const listOf = (parts) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`)
const MONDAY_FIRST = [1, 2, 3, 4, 5, 6, 0]

// Days in week order as "Monday and Wednesday to Saturday": runs of three or more read "X to Y"
function dayList(weekdays) {
  const at = weekdays.map((w) => MONDAY_FIRST.indexOf(w)).sort((a, b) => a - b)
  const runs = []
  for (const i of at) {
    const run = runs.at(-1)
    if (run && i === run.at(-1) + 1) run.push(i)
    else runs.push([i])
  }
  const name = (i) => WEEKDAYS[MONDAY_FIRST[i]]
  return listOf(runs.flatMap((run) => (run.length >= 3 ? [`${name(run[0])} to ${name(run.at(-1))}`] : run.map(name))))
}

// The footer's lines from GET /salon's week (small fixes, FE-HRS-FOOT-01): days with the same hours share a
// line, in week order; then the closed days.
export function summarizeHours(hours) {
  const clock = (hhmm) => (hhmm === '24:00' ? 'midnight' : formatClock(hhmm))
  const groups = new Map()
  const closed = []
  for (const weekday of MONDAY_FIRST) {
    const intervals = hours.find((h) => h.weekday === weekday)?.intervals ?? []
    if (!intervals.length) {
      closed.push(weekday)
      continue
    }
    const times = intervals.map((i) => `${clock(i.start)} to ${clock(i.end)}`).join(' and ')
    if (!groups.has(times)) groups.set(times, [])
    groups.get(times).push(weekday)
  }
  if (!groups.size) return ['Closed every day']
  const lines = [...groups].map(([times, days]) => `${dayList(days)}, ${times}`)
  if (closed.length) lines.push(`Closed ${dayList(closed)}`)
  return lines
}

function clockAt(ms, timezone) {
  const p = localParts(new Date(ms), timezone)
  return formatClock(`${p.hour}:${p.minute}`)
}

export function formatDuration(minutes) {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  const parts = []
  if (h) parts.push(`${h} ${h === 1 ? 'hour' : 'hours'}`)
  if (m) parts.push(`${m} ${m === 1 ? 'minute' : 'minutes'}`)
  return parts.join(' ')
}

// A service's time (P1-D): one length, or a range when the shortest is shorter. "2–3 hours" when
// both are whole hours, otherwise "45 minutes to 1 hour 30 minutes".
export function formatDurationRange(shortest, longest) {
  if (!shortest || shortest >= longest) return formatDuration(longest)
  if (shortest % 60 === 0 && longest % 60 === 0) return `${shortest / 60}\u2013${longest / 60} hours`
  return `${formatDuration(shortest)} to ${formatDuration(longest)}`
}

// Open intervals of one day with every closure cut out, as sorted [start, end) in epoch ms.
function daySegments(date, intervals, cuts, timezone) {
  let segs = intervals.map((i) => [zonedInstant(date, i.start, timezone), zonedInstant(date, i.end, timezone)])
  for (const c of cuts) {
    segs = segs.flatMap(([s, e]) => {
      if (c.end <= s || c.start >= e) return [[s, e]]
      const kept = []
      if (c.start > s) kept.push([s, c.start])
      if (c.end < e) kept.push([c.end, e])
      return kept
    })
  }
  return segs.sort((a, b) => a[0] - b[0])
}

export function openStatus({ hours, closures = [], timezone }, now) {
  const t = now.getTime()
  const cuts = closures.map((c) => ({ start: Date.parse(c.startAt), end: Date.parse(c.endAt), label: c.publicLabel ?? '' }))

  const covering = cuts.find((c) => c.start <= t && t < c.end)
  if (covering) {
    return { state: 'closed-today', text: covering.label ? `Closed today · ${covering.label}` : 'Closed today' }
  }

  const today = salonToday(now, timezone)
  const openToday = (hours.find((h) => h.weekday === today.weekday)?.intervals ?? []).length > 0
  for (let i = 0; i <= 14; i += 1) {
    const date = addDays(today.date, i)
    const weekday = (today.weekday + i) % 7
    const intervals = hours.find((h) => h.weekday === weekday)?.intervals ?? []
    for (const [s, e] of daySegments(date, intervals, cuts, timezone)) {
      if (e <= t) continue
      if (s <= t) return { state: 'open', text: `Open now · until ${clockAt(e, timezone)}` }
      const when = i === 0 ? 'today' : i === 1 && openToday ? 'tomorrow' : WEEKDAYS[weekday]
      return { state: 'closed', text: `Closed now · opens ${when} at ${clockAt(s, timezone)}` }
    }
  }
  return { state: 'closed', text: 'Closed now' }
}

const longDateFormatters = new Map()

// "Friday 30 October", in the salon's zone (never the device's).
export function formatLongDate(iso, timezone) {
  let f = longDateFormatters.get(timezone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, weekday: 'long', day: 'numeric', month: 'long' })
    longDateFormatters.set(timezone, f)
  }
  const p = {}
  for (const part of f.formatToParts(new Date(iso))) p[part.type] = part.value
  return `${p.weekday} ${p.day} ${p.month}`
}

// "Monday 9 November at 9 AM" / "… at 9:30 AM" (12 §5, F3-F).
export function formatWindowOpens(iso, timezone) {
  const ms = new Date(iso).getTime()
  return `${formatLongDate(iso, timezone)} at ${clockAt(ms, timezone)}`
}

// ---- Booking (F4) ----
const pad = (n) => String(n).padStart(2, '0')

// The salon-local date and clock of an instant.
export function salonDateOf(iso, timezone) {
  return localParts(new Date(iso), timezone).date
}

export function localTimeOf(iso, timezone) {
  const p = localParts(new Date(iso), timezone)
  return `${pad(p.hour)}:${pad(p.minute)}`
}

// A LocalDate ('YYYY-MM-DD') is a calendar day, not an instant: it is formatted in UTC so no zone can shift it.
const dayFormatters = {
  long: new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }),
  short: new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }),
}

function formatDay(date, style) {
  const [y, mo, d] = date.split('-').map(Number)
  const p = {}
  for (const part of dayFormatters[style].formatToParts(new Date(Date.UTC(y, mo - 1, d)))) p[part.type] = part.value
  return `${p.weekday} ${p.day} ${p.month}`
}

export const formatDayLong = (date) => formatDay(date, 'long') // 'Wednesday 4 November'
export const formatDayShort = (date) => formatDay(date, 'short') // 'Wed 4 Nov'

// '10:30 AM – 12:30 PM': start plus the service's length, in salon time (a hint before booking).
export function formatTimeRange(startAt, durationMinutes, timezone) {
  const start = Date.parse(startAt)
  const clock = (ms) => formatClock(localTimeOf(new Date(ms).toISOString(), timezone), { minutes: true })
  return `${clock(start)} – ${clock(start + durationMinutes * 60_000)}`
}

// 'Wed 4 Nov, 8:00 AM'
export function formatShortDateTime(iso, timezone) {
  return `${formatDayShort(salonDateOf(iso, timezone))}, ${formatClock(localTimeOf(iso, timezone), { minutes: true })}`
}

// The freshness stamp: '10:42 AM'
export function formatUpdated(epochMs, timezone) {
  return formatClock(localTimeOf(new Date(epochMs).toISOString(), timezone), { minutes: true })
}

// The same calendar day `months` later, clamped to the month's end (Luxon's plus({ months }), as the backend).
export function addMonthsClamped(date, months) {
  const [y, mo, d] = date.split('-').map(Number)
  const first = new Date(Date.UTC(y, mo - 1 + months, 1))
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  return `${first.getUTCFullYear()}-${pad(first.getUTCMonth() + 1)}-${pad(Math.min(d, last))}`
}

// The last bookable salon date: the backend's horizonEnd minus one day (04 §3 rule 8).
export const horizonLastDay = (today, months = 3) => addMonthsClamped(today, months)

// ---- Account (F5) ----
const LOCAL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

// A real calendar day as 'YYYY-MM-DD' (no 2026-02-30), for dates read from a URL or an input.
export function isRealDate(value) {
  const m = LOCAL_DATE.exec(value ?? '')
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const probe = new Date(Date.UTC(y, mo - 1, d))
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === mo - 1 && probe.getUTCDate() === d
}

// The server's removeAt for a standby entry. At salon midnight (the normal case) the day before is
// named, so the client reads the last day they are on the list (F5-M).
export function formatStandbyUntil(removeAtIso, timezone) {
  const date = salonDateOf(removeAtIso, timezone)
  if (localTimeOf(removeAtIso, timezone) === '00:00') return `On the list until the end of ${formatDayShort(addDays(date, -1))}`
  return `On the list until ${formatShortDateTime(removeAtIso, timezone)}`
}

// The days a standby entry can be asked for (F5-N): the server keeps one only while 00:00 on the day
// minus 48 h is still ahead, so the earliest is salon today + 3; the latest is the booking horizon.
export function standbyDateBounds(now, timezone) {
  const { date } = salonToday(now, timezone)
  return { min: addDays(date, 3), max: horizonLastDay(date) }
}
