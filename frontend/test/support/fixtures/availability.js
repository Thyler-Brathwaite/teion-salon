// GET /availability/month and /day bodies (04 §2; backend availabilityService), at T0 = Mon 2 Nov 2026.
const TZ = 'America/Port_of_Spain'

// November follows the mockup: 1 past, 2 (today) full, 7 and 14 full, few left on 4, 11, 20, 28,
// Tuesdays and Sundays closed, the rest open.
const NOVEMBER = { 1: 'past', 2: 'full', 4: 'limited', 7: 'full', 11: 'limited', 14: 'full', 20: 'limited', 28: 'limited' }

const daysIn = (month) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

// `states` maps a day number to a state, or is a function (date, weekday) => state.
export function monthFixture(month = '2026-11', states) {
  const days = []
  for (let d = 1; d <= daysIn(month); d += 1) {
    const date = `${month}-${String(d).padStart(2, '0')}`
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay()
    let state
    if (typeof states === 'function') state = states(date, weekday)
    else if (states) state = states[d]
    else if (month === '2026-11') state = NOVEMBER[d]
    state ??= weekday === 0 || weekday === 2 ? 'closed' : 'available'
    days.push({ date, state })
  }
  return { month, timezone: TZ, days }
}

export const DEFAULT_TIMES = ['10:30', '11:00', '11:30', '12:00', '12:30', '13:00', '13:30', '14:00', '14:30', '15:00', '15:30']

// Trinidad has no daylight saving: local = UTC − 4.
export const salonInstant = (date, hhmm) => new Date(`${date}T${hhmm}:00-04:00`).toISOString()

export function dayFixture(date, localTimes = DEFAULT_TIMES) {
  return { date, timezone: TZ, startTimes: localTimes.map((localTime) => ({ startAt: salonInstant(date, localTime), localTime })) }
}
