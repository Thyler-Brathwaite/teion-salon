import { describe, it, expect } from 'vitest'
import { normalisePhone, formatPhone } from '../../src/lib/phone.js'

// Mirrors the server's Phone rules (backend/src/routes/schemas.js)
describe('normalisePhone', () => {
  it.each(['868-752-3174', '7523174', '+1 868 752 3174', '(868) 752 3174', '1868.752.3174'])('%s -> +18687523174', (raw) => {
    expect(normalisePhone(raw)).toBe('+18687523174')
  })
  it('keeps a + number of 8 to 15 digits as it is', () => {
    expect(normalisePhone('+44 7700 900123')).toBe('+447700900123')
  })
  it.each(['12345', '', '868-752-31745', 'phone'])('refuses %j', (raw) => {
    expect(normalisePhone(raw)).toBeNull()
  })
})

describe('formatPhone', () => {
  it('shows a Trinidad number as 868-752-3174', () => {
    expect(formatPhone('+18687523174')).toBe('868-752-3174')
  })
  it('leaves any other number unchanged', () => {
    expect(formatPhone('+447700900123')).toBe('+447700900123')
  })
})
