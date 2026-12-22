// Checks the real website and API after a deploy (Phase 7; docs/runbook.md). Reads only: it signs nobody in and
// changes nothing.
//   npm run check:live -- --site https://DOMAIN --api https://api.DOMAIN
//   npm run check:live -- --staging --site https://teion-salon-site-staging.onrender.com --api https://teion-salon-api.onrender.com
import { pathToFileURL } from 'node:url'

// The headers render.yaml sets on every page
const HEADERS = {
  'strict-transport-security': /max-age=\d{7,}/,
  'x-content-type-options': /^nosniff$/,
  'x-frame-options': /^DENY$/i,
  'content-security-policy': /frame-ancestors 'none'/,
  'referrer-policy': /^strict-origin-when-cross-origin$/,
  'permissions-policy': /camera=\(\)/,
}
const LOCAL = 'http://localhost:5173'
const STRANGER = 'https://example.org'
const NONE = { status: 0, headers: {}, body: '' }

const json = (answer) => {
  try {
    return JSON.parse(answer.body)
  } catch {
    return null
  }
}

// answers: what `collect` brought back, each { status, headers, body }. Returns one line per check.
export function judge(answers, { site, api, staging, services }) {
  const lines = []
  const add = (name, problems) => lines.push({ name, ok: problems.length === 0, detail: problems.join('; ') })
  const a = new Proxy(answers, { get: (all, key) => all[key] ?? NONE })
  const is = (key, status) => (a[key].status === status ? [] : [`${key} answered ${a[key].status || 'nothing'}`])
  const html = a.home.body

  add('site: home page', is('home', 200))
  add('site: security headers', Object.entries(HEADERS).filter(([name, want]) => !want.test(a.home.headers[name] ?? '')).map(([name]) => name))

  const policy = /<meta http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html)?.[1]
  const connect = /connect-src ([^;]*)/.exec(policy ?? '')?.[1].split(' ') ?? []
  add('site: security policy', [
    ...(policy ? [] : ['no policy in the page']),
    ...(policy?.includes("'unsafe-eval'") ? ['allows eval'] : []),
    ...(policy && !connect.includes(api) ? ['does not name this API'] : []),
    ...(!staging && policy?.includes('.clerk.accounts.dev') ? ['uses the test sign-in: the pk_live_ key is missing'] : []),
  ])

  const canonical = /<link rel="canonical" href="([^"]*)"/.exec(html)?.[1]
  add('site: canonical address', canonical === `${site}/` ? [] : [`is ${canonical ?? 'missing'}`])

  const hidden = /<meta name="robots" content="noindex"/.test(html)
  if (staging) add('site: search engines', hidden ? [] : ['staging is not hidden'])
  else {
    const locs = [...a.sitemap.body.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1])
    add('site: search engines', [
      ...(hidden ? ['the page says noindex'] : []),
      ...(a.robots.body.includes(`Sitemap: ${site}/sitemap.xml`) ? [] : ['robots.txt does not point at the sitemap']),
      ...(locs.join() === [`${site}/`, `${site}/consultation`].join() ? [] : ['the sitemap lists other addresses']),
    ])
    const redirected = (key) => ([301, 308].includes(a[key].status) && a[key].headers.location?.startsWith(`${site}/`) ? [] : [`answered ${a[key].status || 'nothing'}`])
    add('site: http goes to https', redirected('insecure'))
    add('site: www goes to the plain address', redirected('www'))
  }
  add('site: consultation page', /<title>Book a hair consultation/.test(a.consultation.body) ? [] : ['shows another page without JavaScript'])
  add('site: every path answers', ['book', 'unknown'].filter((key) => a[key].status !== 200 || !a[key].body.includes('<div id="root">')).map((key) => `${key} answered ${a[key].status || 'nothing'}`))

  add('api: running', [...is('health', 200), ...is('ready', 200), ...is('salon', 200)])
  const count = json(a.services)?.data?.length
  add('api: services', count === services ? [] : [`${count ?? 'no'} services, expected ${services}`])
  const allowed = (key) => a[key].headers['access-control-allow-origin']
  add('api: who may call it', [
    ...(allowed('corsSite') === site ? [] : ['this site may not']),
    ...(!staging && allowed('corsLocal') ? ['localhost may'] : []),
    ...(allowed('corsOther') ? ['any site may'] : []),
  ])
  add('api: private routes', [...is('me', 401), ...is('admin', 401)])
  add('api: Clerk webhook', a.webhook.status === 503 ? ['CLERK_WEBHOOK_SIGNING_SECRET is not set'] : is('webhook', 400))
  add('api: email logo', a.logo.status === 200 && a.logo.headers['content-type']?.startsWith('image/png') ? [] : [`answered ${a.logo.status || 'nothing'}`])
  return lines
}

async function ask(url, init = {}) {
  try {
    // A sleeping free service can take a minute to answer
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(90_000), ...init })
    return { status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() }
  } catch {
    return NONE
  }
}

async function collect({ site, api, staging }) {
  const v1 = `${api}/api/v1`
  const preflight = (origin) => ask(`${v1}/me`, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'GET' } })
  const health = await ask(`${v1}/health`) // wakes a sleeping API before the rest
  const { host } = new URL(site)
  const asked = {
    home: ask(`${site}/`),
    consultation: ask(`${site}/consultation`, { redirect: 'follow' }),
    book: ask(`${site}/book`),
    unknown: ask(`${site}/no-such-page`),
    robots: ask(`${site}/robots.txt`),
    sitemap: ask(`${site}/sitemap.xml`),
    ready: ask(`${v1}/ready`),
    salon: ask(`${v1}/salon`),
    services: ask(`${v1}/services`),
    corsSite: preflight(site),
    corsLocal: preflight(LOCAL),
    corsOther: preflight(STRANGER),
    me: ask(`${v1}/me`),
    admin: ask(`${v1}/admin/summary`),
    webhook: ask(`${v1}/webhooks/clerk`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }),
    logo: ask(`${api}/email/logo.png`),
    ...(staging ? {} : { insecure: ask(`http://${host}/`), www: ask(`https://www.${host}/`) }),
  }
  const answers = await Promise.all(Object.entries(asked).map(async ([key, answer]) => [key, await answer]))
  return { health, ...Object.fromEntries(answers) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1]?.replace(/\/+$/, '') : undefined)
  const options = { site: value('--site'), api: value('--api'), staging: args.includes('--staging'), services: Number(value('--services') ?? 24) }
  if (!URL.canParse(options.site ?? '') || !URL.canParse(options.api ?? '')) {
    console.error('Usage: npm run check:live -- --site <url> --api <url> [--staging] [--services <how many are bookable, 24 if left out>]')
    process.exit(2)
  }
  const lines = judge(await collect(options), options)
  for (const line of lines) console.log(`${line.ok ? 'ok  ' : 'FAIL'}  ${line.name}${line.ok ? '' : `: ${line.detail}`}`)
  const failed = lines.filter((line) => !line.ok).length
  console.log(failed ? `\n${failed} of ${lines.length} checks failed` : `\nAll ${lines.length} checks passed`)
  process.exitCode = failed ? 1 : 0
}
