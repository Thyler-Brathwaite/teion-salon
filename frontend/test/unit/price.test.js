import { describe, it, expect } from 'vitest'
import { formatPrice } from '../../src/lib/price.js'

describe('formatPrice (F4-Q)', () => {
  it.each([
    [25000, 'TTD 250'],
    [12550, 'TTD 125.50'],
    [0, 'Free'],
    [null, 'Price on request'],
  ])('%s → %s', (cents, text) => expect(formatPrice(cents)).toBe(text))
})
