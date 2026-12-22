// The chair strip's blocks for one salon day (F7A-E, 09 §11.1). Pure: the server's appointments, holds and
// closures in, the strip's span and blocks out, sorted by start. Free gaps are the opening hours not taken by
// anything, from now on, of 15 minutes or more. A closed day spans 9 to 5 and is all closure.
import { zonedInstant } from '../../lib/salonTime.js'

const G = 15 * 60_000
const iso = (ms) => new Date(ms).toISOString()
const weekdayOf = (date) => new Date(`${date}T12:00:00Z`).getUTCDay()

export function chairBlocks({ date, hours, appointments = [], holds = [], closures = [], now, timezone }) {
  const intervals = (hours.find((d) => d.weekday === weekdayOf(date))?.intervals ?? []).map((i) => [
    zonedInstant(date, i.start, timezone),
    zonedInstant(date, i.end, timezone),
  ])
  const closedDay = intervals.length === 0
  const nowMs = now.getTime()

  // Only what touches this salon day: the holds list is every active hold, on any day
  const dayStart = zonedInstant(date, '00:00', timezone)
  const dayEnd = zonedInstant(date, '23:59', timezone) + 60_000
  const onDay = (s, e) => s < dayEnd && e > dayStart

  const blocks = []
  for (const a of appointments) {
    if (a.status === 'cancelled' || !onDay(Date.parse(a.startAt), Date.parse(a.blockEndAt ?? a.endAt))) continue
    const s = Date.parse(a.startAt)
    const e = Date.parse(a.endAt)
    const b = Date.parse(a.blockEndAt ?? a.endAt)
    blocks.push({ kind: 'appointment', s, e, ref: a })
    if (b > e) blocks.push({ kind: 'buffer', s: e, e: b, ref: a })
  }
  for (const h of holds) {
    if (h.status !== 'active' || Date.parse(h.expiresAt) <= nowMs || !onDay(Date.parse(h.startAt), Date.parse(h.blockEndAt))) continue
    blocks.push({ kind: 'hold', s: Date.parse(h.startAt), e: Date.parse(h.blockEndAt), ref: h })
  }

  let spanStart = closedDay ? zonedInstant(date, '09:00', timezone) : Math.min(...intervals.map(([s]) => s))
  let spanEnd = closedDay ? zonedInstant(date, '17:00', timezone) : Math.max(...intervals.map(([, e]) => e))
  for (const b of blocks) {
    spanStart = Math.min(spanStart, b.s)
    spanEnd = Math.max(spanEnd, b.e)
  }

  if (closedDay) blocks.push({ kind: 'closure', s: spanStart, e: spanEnd, ref: { closedDay: true } })
  for (const c of closures) {
    const s = Math.max(Date.parse(c.startAt), spanStart)
    const e = Math.min(Date.parse(c.endAt), spanEnd)
    if (s < e) blocks.push({ kind: 'closure', s, e, ref: c })
  }

  // Free = the opening hours from now on, minus everything above
  const from = Math.ceil(nowMs / G) * G
  const taken = blocks.map(({ s, e }) => [s, e]).sort((x, y) => x[0] - y[0])
  for (const [os, oe] of intervals) {
    let cursor = Math.max(os, from)
    for (const [ts, te] of taken) {
      if (te <= cursor || ts >= oe) continue
      if (ts - cursor >= G) blocks.push({ kind: 'free', s: cursor, e: ts, ref: null })
      cursor = Math.max(cursor, te)
    }
    if (oe - cursor >= G) blocks.push({ kind: 'free', s: cursor, e: oe, ref: null })
  }

  blocks.sort((x, y) => x.s - y.s || x.e - y.e)
  return {
    span: { startAt: iso(spanStart), endAt: iso(spanEnd) },
    closedDay,
    blocks: blocks.map(({ kind, s, e, ref }) => ({ kind, startAt: iso(s), endAt: iso(e), ref })),
  }
}
