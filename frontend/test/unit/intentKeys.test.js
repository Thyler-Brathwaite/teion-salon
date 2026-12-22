// F4-I: keys taken at submit time, outside React.
import { describe, expect, it } from 'vitest'
import { hashText, intentKey, settleIntent } from '../../src/lib/idempotency.js'

describe('intentKey / settleIntent', () => {
  it('gives one stored key per intent until settled', () => {
    const a = intentKey('x')
    expect(intentKey('x')).toBe(a)
    expect(sessionStorage.getItem('teion:idem:x')).toBe(a)
    settleIntent('x', null)
    expect(sessionStorage.getItem('teion:idem:x')).toBeNull()
    expect(intentKey('x')).not.toBe(a)
  })
  it('keeps the key when the outcome is unknown', () => {
    for (const error of [{ status: 0 }, { status: 503 }, { status: 409, code: 'REQUEST_IN_PROGRESS' }]) {
      const k = intentKey('y')
      settleIntent('y', error)
      expect(sessionStorage.getItem('teion:idem:y')).toBe(k)
    }
  })
  it('drops it on a deterministic 4xx', () => {
    intentKey('z')
    settleIntent('z', { status: 422, code: 'SLOT_IN_PAST' })
    expect(sessionStorage.getItem('teion:idem:z')).toBeNull()
  })
  it('hashes text stably', () => {
    expect(hashText('a b')).toBe(hashText('a b'))
    expect(hashText('a b')).not.toBe(hashText('a c'))
    expect(hashText('a b')).toMatch(/^[0-9a-z]+$/)
  })
})
