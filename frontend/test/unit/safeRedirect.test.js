// FE-AUTH-04 and Review Focus 1: only same-origin paths survive a redirect.
import { describe, expect, it } from 'vitest'
import { safeRedirect } from '../../src/lib/safeRedirect.js'

describe('FE-AUTH-04 safeRedirect', () => {
  it('keeps a same-origin path with a query', () => {
    expect(safeRedirect('/book?service=X')).toBe('/book?service=X')
  })

  it.each(['//evil.example', 'https://evil.example', '/\\evil', null, ''])(
    'falls back to / for %j',
    (value) => {
      expect(safeRedirect(value)).toBe('/')
    },
  )
})

// Clerk's own "Sign up" and "Sign in" links hand redirect_url on as a full address (owner's check, 2026-12-13)
describe('FE-AUTH-04c: a full address on our own site', () => {
  const own = window.location.origin

  it.each([
    [`${own}/book`, '/book'],
    [`${own}/join/abc?x=1#y`, '/join/abc?x=1#y'],
    [`${own}/`, '/'],
  ])('%s is taken as its path', (value, path) => {
    expect(safeRedirect(value)).toBe(path)
  })

  it.each([
    own, // no path
    `${own}.evil.example/book`,
    `${own}@evil.example/book`,
    `${own}:81/book`,
    `${own}//evil.example`,
    `${own}/\\evil.example`,
    `${own}/\t/evil.example`,
    `https://evil.example/?next=${own}/book`,
  ])('falls back to / for %j', (value) => {
    expect(safeRedirect(value)).toBe('/')
  })
})

describe('FE-AUTH-04b (Review Focus 1): hostile redirect values', () => {
  it.each([
    '/\t/evil.example',
    '/\n/evil.example',
    '/book\\x',
    'javascript:alert(1)',
    ' /book',
  ])('falls back to / for %j', (value) => {
    expect(safeRedirect(value)).toBe('/')
  })
})
