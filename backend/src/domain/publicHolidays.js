// The public holidays of Trinidad and Tobago that fall on the same date every year (01 §3.50). The ones that
// move (Good Friday, Easter Monday, Corpus Christi, Eid, Divali, a Sunday holiday's Monday) are Teion's own
// closures. Dates are salon dates, 'YYYY-MM-DD'.
export const FIXED_HOLIDAYS = Object.freeze([
  { monthDay: '01-01', name: "New Year's Day" },
  { monthDay: '03-30', name: 'Spiritual Baptist Liberation Day' },
  { monthDay: '05-30', name: 'Indian Arrival Day' },
  { monthDay: '06-19', name: 'Labour Day' },
  { monthDay: '08-01', name: 'Emancipation Day' },
  { monthDay: '08-31', name: 'Independence Day' },
  { monthDay: '09-24', name: 'Republic Day' },
  { monthDay: '12-25', name: 'Christmas Day' },
  { monthDay: '12-26', name: 'Boxing Day' },
]);

// The fixed holidays from `from` to `to`, both included, oldest first
export function fixedHolidaysBetween(from, to) {
  const out = [];
  for (let year = Number(from.slice(0, 4)); year <= Number(to.slice(0, 4)); year += 1) {
    for (const { monthDay, name } of FIXED_HOLIDAYS) {
      const date = `${year}-${monthDay}`;
      if (date >= from && date <= to) out.push({ date, name });
    }
  }
  return out;
}

export function fixedHolidayOn(date) {
  const found = FIXED_HOLIDAYS.find((h) => h.monthDay === date.slice(5));
  return found ? { date, name: found.name } : null;
}
