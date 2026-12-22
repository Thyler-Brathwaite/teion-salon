// @vitest-environment jsdom
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { consultationHtml, headHtml, jsonLd, noscriptHtml, robotsTxt, sitemapXml } from '../../src/seo/headTags.js'
import { findProblems } from '../../scripts/check-seo.mjs'
import { SITE } from '../../src/seo/site.js'

const URL_ = 'https://x.tt'
const parse = (html) => new DOMParser().parseFromString(`<!doctype html><head>${html}</head><body></body>`, 'text/html')
const meta = (doc, attr, key) => doc.head.querySelector(`meta[${attr}="${key}"]`)?.getAttribute('content')

describe('headHtml (FE-SEO-01)', () => {
  const doc = parse(headHtml(SITE, URL_))
  it('has a description of at most 160 characters', () => {
    const d = meta(doc, 'name', 'description')
    expect(d.length).toBeGreaterThan(40)
    expect(d.length).toBeLessThanOrEqual(160)
  })
  it('has the canonical link', () => {
    expect(doc.head.querySelector('link[rel="canonical"]').getAttribute('href')).toBe('https://x.tt/')
  })
  it('has Open Graph and Twitter tags', () => {
    expect(meta(doc, 'property', 'og:title')).toBe(SITE.title)
    expect(meta(doc, 'property', 'og:description')).toBe(SITE.description)
    expect(meta(doc, 'property', 'og:url')).toBe('https://x.tt/')
    expect(meta(doc, 'property', 'og:image')).toBe('https://x.tt/og-image.jpg')
    expect(meta(doc, 'property', 'og:type')).toBe('website')
    expect(meta(doc, 'property', 'og:locale')).toBe('en_TT')
    expect(meta(doc, 'name', 'twitter:card')).toBe('summary_large_image')
  })
  it('links the icons', () => {
    const hrefs = [...doc.head.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"]')].map((l) => l.getAttribute('href'))
    expect(hrefs).toEqual(expect.arrayContaining(['/favicon.svg', '/favicon.ico', '/apple-touch-icon.png']))
  })
})

describe('noscriptHtml (FE-SEO-01b)', () => {
  it('lists the essentials', () => {
    const text = noscriptHtml(SITE)
    for (const s of ["Teion's Salon", 'Goodwill Road', 'GJF6+9HQ', '(868) 752-3174', 'Closed Tuesday and Sunday']) {
      expect(text).toContain(s)
    }
  })
  it('escapes text', () => {
    expect(noscriptHtml({ ...SITE, name: '<b>x</b>' })).not.toContain('<b>x')
  })
})

describe('structured data (FE-SEO-02)', () => {
  const doc = parse(headHtml(SITE, URL_))
  const blocks = doc.head.querySelectorAll('script[type="application/ld+json"]')
  it('has exactly one parseable block with the salon facts', () => {
    expect(blocks).toHaveLength(1)
    const ld = JSON.parse(blocks[0].textContent)
    expect(ld['@type']).toBe('HairSalon')
    expect(ld.name).toBe("Teion's Salon")
    expect(ld.alternateName).toBe("Teion's Hair Salon")
    expect(ld.telephone).toBe(SITE.telephone)
    expect(ld.address.addressLocality).toBe('Enterprise')
    expect(ld.address.addressCountry).toBe('TT')
    expect(ld.address.streetAddress).toBe(SITE.address.street)
    expect(ld.geo.latitude).toBe(10.5234745)
    expect(ld.geo.longitude).toBe(-61.3885123)
    expect(ld.hasMap).toBe(SITE.mapUrl)
    const days = ld.openingHoursSpecification.flatMap((s) => s.dayOfWeek)
    expect(days).toContain('Monday')
    expect(days).not.toContain('Tuesday')
    expect(ld.sameAs).toContain(SITE.facebookUrl)
    expect(ld.url).toBe('https://x.tt/')
  })
  it('cannot be ended early by a name containing a closing script tag', () => {
    const evil = parse(headHtml({ ...SITE, name: 'a</script><b>x' }, URL_))
    expect(evil.head.querySelectorAll('script[type="application/ld+json"]')).toHaveLength(1)
    expect(evil.body.querySelector('b')).toBeNull()
    expect(JSON.parse(evil.head.querySelector('script').textContent).name).toBe('a</script><b>x')
    expect(JSON.stringify(jsonLd(SITE, URL_))).toContain('HairSalon')
  })
})

describe('robots and sitemap (FE-SEO-03)', () => {
  it('robots.txt allows the public pages and hides the private ones', () => {
    const lines = robotsTxt(URL_).split('\n').map((l) => l.trim())
    for (const l of ['User-agent: *', 'Allow: /', 'Allow: /consultation', 'Sitemap: https://x.tt/sitemap.xml']) expect(lines).toContain(l)
    for (const p of ['/admin', '/account', '/book', '/apply', '/join', '/sign-in', '/sign-up']) expect(lines).toContain(`Disallow: ${p}`)
  })
  it('sitemap lists exactly two urls', () => {
    const xml = new DOMParser().parseFromString(sitemapXml(URL_), 'application/xml')
    expect(xml.querySelector('parsererror')).toBeNull()
    expect([...xml.querySelectorAll('loc')].map((n) => n.textContent)).toEqual(['https://x.tt/', 'https://x.tt/consultation'])
  })
})

// The staging site (Phase 7): everyone can open it, no search engine keeps it
describe('a hidden site (FE-SEO-10)', () => {
  const NOINDEX = '<meta name="robots" content="noindex" />'

  it('marks every page noindex, and lets crawlers in to read that', () => {
    expect(headHtml(SITE, URL_, { noindex: true })).toContain(NOINDEX)
    // a crawler kept out by robots.txt never sees the noindex, and may list the address anyway
    expect(robotsTxt(URL_, { noindex: true })).toBe('User-agent: *\nAllow: /\n')
  })

  it('keeps the mark on the consultation page', () => {
    const built = `<title>${SITE.title}</title>\n    ${headHtml(SITE, URL_, { noindex: true })}`
    const page = consultationHtml(built, SITE, URL_, { noindex: true })
    expect(page).toContain(NOINDEX)
    expect(page).toContain('href="https://x.tt/consultation"')
  })

  it('passes the SEO check without a sitemap line, which an ordinary site still needs', () => {
    const page = (noindex) => {
      const html = `<title>${SITE.title}</title>\n    ${headHtml(SITE, URL_, { noindex })}`
      return { html, robots: 'User-agent: *\nAllow: /\n', sitemap: sitemapXml(URL_), consultation: consultationHtml(html, SITE, URL_, { noindex }) }
    }
    expect(findProblems(page(true))).toEqual([])
    expect(findProblems(page(false))).toEqual(['robots.txt lacks a Sitemap line'])
  })

  it('leaves an ordinary site unmarked', () => {
    expect(headHtml(SITE, URL_)).not.toContain('noindex')
    expect(robotsTxt(URL_)).toContain('Sitemap: https://x.tt/sitemap.xml')
  })
})

describe('brand icons (FE-SEO-08)', () => {
  const VITE_DEFAULT_FAVICON = '61bc9a161de58248288e6905425d7180f0624c2865007b97d763fdac12043a66'
  it('favicon.svg is no longer the Vite default', () => {
    const hash = createHash('sha256').update(readFileSync('public/favicon.svg')).digest('hex')
    expect(hash).not.toBe(VITE_DEFAULT_FAVICON)
  })
  it('apple-touch-icon.png is a 180 x 180 PNG', () => {
    expect(existsSync('public/apple-touch-icon.png')).toBe(true)
    const b = readFileSync('public/apple-touch-icon.png')
    expect([...b.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    expect([b.readUInt32BE(16), b.readUInt32BE(20)]).toEqual([180, 180])
  })
  it('the other brand files exist', () => {
    expect(existsSync('public/favicon.ico')).toBe(true)
    expect(existsSync('public/og-image.jpg')).toBe(true)
  })
})

describe('consultation page head (FE-SEO-01c)', () => {
  const built = `<!doctype html><html lang="en"><head><title>${SITE.title}</title>\n    ${headHtml(SITE, URL_)}\n<script type="module" src="/assets/index-abc.js"></script></head><body><div id="root"></div></body></html>`
  const html = consultationHtml(built, SITE, URL_)
  const doc = parse(html.replace(/^[\s\S]*<head>|<\/head>[\s\S]*$/g, ''))
  it('has the consultation title, description and canonical', () => {
    expect(html.match(/<title>([^<]*)<\/title>/)[1]).toBe("Book a hair consultation · Teion's Salon")
    expect(meta(doc, 'name', 'description')).toBe(SITE.consultationDescription)
    expect(doc.head.querySelector('link[rel="canonical"]').getAttribute('href')).toBe('https://x.tt/consultation')
  })
  it('has matching Open Graph tags', () => {
    expect(meta(doc, 'property', 'og:url')).toBe('https://x.tt/consultation')
    expect(meta(doc, 'property', 'og:title')).toBe("Book a hair consultation · Teion's Salon")
    expect(meta(doc, 'property', 'og:description')).toBe(SITE.consultationDescription)
  })
  it('keeps the same scripts and structured data', () => {
    expect(html).toContain('<script type="module" src="/assets/index-abc.js"></script>')
    expect(doc.head.querySelectorAll('script[type="application/ld+json"]')).toHaveLength(1)
    expect(html.match(/<title>/g)).toHaveLength(1)
  })
  it('refuses a page whose head it cannot find', () => {
    expect(() => consultationHtml('<html><head><title>x</title></head></html>', SITE, URL_)).toThrow()
  })
  it('check-seo flags a consultation page that still carries the home canonical', () => {
    const base = { html: built, robots: robotsTxt(URL_), sitemap: sitemapXml(URL_) }
    expect(findProblems({ ...base, consultation: html })).toEqual([])
    expect(findProblems({ ...base, consultation: built })).toContain('consultation/index.html canonical must end in /consultation')
    expect(findProblems({ ...base, consultation: '' })).toContain('missing consultation/index.html')
  })
})
