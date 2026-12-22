// FE-PURPLE-01: the polished purple tokens (polished purple design, 01 §3.49; plan Task 1).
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

const BONE = readToken('--wall-bone')
const PURPLE = readToken('--wall-purple')

describe('FE-PURPLE-01: the polished purple tokens', () => {
  it('FE-PURPLE-01a: bone writing keeps 4.5:1 or more on every stop of the booked-block polish', () => {
    const fill = stops(readToken('--data-polish-fill'))
    expect(fill.length).toBeGreaterThan(0)
    for (const c of fill) expect(contrast(c, BONE), c).toBeGreaterThanOrEqual(4.5)
  })

  it('FE-PURPLE-01b: the purple count keeps 4.5:1 or more on every stop of the pill polish', () => {
    const tint = stops(readToken('--data-polish-tint'))
    expect(tint.length).toBeGreaterThan(0)
    for (const c of tint) expect(contrast(c, PURPLE), c).toBeGreaterThanOrEqual(4.5)
  })

  it('FE-PURPLE-01c: the stops are the approved ones', () => {
    expect(stops(readToken('--data-polish-fill'))).toEqual(['#7B4BA6', '#5B2A86', '#4A206F', '#6E3A9C'])
    expect(stops(readToken('--data-polish-bar'))).toEqual(['#7B4BA6', '#5B2A86', '#3B1659'])
    expect(stops(readToken('--data-polish-tint'))).toEqual(['#F4EEF8', '#E3D6EE'])
    expect(readToken('--data-polish-edge')).toMatch(/^inset .*, inset /)
  })
})
