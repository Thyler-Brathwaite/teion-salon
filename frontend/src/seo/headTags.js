// Pure builders for the page head, shared by the Vite plugin (Node) and tests (browser-safe).
// Safe in text and in double-quoted attributes.
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ESC[c])

export function jsonLd(site, siteUrl) {
  return {
    '@context': 'https://schema.org',
    '@type': 'HairSalon',
    name: site.name,
    alternateName: site.alternateName,
    url: `${siteUrl}/`,
    logo: `${siteUrl}/apple-touch-icon.png`,
    image: `${siteUrl}/og-image.jpg`,
    telephone: site.telephone,
    address: {
      '@type': 'PostalAddress',
      streetAddress: site.address.street,
      addressLocality: site.address.locality,
      addressRegion: site.address.region,
      addressCountry: site.address.country,
    },
    geo: { '@type': 'GeoCoordinates', latitude: site.geo.lat, longitude: site.geo.lng },
    hasMap: site.mapUrl,
    openingHoursSpecification: site.openingHours.map((h) => ({
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: h.days,
      opens: h.opens,
      closes: h.closes,
    })),
    sameAs: [site.facebookUrl],
  }
}

const meta = (attr, key, content) => `<meta ${attr}="${key}" content="${esc(content)}" />`

// page: the route's own path, title and description (the landing's by default). noindex: a site no search engine
// should keep (staging), on every page.
export function headHtml(site, siteUrl, page = {}) {
  const { path = '/', title = site.title, description = site.description, noindex = false } = page
  const url = `${siteUrl}${path}`
  const json = JSON.stringify(jsonLd(site, siteUrl)).replace(/</g, '\\u003c')
  return [
    meta('name', 'description', description),
    ...(noindex ? [meta('name', 'robots', 'noindex')] : []),
    `<link rel="canonical" href="${esc(url)}" />`,
    meta('property', 'og:title', title),
    meta('property', 'og:description', description),
    meta('property', 'og:url', url),
    meta('property', 'og:image', `${siteUrl}/og-image.jpg`),
    meta('property', 'og:type', 'website'),
    meta('property', 'og:locale', 'en_TT'),
    meta('name', 'twitter:card', 'summary_large_image'),
    '<link rel="icon" type="image/svg+xml" href="/favicon.svg" />',
    '<link rel="icon" href="/favicon.ico" sizes="32x32" />',
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png" />',
    `<script type="application/ld+json">${json}</script>`,
  ].join('\n    ')
}

// The built index.html with the consultation page's own head, for crawlers and link previews of /consultation.
export function consultationHtml(html, site, siteUrl, { noindex = false } = {}) {
  const home = headHtml(site, siteUrl, { noindex })
  if (!html.includes(home) || (html.match(/<title>/g) ?? []).length !== 1) {
    throw new Error('consultationHtml: the built index.html does not hold the expected head')
  }
  const page = { path: '/consultation', title: site.consultationTitle, description: site.consultationDescription, noindex }
  return html
    .replace(/<title>[^<]*<\/title>/, () => `<title>${esc(page.title)}</title>`)
    .replace(home, () => headHtml(site, siteUrl, page))
}

export function noscriptHtml(site) {
  return [
    `<h1>${esc(site.name)}</h1>`,
    `<p>${esc(site.description)}</p>`,
    `<p>${esc(site.address.street)}, ${esc(site.address.locality)}, Trinidad and Tobago. Plus code ${esc(site.plusCode)}.</p>`,
    `<p>Phone: ${esc(site.phoneDisplay)}</p>`,
    ...site.hoursSummary.map((l) => `<p>${esc(l)}</p>`),
  ].join('\n      ')
}

export function robotsTxt(siteUrl, { noindex = false } = {}) {
  // Crawlers must get in to read a noindex: one kept out by robots.txt may still list the address
  if (noindex) return 'User-agent: *\nAllow: /\n'
  return [
    'User-agent: *',
    'Allow: /',
    'Allow: /consultation',
    ...['/admin', '/account', '/book', '/apply', '/join', '/sign-in', '/sign-up'].map((p) => `Disallow: ${p}`),
    `Sitemap: ${siteUrl}/sitemap.xml`,
    '',
  ].join('\n')
}

export function sitemapXml(siteUrl) {
  const urls = [`${siteUrl}/`, `${siteUrl}/consultation`]
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url><loc>${esc(u)}</loc></url>`)
    .join('\n')}\n</urlset>\n`
}
