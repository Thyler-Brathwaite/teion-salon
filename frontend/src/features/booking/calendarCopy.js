// The calendar's words (12 §6, 09 §9.2). State is never shown by colour alone.
export const STATE_WORDS = {
  available: 'open',
  limited: 'few times left',
  full: 'fully booked',
  closed: 'closed',
  past: 'past',
  outside_window: 'not open for booking yet',
}

export const LEGEND = [
  ['open', 'Open'],
  ['limited', 'Few times left'],
  ['full', 'Fully booked'],
  ['closed', 'Closed'],
  ['selected', 'Your choice'],
  ['today', 'Today'],
]

const MONTHS = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'long', year: 'numeric' })
const MONTH_ONLY = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'long' })
const at = (month) => new Date(`${month}-01T12:00:00Z`)

export const formatMonth = (month) => MONTHS.format(at(month)) // 'November 2026'
export const monthName = (month) => MONTH_ONLY.format(at(month)) // 'November'

export const CAL_COPY = {
  checking: (month) => `Checking availability for ${monthName(month)}…`,
  openDays: (month, n) => `${monthName(month)}: ${n} open ${n === 1 ? 'day' : 'days'}`,
  horizon: 'Bookings open up to 3 months ahead.',
  noOpenDays: 'No open days this month.',
  nextMonth: 'Show next month',
  standby: 'Join the standby list',
  confirmed: 'Times are confirmed when you book.',
}

const DAY_PLURALS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays']

// "Closed Tuesdays and Sundays." from GET /salon's hours, Monday first (F4-G). Null when every day opens.
export function closedDaysSentence(hours) {
  const closed = [1, 2, 3, 4, 5, 6, 0].filter((w) => !(hours.find((h) => h.weekday === w)?.intervals ?? []).length)
  if (!closed.length) return null
  const names = closed.map((w) => DAY_PLURALS[w])
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
  return `Closed ${list}.`
}
