import { describe, it, expect, beforeAll } from 'vitest'
import { longDateCases, windowCases, TZ } from './salonDates.cases.js'

// The device is in another zone: the dates still read in Trinidad time (Review Focus 5)
let mod
beforeAll(async () => {
  process.env.TZ = 'Asia/Tokyo'
  mod = await import('../../src/lib/salonTime.js')
})

describe('salon dates on a device in Tokyo', () => {
  it('the device zone really is Tokyo', () => {
    expect(new Date('2026-10-30T14:00:00Z').getHours()).toBe(23)
  })
  it.each(longDateCases)('formatLongDate(%s) = %s', (iso, text) => {
    expect(mod.formatLongDate(iso, TZ)).toBe(text)
  })
  it.each(windowCases)('formatWindowOpens(%s) = %s', (iso, text) => {
    expect(mod.formatWindowOpens(iso, TZ)).toBe(text)
  })
})
