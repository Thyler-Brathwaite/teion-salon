// Review Focus 1: a hand-edited, old or shared URL never crashes the flow or sends a junk startAt.
import { describe, expect, it } from 'vitest'
import { parseSelection, stepFor, stepUrl } from '../../src/features/booking/selection.js'

const ctx = { today: '2026-11-02', lastDay: '2027-02-02', timezone: 'America/Port_of_Spain' }
const parse = (qs) => parseSelection(new URLSearchParams(qs), ctx)
const TIME = '2026-11-12T15:00:00.000Z'

describe('parseSelection', () => {
  it('keeps a valid selection', () => {
    expect(parse(`service=a&date=2026-11-12&time=${TIME}&step=check`)).toEqual({
      serviceId: 'a',
      date: '2026-11-12',
      time: TIME,
      check: true,
      group: null,
      about: null,
      forId: null,
      multi: false,
    })
  })
  it.each(['2026-13-45', '2026-02-30', '2026-11-01', '2027-02-03', 'tomorrow'])('drops the date %s and the time', (date) => {
    expect(parse(`service=a&date=${date}&time=${TIME}`)).toMatchObject({ date: null, time: null, check: false })
  })
  it('accepts today and the last day', () => {
    expect(parse('service=a&date=2026-11-02').date).toBe('2026-11-02')
    expect(parse('service=a&date=2027-02-02').date).toBe('2027-02-02')
  })
  it('drops a time that is not an instant', () => {
    expect(parse('service=a&date=2026-11-12&time=nonsense').time).toBeNull()
  })
  it.each(['2026-11-12T15:00', '2026-11-12T15:00:00', 'November 12, 2026 11:00', '2026-11-12'])(
    'drops a time with no offset, which the device zone would read: %s (final review)',
    (time) => {
      expect(parse(`service=a&date=2026-11-12&time=${encodeURIComponent(time)}`).time).toBeNull()
    },
  )
  it('keeps an offset other than Z', () => {
    expect(parse(`service=a&date=2026-11-12&time=${encodeURIComponent('2026-11-12T15:00:00+00:00')}`).time).toBe(
      '2026-11-12T15:00:00+00:00',
    )
  })
  it('drops a time on another salon date', () => {
    expect(parse('service=a&date=2026-11-12&time=2026-11-13T15:00:00Z').time).toBeNull()
  })
  it('drops a date and time without a service', () => {
    expect(parse(`date=2026-11-12&time=${TIME}`)).toEqual({ serviceId: null, date: null, time: null, check: false, group: null, about: null, forId: null, multi: false })
  })
  it('keeps a known group only without a service (pricing part 1, P1-K)', () => {
    expect(parse('group=extensions').group).toBe('extensions')
    expect(parse('group=other').group).toBe('other')
    expect(parse('group=balayage').group).toBeNull()
    expect(parse('group=colour&service=a').group).toBeNull()
  })
  it('keeps where a consultation started, and the step URLs carry it (P1-K)', () => {
    const sel = parse('service=c&about=colour&for=svc-balayage&multi=1')
    expect(sel).toMatchObject({ about: 'colour', forId: 'svc-balayage', multi: true })
    expect(parse('service=c&about=balayage&for=x')).toMatchObject({ about: null, forId: null })
    expect(parse('about=colour').about).toBeNull()
  })
  it('ignores step=check without a time', () => {
    expect(parse('service=a&date=2026-11-12&step=check').check).toBe(false)
  })
})

describe('stepFor', () => {
  const sel = (o) => ({ serviceId: null, date: null, time: null, check: false, ...o })
  it.each([
    [{}, 'service', 'service'],
    [{ serviceId: 'a' }, 'day', 'day'],
    [{ serviceId: 'a', date: 'd' }, 'time', 'day'],
    [{ serviceId: 'a', date: 'd', time: 't' }, 'time', 'day'],
    [{ serviceId: 'a', date: 'd', time: 't', check: true }, 'check', 'day'],
  ])('%o → phone %s, wide %s', (o, phone, wide) => {
    expect(stepFor(sel(o), false)).toBe(phone)
    expect(stepFor(sel(o), true)).toBe(wide)
  })
})

describe('stepUrl (F4-C)', () => {
  const sel = { serviceId: 'a', date: '2026-11-12', time: TIME, check: true }
  it('Time keeps all three and drops step', () => {
    expect(stepUrl(sel, 'time')).toBe(`/book?service=a&date=2026-11-12&time=${encodeURIComponent(TIME)}`)
  })
  it('Day keeps only the service (a date would mean the Time step)', () => expect(stepUrl(sel, 'day')).toBe('/book?service=a'))
  it('Service is /book', () => expect(stepUrl(sel, 'service')).toBe('/book'))
  it('Check adds step=check', () => expect(stepUrl(sel, 'check')).toMatch(/&step=check$/))
})
