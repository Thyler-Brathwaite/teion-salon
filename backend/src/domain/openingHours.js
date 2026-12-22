import { toInstant, weekdayOf } from './time.js';

const NINE_TO_FIVE = [{ start: '09:00', end: '17:00' }];
const day = (weekday, intervals) => ({ weekday, intervals, effectiveFrom: null });

// Seed from frontend/src/components/OpeningHours.jsx. weekday 0 = Sunday … 6 = Saturday.
export const DEFAULT_WEEKLY_HOURS = [
  day(0, []),
  day(1, NINE_TO_FIVE),
  day(2, []),
  day(3, NINE_TO_FIVE),
  day(4, NINE_TO_FIVE),
  day(5, NINE_TO_FIVE),
  day(6, NINE_TO_FIVE),
];

// The weekday's template with the latest effectiveFrom on or before the date
// (null = always in effect).
function templateOn(weekday, salonDate, weeklyHours) {
  return weeklyHours
    .filter((d) => d.weekday === weekday && (d.effectiveFrom ?? '') <= salonDate)
    .sort((a, b) => (a.effectiveFrom ?? '').localeCompare(b.effectiveFrom ?? ''))
    .at(-1);
}

// The date's opening intervals as UTC instants. Empty = closed.
export function openingIntervals(salonDate, weeklyHours, zone) {
  const template = templateOn(weekdayOf(salonDate), salonDate, weeklyHours);
  if (!template) return [];
  return template.intervals.map(({ start, end }) => ({
    startAt: toInstant(salonDate, start, zone),
    endAt: toInstant(salonDate, end, zone),
  }));
}

// Every weekday's template in effect on salonDate, as local HH:mm intervals,
// Sunday (0) to Saturday (6). Used by GET /salon.
export function weeklyHoursOn(salonDate, weeklyHours) {
  return [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
    weekday,
    intervals: (templateOn(weekday, salonDate, weeklyHours)?.intervals ?? []).map(({ start, end }) => ({ start, end })),
  }));
}
