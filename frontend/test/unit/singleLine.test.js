import { describe, it, expect } from 'vitest'
import { singleLine } from '../../src/lib/singleLine.js'

// FE-FORM-06 (unit half): line breaks and tabs become single spaces (OD-19)
describe('singleLine', () => {
  it('turns a newline and a trailing tab into spaces, trimmed', () => {
    expect(singleLine('line one\nline two\t')).toBe('line one line two')
  })
  it('collapses a run of CR/LF into one space', () => {
    expect(singleLine('a\r\n\r\nb')).toBe('a b')
  })
  it('trims surrounding spaces', () => {
    expect(singleLine('  x  ')).toBe('x')
  })
})
