// GET /salon body (04 §9; backend toPublicSalon, test SAL-01). Weekday 0 = Sunday.
const open = [{ start: '09:00', end: '17:00' }]

export function salonFixture(overrides = {}) {
  return {
    name: "Teion's Salon",
    phone: '(868) 752-3174',
    address: { line: 'Goodwill Road', locality: 'Enterprise', country: 'TT', plusCode: 'GJF6+9HQ' },
    timezone: 'America/Port_of_Spain',
    hours: [
      { weekday: 0, intervals: [] },
      { weekday: 1, intervals: open },
      { weekday: 2, intervals: [] },
      { weekday: 3, intervals: open },
      { weekday: 4, intervals: open },
      { weekday: 5, intervals: open },
      { weekday: 6, intervals: open },
    ],
    closures: [], // { startAt, endAt, publicLabel }
    ...overrides,
  }
}
