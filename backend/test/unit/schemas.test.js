import { describe, it, expect } from 'vitest';
import { Phone, LocalDate, Limit, Cursor, Search } from '../../src/routes/schemas.js';

describe('shared schemas', () => {
  it('Phone normalizes Trinidad numbers to E.164', () => {
    for (const input of ['868-752-3174', '(868) 752-3174', '7523174', '+18687523174', '1 868 752 3174', '868.752.3174']) {
      expect(Phone.parse(input), input).toBe('+18687523174');
    }
    expect(Phone.parse('+44 20 7946 0958')).toBe('+442079460958');
  });

  it('Phone rejects other input', () => {
    for (const input of ['12345', 'abc', '', '+1234567', '123456789']) {
      expect(Phone.safeParse(input).success, input).toBe(false);
    }
  });

  it('LocalDate needs a real calendar date', () => {
    expect(LocalDate.parse('2026-02-28')).toBe('2026-02-28');
    for (const input of ['2026-13-01', '2026-02-30', '2026-2-3', 'tomorrow']) {
      expect(LocalDate.safeParse(input).success, input).toBe(false);
    }
  });

  it('Limit defaults to 20 and rejects 0 and 101', () => {
    expect(Limit.parse(undefined)).toBe(20);
    expect(Limit.parse('100')).toBe(100);
    expect(Limit.safeParse('101').success).toBe(false);
    expect(Limit.safeParse('0').success).toBe(false);
  });

  it('Cursor and Search are bounded strings', () => {
    expect(Cursor.safeParse('a'.repeat(512)).success).toBe(true);
    expect(Cursor.safeParse('a'.repeat(513)).success).toBe(false);
    expect(Search.parse('  ann ')).toBe('ann');
    expect(Search.safeParse('a'.repeat(51)).success).toBe(false);
  });
});
