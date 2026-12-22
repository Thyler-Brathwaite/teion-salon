// Bundle check: no test-only code or secret keys may ship (FE-SHELL-05), and the JS index.html loads first
// stays within the performance budget (F6, 10 §12).
// Usage: node scripts/check-bundle.mjs <dir>
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'

// A bare "sk_" would match mask_ or task_ in minified libraries, so the key needs its prefix and a long tail.
const PATTERNS = [
  [/TEION_FAKE_SESSION_DO_NOT_SHIP/, 'fake session marker'],
  [/\bsk_(test|live)_[A-Za-z0-9]{10,}/, 'secret key'],
]

export function findLeaks(files) {
  const leaks = []
  for (const { path: file, text } of files) {
    for (const [pattern, label] of PATTERNS) {
      if (pattern.test(text)) leaks.push(`${file}: ${label}`)
    }
  }
  return leaks
}

// The main JS for the home page, gzipped: the entry script and the chunks it preloads (lazy chunks don't count).
// The plan's 110 kB isn't reachable without changing the stack; 137 kB is enforced for now (OD-33, 10 §12): 136 until F7a,
// whose admin chunk made the bundler split react-router out of the entry chunk (about 1.2 kB of lost compression).
export const ENTRY_BUDGET = 137_000

export function entryScripts(html) {
  const tags = [...html.matchAll(/<(script|link)\b[^>]*>/g)].map((m) => m[0])
  return tags
    .filter((t) => (t.startsWith('<script') && /type="module"/.test(t)) || /rel="modulepreload"/.test(t))
    .map((t) => (t.match(/(?:src|href)="\/?([^"]+\.js)"/) ?? [])[1])
    .filter(Boolean)
}

// F7.0 (FE-PERF-02): the preloads the build adds to index.html (src/perf/preloadPlugin.js); the hero photo is a
// CSS background, so without them the browser finds it only after the JS has run. The hero photos are named by
// a head script that preloads them on the landing page only (final review, Important 2).
const PRELOAD_CHECKS = {
  heroDesktop: /<script>[^<]*"[^"]*\/hero-1-[^"]*\.webp","\(min-width: 1024px\)"/,
  heroPhone: /<script>[^<]*"[^"]*\/hero-2-[^"]*\.webp","\(max-width: 1023px\)"/,
  heroLogo: /<script>[^<]*logo-hero-720-[^" ]*\.webp 720w, [^" ]*logo-hero-1280-[^" ]*\.webp 1280w/,
  font: /<link rel="preload" as="font" type="font\/woff2" href="[^"]*\/archivo-latin-wdth-normal-[^"]*\.woff2" crossorigin/,
}

export function findPreloads(html) {
  return Object.fromEntries(Object.entries(PRELOAD_CHECKS).map(([name, pattern]) => [name, pattern.test(html)]))
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name)
    return statSync(full).isDirectory() ? walk(full) : [full]
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2]
  if (!dir) {
    console.error('Usage: node scripts/check-bundle.mjs <dir>')
    process.exit(2)
  }
  const files = walk(dir).map((p) => ({ path: p, text: readFileSync(p, 'latin1') }))
  const leaks = findLeaks(files)
  if (leaks.length) {
    console.error(`Bundle check failed:\n${leaks.map((l) => `  ${l}`).join('\n')}`)
    process.exit(1)
  }
  const indexHtml = readFileSync(path.join(dir, 'index.html'), 'utf8')
  const missing = Object.entries(findPreloads(indexHtml)).filter(([, found]) => !found)
  if (missing.length) {
    for (const [name] of missing) console.error(`Bundle check failed: index.html is missing the preload for ${name}`)
    process.exit(1)
  }
  const entry = entryScripts(indexHtml)
  const sizes = entry.map((f) => [f, gzipSync(readFileSync(path.join(dir, f))).length])
  const total = sizes.reduce((sum, [, n]) => sum + n, 0)
  const kb = (n) => `${(n / 1000).toFixed(1)} kB`
  if (total > ENTRY_BUDGET) {
    console.error(`Bundle check failed: the entry JS is ${kb(total)} gzipped, over the ${kb(ENTRY_BUDGET)} budget (10 §12):`)
    for (const [f, n] of sizes) console.error(`  ${f}: ${kb(n)}`)
    process.exit(1)
  }
  console.log(`Bundle check ok (${files.length} files in ${dir}; entry JS ${kb(total)} gzipped, budget ${kb(ENTRY_BUDGET)})`)
}
