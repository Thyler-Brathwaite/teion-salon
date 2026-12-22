// FE-LIVE-01 (Phase 7): the check run against the real addresses after a deploy. `judge` reads the answers.
import { describe, expect, it } from 'vitest'
import { judge } from '../../scripts/check-live.mjs'

const SITE = 'https://salon.example'
const API = 'https://api.salon.example'
const HEADERS = {
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'content-security-policy': "frame-ancestors 'none'",
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
}
const page = ({ csp = `default-src 'self'; connect-src 'self' ${API}`, head = '' } = {}) =>
  `<!doctype html><head><meta http-equiv="Content-Security-Policy" content="${csp}" />${head}<link rel="canonical" href="${SITE}/" /></head><div id="root"></div>`
const ok = (body = '', headers = {}) => ({ status: 200, headers, body })

const good = () => ({
  home: ok(page(), { ...HEADERS }),
  insecure: { status: 301, headers: { location: `${SITE}/` }, body: '' },
  www: { status: 301, headers: { location: `${SITE}/` }, body: '' },
  consultation: ok("<title>Book a hair consultation · Teion's Salon</title>"),
  book: ok(page()),
  unknown: ok(page()),
  robots: ok(`User-agent: *\nAllow: /\nDisallow: /admin\nSitemap: ${SITE}/sitemap.xml\n`),
  sitemap: ok(`<urlset><url><loc>${SITE}/</loc></url><url><loc>${SITE}/consultation</loc></url></urlset>`),
  health: ok('{"status":"ok"}'),
  ready: ok('{"status":"ready"}'),
  salon: ok(`{"name":"Teion's Salon"}`),
  services: ok(JSON.stringify({ data: Array.from({ length: 24 }, (_, i) => ({ id: String(i) })) })),
  corsSite: { status: 204, headers: { 'access-control-allow-origin': SITE }, body: '' },
  corsLocal: { status: 204, headers: {}, body: '' },
  corsOther: { status: 204, headers: {}, body: '' },
  me: { status: 401, headers: {}, body: '' },
  admin: { status: 401, headers: {}, body: '' },
  webhook: { status: 400, headers: {}, body: '' },
  logo: ok('', { 'content-type': 'image/png' }),
})
const failures = (answers, options = {}) =>
  judge(answers, { site: SITE, api: API, staging: false, services: 24, ...options })
    .filter((line) => !line.ok)
    .map((line) => line.name)
const without = (key, header) => {
  const all = good()
  delete all[key].headers[header]
  return all
}

describe('judge (FE-LIVE-01)', () => {
  it('passes a good site', () => {
    expect(failures(good())).toEqual([])
  })

  it.each([
    ['a missing header', without('home', 'x-frame-options'), ['site: security headers']],
    ['eval allowed', { ...good(), home: ok(page({ csp: `script-src 'unsafe-eval'; connect-src ${API}` }), HEADERS) }, ['site: security policy']],
    ['a policy for another API', { ...good(), home: ok(page({ csp: "connect-src 'self' https://old.example" }), HEADERS) }, ['site: security policy']],
    ['the test sign-in on the live site', { ...good(), home: ok(page({ csp: `script-src https://example.clerk.accounts.dev; connect-src ${API}` }), HEADERS) }, ['site: security policy']],
    ['another canonical address', { ...good(), home: ok(page().replace(`href="${SITE}/"`, 'href="https://old.example/"'), HEADERS) }, ['site: canonical address']],
    ['a live site hidden from search', { ...good(), home: ok(page({ head: '<meta name="robots" content="noindex" />' }), HEADERS) }, ['site: search engines']],
    ['http not redirected', { ...good(), insecure: ok(page()) }, ['site: http goes to https']],
    ['www not redirected', { ...good(), www: { status: 0, headers: {}, body: '' } }, ['site: www goes to the plain address']],
    ['no rewrite', { ...good(), book: { status: 404, headers: {}, body: 'Not Found' } }, ['site: every path answers']],
    ['the home page at /consultation', { ...good(), consultation: ok("<title>Teion's Salon</title>") }, ['site: consultation page']],
    ['localhost let in', { ...good(), corsLocal: { status: 204, headers: { 'access-control-allow-origin': 'http://localhost:5173' }, body: '' } }, ['api: who may call it']],
    ['anyone let in', { ...good(), corsOther: { status: 204, headers: { 'access-control-allow-origin': '*' }, body: '' } }, ['api: who may call it']],
    ['the site kept out', without('corsSite', 'access-control-allow-origin'), ['api: who may call it']],
    ['a webhook with no secret set', { ...good(), webhook: { status: 503, headers: {}, body: '' } }, ['api: Clerk webhook']],
    ['23 services', { ...good(), services: ok(JSON.stringify({ data: Array(23).fill({}) })) }, ['api: services']],
    ['the owner area open', { ...good(), admin: ok('{}') }, ['api: private routes']],
    ['a database that is down', { ...good(), ready: { status: 503, headers: {}, body: '' } }, ['api: running']],
    ['no email logo', { ...good(), logo: { status: 404, headers: {}, body: '' } }, ['api: email logo']],
  ])('%s fails its own line only', (_, answers, expected) => {
    expect(failures(answers)).toEqual(expected)
  })

  it('staging: must be hidden, may let localhost in, and has no www', () => {
    const answers = {
      ...good(),
      home: ok(page({ head: '<meta name="robots" content="noindex" />' }), HEADERS),
      robots: ok('User-agent: *\nAllow: /\n'),
      corsLocal: { status: 204, headers: { 'access-control-allow-origin': 'http://localhost:5173' }, body: '' },
      insecure: undefined,
      www: undefined,
    }
    expect(failures(answers, { staging: true })).toEqual([])
    expect(failures({ ...answers, home: good().home }, { staging: true })).toEqual(['site: search engines'])
  })
})
