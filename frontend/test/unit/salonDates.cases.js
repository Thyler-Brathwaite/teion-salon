// Shared by salonTime.test.js and salonTime.tz.test.js (Review Focus 5)
export const TZ = 'America/Port_of_Spain'
export const longDateCases = [
  ['2026-10-30T14:00:00Z', 'Friday 30 October'],
  ['2026-10-31T02:00:00Z', 'Friday 30 October'], // still the 30th in Trinidad
]
export const windowCases = [
  ['2026-11-09T13:00:00Z', 'Monday 9 November at 9 AM'],
  ['2026-11-09T13:30:00Z', 'Monday 9 November at 9:30 AM'],
]

// F4: booking times (FE-SUM-02, FE-TZ-02, FE-CAL-11), shared with the Tokyo file
export const rangeCases = [
  ['2026-11-04T14:30:00Z', 120, '10:30 AM – 12:30 PM'],
  ['2026-11-12T15:00:00Z', 60, '11:00 AM – 12:00 PM'],
  ['2026-11-04T15:30:00Z', 30, '11:30 AM – 12:00 PM'],
]
export const salonDateCases = [['2026-11-02T03:30:00Z', '2026-11-01']]
export const localDateCases = [['2026-11-04', 'Wednesday 4 November', 'Wed 4 Nov']]
export const shortDateTimeCases = [['2026-11-04T12:00:00Z', 'Wed 4 Nov, 8:00 AM']]
