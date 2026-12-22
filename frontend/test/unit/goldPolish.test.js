// FE-GOLD-01: the polished gold tokens (polished gold design, plan Task 1).
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const tokensPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/styles/tokens.css')
const css = readFileSync(tokensPath, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

function readToken(name, scope = ':root') {
  const start = css.indexOf(scope)
  if (start < 0) throw new Error(`no rule for ${scope}`)
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start))
  const m = body.match(new RegExp(`${name}\\s*:\\s*([^;]+);`))
  return m ? m[1].trim() : undefined
}

const stops = (gradient) => (gradient ?? '').match(/#[0-9a-fA-F]{6}\b/g) ?? []

function luminance(hex) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const BLACK = readToken('--black')

describe('FE-GOLD-01: the polished gold tokens', () => {
  it('FE-GOLD-01a: every surface polish stop keeps black text at 7:1 or more', () => {
    const fill = stops(readToken('--gold-polish-fill'))
    expect(fill.length).toBeGreaterThan(0)
    for (const c of fill) expect(contrast(c, BLACK), c).toBeGreaterThanOrEqual(7)
  })

  it('FE-GOLD-01b: every letter polish stop is at least 3:1 on black (large text)', () => {
    const text = stops(readToken('--gold-polish-text'))
    expect(text.length).toBeGreaterThan(0)
    for (const c of text) expect(contrast(c, BLACK), c).toBeGreaterThanOrEqual(3)
  })

  it('FE-GOLD-01c: the stops are the approved ones', () => {
    expect(stops(readToken('--gold-polish-text'))).toEqual(['#FFE9A3', '#F7CF4A', '#C98F0A', '#F6C935', '#8A5B05'])
    expect(stops(readToken('--gold-polish-fill'))).toEqual(['#FFE27C', '#F0BB0D', '#E2A907', '#F7CF4A'])
    expect(readToken('--gold-polish-edge')).toMatch(/^inset .*, inset /)
  })

  it('FE-GOLD-01d: only the gold field paints the polish', () => {
    expect(readToken('--bg-paint', '[data-field="gold"]')).toBe('var(--gold-polish-fill) var(--gold)')
    expect(readToken('--bg-paint', '[data-field="black"]')).toBe('var(--bg)')
    expect(readToken('--bg-paint', '[data-field="bone"]')).toBe('var(--bg)')
  })
})
