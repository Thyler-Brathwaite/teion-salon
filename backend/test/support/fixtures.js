// Default fixtures from 08 §0. Expected values in tests are hand-written literals;
// these helpers only build inputs.

export const ZONE = 'America/Port_of_Spain';
export const NY = 'America/New_York';

// Trinidad & Tobago is a fixed UTC−4 with no DST, so a literal offset is a safe
// way to build test inputs without going through the code under test.
export const tt = (localDateTime) => new Date(`${localDateTime}:00-04:00`);

export const T0 = tt('2026-11-02T08:00'); // Mon 08:00 salon time = 2026-11-02T12:00:00Z
export const HOUR = 3_600_000;
export const MINUTE = 60_000;

export const SETTINGS = {
  timezone: ZONE,
  slotGranularityMinutes: 15,
  startIncrementMinutes: 30,
  minNoticeMinutes: 720,
  horizonMonths: 3,
  maxUpcomingPerClient: 3,
  cancellationPolicy: { afterBookingHours: 48, beforeAppointmentHours: 48, lateBehavior: 'block' },
};

const open = (weekday, intervals) => ({ weekday, intervals, effectiveFrom: null });
const NINE_TO_FIVE = [{ start: '09:00', end: '17:00' }];

// weekday 0 = Sunday … 6 = Saturday
export const HOURS = [
  open(0, []),
  open(1, NINE_TO_FIVE),
  open(2, []),
  open(3, NINE_TO_FIVE),
  open(4, NINE_TO_FIVE),
  open(5, NINE_TO_FIVE),
  open(6, NINE_TO_FIVE),
];

// HRS-BRK: Wednesday has a 12:00–13:00 break
export const HRS_BRK = HOURS.map((day) =>
  day.weekday === 3
    ? open(3, [
        { start: '09:00', end: '12:00' },
        { start: '13:00', end: '17:00' },
      ])
    : day,
);

const service = (id, durationMinutes, bufferAfterMinutes, extra = {}) => ({
  _id: id,
  name: id,
  durationMinutes,
  bufferAfterMinutes,
  active: true,
  archivedAt: null,
  ...extra,
});

export const STY = service('STY', 60, 15);
export const WIG = service('WIG', 120, 15);
export const MKO = service('MKO', 180, 15);
export const Z60 = service('Z60', 60, 0);
export const ARC = service('ARC', 60, 15, { active: false, archivedAt: new Date('2026-10-01T00:00:00Z') });

export const WED = '2026-11-04';
export const FRI = '2026-11-20';
