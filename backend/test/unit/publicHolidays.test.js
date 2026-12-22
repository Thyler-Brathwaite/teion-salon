import { describe, it, expect } from 'vitest';
import { FIXED_HOLIDAYS, fixedHolidayOn, fixedHolidaysBetween } from '../../src/domain/publicHolidays.js';

// HOL-01: the fixed-date public holidays of Trinidad and Tobago (public holidays design, 01 §3.50)
describe('HOL-01: the fixed public holidays', () => {
  it('HOL-01a: the nine dates and names, in calendar order', () => {
    expect(FIXED_HOLIDAYS).toEqual([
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
  });

  it('HOL-01b: across the new year', () => {
    expect(fixedHolidaysBetween('2026-12-20', '2027-01-05')).toEqual([
      { date: '2026-12-25', name: 'Christmas Day' },
      { date: '2026-12-26', name: 'Boxing Day' },
      { date: '2027-01-01', name: "New Year's Day" },
    ]);
  });

  it('HOL-01c: both ends are included', () => {
    expect(fixedHolidaysBetween('2026-12-26', '2026-12-26')).toEqual([{ date: '2026-12-26', name: 'Boxing Day' }]);
    expect(fixedHolidaysBetween('2026-12-27', '2026-12-31')).toEqual([]);
  });

  it('HOL-01d: one date', () => {
    expect(fixedHolidayOn('2027-03-30')?.name).toBe('Spiritual Baptist Liberation Day');
    expect(fixedHolidayOn('2027-03-26')).toBeNull(); // Good Friday 2027 is Teion's own closure
  });
});
