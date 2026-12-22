// The site's content security policy (Phase 7, Task 1): built from the build's own settings and inline scripts.
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { buildCsp, clerkHost } from '../../src/security/csp.js'
import { addCsp, cspSettings } from '../../src/security/cspPlugin.js'

const KEY = `pk_live_${btoa('clerk.example.com$')}`
const sha = (text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`
const directives = (csp) => Object.fromEntries(csp.split('; ').map((d) => [d.split(' ')[0], d.split(' ').slice(1)]))

describe('clerkHost (FE-CSP-01)', () => {
  it('reads the host out of a live or test publishable key', () => {
    expect(clerkHost(KEY)).toBe('clerk.example.com')
    expect(clerkHost(`pk_test_${btoa('example.clerk.accounts.dev$')}`)).toBe('example.clerk.accounts.dev')
  })

  it.each(['pk_test_unused_e2e', '', undefined, `sk_live_${btoa('clerk.example.com$')}`, `pk_live_${btoa('no dollar')}`, `pk_live_${btoa('a b; script-src *$')}`])(
    'answers null for %s',
    (key) => {
      expect(clerkHost(key)).toBeNull()
    },
  )
})

describe('buildCsp (FE-CSP-01)', () => {
  const csp = buildCsp({ apiUrl: 'https://api.example.com/api/v1', clerkHost: 'clerk.example.com', scriptHashes: ["'sha256-abc='"] })
  const d = directives(csp)

  it('allows exactly what the site and Clerk need', () => {
    expect(d).toEqual({
      'default-src': ["'self'"],
      'script-src': ["'self'", "'sha256-abc='", 'https://clerk.example.com', 'https://challenges.cloudflare.com', 'https://*.protect.clerk.com'],
      'connect-src': ["'self'", 'https://api.example.com', 'https://clerk.example.com', 'https://*.protect.clerk.com:*'],
      'img-src': ["'self'", 'data:', 'https://img.clerk.com'],
      'font-src': ["'self'", 'data:'],
      'style-src': ["'self'", "'unsafe-inline'"],
      'worker-src': ["'self'", 'blob:'],
      'frame-src': ['https://challenges.cloudflare.com', 'https://*.protect.clerk.com'],
      'object-src': ["'none'"],
      'base-uri': ["'self'"],
      'form-action': ["'self'"],
    })
  })

  it('never opens scripts up to inline code or eval', () => {
    expect(csp).not.toContain('unsafe-eval')
    expect(d['script-src']).not.toContain("'unsafe-inline'")
  })

  it('leaves the Clerk host out when there is none (the e2e build)', () => {
    const none = buildCsp({ apiUrl: 'http://api.test/api/v1', clerkHost: null, scriptHashes: [] })
    expect(none).not.toContain('null')
    expect(directives(none)['connect-src']).toEqual(["'self'", 'http://api.test', 'https://*.protect.clerk.com:*'])
  })
})

describe('cspSettings (FE-CSP-02)', () => {
  const env = { VITE_API_URL: 'https://api.example.com/api/v1', VITE_CLERK_PUBLISHABLE_KEY: KEY }
  const build = { command: 'build', mode: 'production' }

  it('reads a production build', () => {
    expect(cspSettings({ ...build, env })).toEqual({ apiUrl: 'https://api.example.com/api/v1', clerkHost: 'clerk.example.com' })
  })

  it.each([undefined, '', 'api.example.com', 'ftp://api.example.com', 'https://api.example.com', 'https://api.example.com/api/v1/'])('refuses VITE_API_URL=%s, by name', (VITE_API_URL) => {
    expect(() => cspSettings({ ...build, env: { ...env, VITE_API_URL } })).toThrow(/VITE_API_URL/)
  })

  it.each([undefined, '', 'pk_test_replace_me'])('refuses VITE_CLERK_PUBLISHABLE_KEY=%s, by name and without printing it', (key) => {
    const run = () => cspSettings({ ...build, env: { ...env, VITE_CLERK_PUBLISHABLE_KEY: key } })
    expect(run).toThrow(/VITE_CLERK_PUBLISHABLE_KEY/)
    if (key) expect(run).not.toThrow(key)
  })

  it('lets the e2e build through without a real key', () => {
    expect(cspSettings({ command: 'build', mode: 'e2e', env: { VITE_API_URL: 'http://api.test/api/v1', VITE_CLERK_PUBLISHABLE_KEY: 'pk_test_unused_e2e' } })).toEqual({
      apiUrl: 'http://api.test/api/v1',
      clerkHost: null,
    })
  })
})

describe('addCsp (FE-CSP-02)', () => {
  const inline = 'const a = "x"; if (a) { go() }'
  const html = `<!doctype html><html><head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width" /><script>${inline}</script>
    <script type="application/ld+json">{"@type":"HairSalon"}</script>
    <script type="module" crossorigin src="/assets/index-a.js"></script>
  </head><body></body></html>`
  const out = addCsp(html, { apiUrl: 'https://api.example.com/api/v1', clerkHost: 'clerk.example.com' })
  const policy = new DOMParser().parseFromString(out, 'text/html').querySelector('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')

  it('sits straight after the charset, before any script', () => {
    expect(out).toMatch(/<meta charset="UTF-8" \/>\s*<meta http-equiv="Content-Security-Policy"/)
  })

  it('names every inline script by its hash, and nothing that is not one', () => {
    expect(directives(policy)['script-src'].filter((v) => v.startsWith("'sha256-"))).toEqual([sha(inline)])
  })

  it('throws when there is no charset tag to sit after', () => {
    expect(() => addCsp('<html><head></head></html>', { apiUrl: 'https://a.b', clerkHost: null })).toThrow(/charset/)
  })
})
