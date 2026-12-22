// SEO check on a built site. Usage: node scripts/check-seo.mjs <dir>
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export function findProblems({ html, robots, sitemap, consultation }) {
  const problems = []
  const count = (re, s) => (s.match(re) ?? []).length
  if (count(/<title>/g, html) !== 1) problems.push('index.html must have exactly one <title>')
  if (!/<meta name="description" content="[^"]{40,160}"/.test(html)) problems.push('missing or out-of-range meta description (40 to 160 characters)')
  const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)
  if (!canonical) problems.push('missing canonical link')
  else if (/localhost/.test(canonical[1])) problems.push('canonical points at localhost')
  if (count(/<script type="application\/ld\+json">/g, html) !== 1) problems.push('index.html must have exactly one JSON-LD block')
  else {
    try {
      const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])
      if (ld['@type'] !== 'HairSalon') problems.push('JSON-LD @type must be HairSalon')
    } catch {
      problems.push('JSON-LD does not parse')
    }
  }
  for (const key of ['og:title', 'og:description', 'og:url', 'og:image']) {
    if (!html.includes(`property="${key}"`)) problems.push(`missing ${key}`)
  }
  if (html.includes('<!--seo-')) problems.push('an unreplaced SEO placeholder remains')
  // /consultation has its own built page so crawlers and link previews see its title and canonical.
  if (!consultation) problems.push('missing consultation/index.html')
  else {
    const canon = consultation.match(/<link rel="canonical" href="([^"]+)"/)
    if (!canon || !canon[1].endsWith('/consultation')) problems.push('consultation/index.html canonical must end in /consultation')
    const ogUrl = consultation.match(/<meta property="og:url" content="([^"]+)"/)
    if (!ogUrl || !ogUrl[1].endsWith('/consultation')) problems.push('consultation/index.html og:url must end in /consultation')
    if (count(/<title>/g, consultation) !== 1 || !/<title>Book a hair consultation/.test(consultation)) {
      problems.push('consultation/index.html needs exactly one title, the consultation one')
    }
    if (!/<meta name="description" content="[^"]{40,160}"/.test(consultation)) {
      problems.push('consultation/index.html: missing or out-of-range meta description')
    }
  }
  if (!robots) problems.push('missing robots.txt')
  // a hidden site (VITE_NOINDEX, staging) points nobody at its pages
  else if (!/<meta name="robots" content="noindex"/.test(html) && !/^Sitemap: https?:\/\/\S+\/sitemap\.xml$/m.test(robots)) problems.push('robots.txt lacks a Sitemap line')
  if (!sitemap) problems.push('missing sitemap.xml')
  else if (count(/<loc>/g, sitemap) !== 2) problems.push('sitemap.xml must list exactly two urls')
  return problems
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2]
  if (!dir) {
    console.error('Usage: node scripts/check-seo.mjs <dir>')
    process.exit(2)
  }
  const read = (name) => (existsSync(path.join(dir, name)) ? readFileSync(path.join(dir, name), 'utf8') : '')
  const problems = findProblems({ html: read('index.html'), robots: read('robots.txt'), sitemap: read('sitemap.xml'), consultation: read('consultation/index.html') })
  // hosts that serve /consultation from consultation.html get the same page
  if (read('consultation.html') !== read('consultation/index.html')) problems.push('consultation.html must match consultation/index.html')
  for (const f of ['favicon.svg', 'favicon.ico', 'apple-touch-icon.png', 'og-image.jpg']) {
    if (!existsSync(path.join(dir, f))) problems.push(`missing ${f}`)
  }
  if (problems.length) {
    console.error(`SEO check failed:\n${problems.map((p) => `  ${p}`).join('\n')}`)
    process.exit(1)
  }
  console.log('SEO checks passed')
}
