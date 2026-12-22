// FE-HOST-01: render.yaml is how Render serves the website: its headers, its rewrite and its variables.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const text = readFileSync('../render.yaml', 'utf8').replaceAll('\r\n', '\n')
// One block of text per service, without the comment lines; no YAML library is a dependency here
const blocks = text
  .split('\n')
  .filter((line) => !/^\s*#/.test(line))
  .join('\n')
  .split(/^ {2}- (?=type: )/m)
  .slice(1)
const sites = blocks.filter((b) => /runtime: static/.test(b))

const header = (path, name, value) => `      - path: ${path}\n        name: ${name}\n        value: ${value}\n`
const SECURITY = [
  header('/*', 'Strict-Transport-Security', 'max-age=31536000'),
  header('/*', 'X-Content-Type-Options', 'nosniff'),
  header('/*', 'X-Frame-Options', 'DENY'),
  header('/*', 'Content-Security-Policy', `"frame-ancestors 'none'"`),
  header('/*', 'Referrer-Policy', 'strict-origin-when-cross-origin'),
  header('/*', 'Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()'),
]

describe('render.yaml (FE-HOST-01)', () => {
  it('has the staging site', () => {
    expect(sites.map((b) => /name: (\S+)/.exec(b)[1])).toContain('teion-salon-site-staging')
  })

  it.each(sites.map((b) => [/name: (\S+)/.exec(b)[1], b]))('%s sends the security headers, keeps files a day and answers every path', (_, block) => {
    for (const h of SECURITY) expect(block).toContain(h)
    // a day, not a year: a missing file is answered with the home page, which no browser should keep for long
    expect(block).toContain(header('/assets/*', 'Cache-Control', 'public, max-age=86400'))
    expect(block).toContain('      - type: rewrite\n        source: /*\n        destination: /index.html\n')
    expect(block).toContain('npm run check:bundle && npm run check:seo')
  })

  // FE-HOST-02: /consultation (no slash) serves its own built page, so crawlers and link previews see its title.
  // Render tries the rules in order, so it must come before the catch-all.
  it.each(sites.map((b) => [/name: (\S+)/.exec(b)[1], b]))('%s serves /consultation its own page', (_, block) => {
    const own = '      - type: rewrite\n        source: /consultation\n        destination: /consultation/index.html\n'
    const all = '      - type: rewrite\n        source: /*\n        destination: /index.html\n'
    expect(block).toContain(own)
    expect(block.indexOf(own)).toBeLessThan(block.indexOf(all))
  })

  it('hides staging from search engines, and only staging', () => {
    for (const b of sites) {
      const staging = /name: \S+-staging/.test(b)
      expect(b.includes('key: VITE_NOINDEX\n        value: "true"')).toBe(staging)
      expect(b.includes(header('/*', 'X-Robots-Tag', 'noindex'))).toBe(staging)
    }
  })

  it('holds no secret, and asks for every key by hand', () => {
    expect(text).not.toMatch(/sk_(live|test)|pk_(live|test)_\w|whsec_|\bre_[A-Za-z0-9]{8}|mongodb(\+srv)?:\/\/|BEGIN PUBLIC KEY/)
    const keys = [...text.matchAll(/- key: (\w*(?:KEY|SECRET|TOKEN|URI|USER_IDS|EMAIL)\w*)\n\s+(.*)/g)]
    expect(keys.length).toBeGreaterThan(0)
    for (const [, name, next] of keys) expect(`${name} ${next}`).toBe(`${name} sync: false`)
  })
})
