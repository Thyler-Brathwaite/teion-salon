// F7a Task 3: the chair strip's blocks from the day's data (F7A-E). Pure; times are salon-local.
import { describe, expect, it } from 'vitest'
import { chairBlocks } from '../../src/features/admin/chairBlocks.js'
import { ADMIN_NOW, APPTS, TODAY, TOMORROW, TZ, at, closureFixture, holdFixture, openingHoursFixture } from '../support/fixtures/admin.js'

const hours = openingHoursFixture().days
const local = (iso) => new Date(Date.parse(iso) - 4 * 3_600_000).toISOString().slice(11, 16)
const shape = (result) => result.blocks.map((b) => `${b.kind} ${local(b.startAt)}-${local(b.endAt)}`)
const base = { hours, holds: [], closures: [], appointments: [], now: ADMIN_NOW, timezone: TZ }

describe('chairBlocks', () => {
  it('the fixture day: appointments, buffers and the free gaps left after now', () => {
    const result = chairBlocks({ ...base, date: TODAY, appointments: [APPTS.shani(), APPTS.ria()] })
    expect(local(result.span.startAt)).toBe('09:00')
    expect(local(result.span.endAt)).toBe('17:00')
    expect(result.closedDay).toBe(false)
    expect(shape(result)).toEqual([
      'appointment 09:00-11:00',
      'buffer 11:00-11:15',
      'free 11:15-13:30',
      'appointment 13:30-15:30',
      'buffer 15:30-15:45',
      'free 15:45-17:00',
    ])
    expect(result.blocks[0].ref.id).toBe('appt-shani')
  })

  it('tomorrow: a hold, a closure and a 15-minute gap between them', () => {
    const result = chairBlocks({ ...base, date: TOMORROW, appointments: [APPTS.keishaTomorrow()], holds: [holdFixture()], closures: [closureFixture()] })
    expect(shape(result)).toEqual([
      'free 09:00-10:00',
      'appointment 10:00-10:45',
      'buffer 10:45-11:00',
      'free 11:00-14:00',
      'hold 14:00-15:15',
      'free 15:15-15:30',
      'closure 15:30-17:00',
    ])
  })

  it('a break in the day splits the free time', () => {
    const withBreak = hours.map((d) => (d.weekday === 4 ? { weekday: 4, intervals: [{ start: '09:00', end: '12:00' }, { start: '13:00', end: '17:00' }] } : d))
    const result = chairBlocks({ ...base, hours: withBreak, date: TOMORROW })
    expect(shape(result)).toEqual(['free 09:00-12:00', 'free 13:00-17:00'])
  })

  it('a closed day: 9 to 5, all closed, nothing free', () => {
    const result = chairBlocks({ ...base, date: '2026-11-03' })
    expect(result.closedDay).toBe(true)
    expect(local(result.span.startAt)).toBe('09:00')
    expect(local(result.span.endAt)).toBe('17:00')
    expect(shape(result)).toEqual(['closure 09:00-17:00'])
  })

  it('an expired or released hold blocks nothing', () => {
    const expired = holdFixture({ expiresAt: '2026-11-04T14:00:00.000Z' })
    const released = holdFixture({ id: 'hold-2', status: 'released' })
    const result = chairBlocks({ ...base, date: TOMORROW, holds: [expired, released] })
    expect(shape(result)).toEqual(['free 09:00-17:00'])
  })

  it('holds and appointments on other days are left out', () => {
    const result = chairBlocks({ ...base, date: TODAY, appointments: [APPTS.keishaTomorrow()], holds: [holdFixture()], closures: [closureFixture()] })
    expect(shape(result)).toEqual(['free 10:30-17:00'])
  })

  it('a hold overlapping a closure: both drawn, free time stops at the first', () => {
    const hold = holdFixture({ startAt: at(TOMORROW, '15:00'), blockEndAt: at(TOMORROW, '16:15') })
    const result = chairBlocks({ ...base, date: TOMORROW, holds: [hold], closures: [closureFixture()] })
    expect(shape(result)).toEqual(['free 09:00-15:00', 'hold 15:00-16:15', 'closure 15:30-17:00'])
  })

  it('free time before now is cut, and a gap under 15 minutes is dropped', () => {
    const now = new Date(at(TODAY, '16:50'))
    const result = chairBlocks({ ...base, date: TODAY, now })
    expect(shape(result)).toEqual([])
    const at1030 = chairBlocks({ ...base, date: TODAY })
    expect(shape(at1030)).toEqual(['free 10:30-17:00'])
  })

  it('cancelled appointments are left out; an appointment outside the hours widens the span', () => {
    const late = { ...APPTS.ria(), id: 'late', startAt: at(TOMORROW, '17:00'), endAt: at(TOMORROW, '18:00'), blockEndAt: at(TOMORROW, '18:15') }
    const cancelled = { ...APPTS.keishaTomorrow(), status: 'cancelled' }
    const result = chairBlocks({ ...base, date: TOMORROW, appointments: [late, cancelled] })
    expect(local(result.span.endAt)).toBe('18:15')
    expect(shape(result)).toEqual(['free 09:00-17:00', 'appointment 17:00-18:00', 'buffer 18:00-18:15'])
  })
})
