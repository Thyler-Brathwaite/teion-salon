import { beforeEach, describe, expect, it } from 'vitest'
import { clearIntentKeys } from '../../src/lib/idempotency.js'
import { clearUnknown, findBooked, readUnknown, rememberUnknown } from '../../src/features/booking/unknownOutcome.js'
import { appointmentFixture } from '../support/fixtures/appointments.js'

const record = { serviceId: 'svc-hair-styling', startAt: '2026-11-12T15:00:00Z', intent: 'book:svc-hair-styling:2026-11-12T15:00:00Z:-' }

beforeEach(() => sessionStorage.clear())

describe('the remembered unknown outcome (F5-Q)', () => {
  it('is stored, read back and cleared', () => {
    rememberUnknown(record)
    expect(readUnknown()).toEqual(record)
    clearUnknown()
    expect(readUnknown()).toBeNull()
  })

  it('a malformed stored value reads as nothing', () => {
    sessionStorage.setItem('teion:unknown-booking', '{bad')
    expect(readUnknown()).toBeNull()
    sessionStorage.setItem('teion:unknown-booking', '{"serviceId":1}')
    expect(readUnknown()).toBeNull()
  })

  it('signing out clears it with the keys', () => {
    rememberUnknown(record)
    clearIntentKeys()
    expect(readUnknown()).toBeNull()
  })
})

describe('findBooked', () => {
  it('matches the same service at the same instant, written either way', () => {
    expect(findBooked([appointmentFixture()], record)?.id).toBe('appt-1')
  })

  it('ignores another service, another time or a cancelled one', () => {
    expect(findBooked([appointmentFixture({ service: { id: 'svc-makeup' } })], record)).toBeNull()
    expect(findBooked([appointmentFixture({ startAt: '2026-11-12T16:30:00.000Z' })], record)).toBeNull()
    expect(findBooked([appointmentFixture({ status: 'cancelled' })], record)).toBeNull()
  })
})
