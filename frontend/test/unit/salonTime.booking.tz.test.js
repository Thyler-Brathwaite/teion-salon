import { describe, it, expect, beforeAll } from 'vitest'
import { TZ, localDateCases, rangeCases, salonDateCases, shortDateTimeCases } from './salonDates.cases.js'

// The device is in Tokyo: booking times still read in Trinidad time (FE-SUM-02, FE-TZ-02, FE-CAL-11)
let mod
beforeAll(async () => {
  process.env.TZ = 'Asia/Tokyo'
  mod = await import('../../src/lib/salonTime.js')
})

describe('booking times on a device in Tokyo', () => {
  it('the device zone really is Tokyo', () => {
    expect(new Date('2026-10-30T14:00:00Z').getHours()).toBe(23)
  })
  it.each(rangeCases)('range %s + %i', (iso, min, text) => expect(mod.formatTimeRange(iso, min, TZ)).toBe(text))
  it.each(salonDateCases)('salon date %s', (iso, date) => expect(mod.salonDateOf(iso, TZ)).toBe(date))
  it.each(localDateCases)('local date %s', (date, long, short) => {
    expect(mod.formatDayLong(date)).toBe(long)
    expect(mod.formatDayShort(date)).toBe(short)
  })
  it.each(shortDateTimeCases)('short %s', (iso, text) => expect(mod.formatShortDateTime(iso, TZ)).toBe(text))
})
