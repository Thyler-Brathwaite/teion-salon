import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { loadEnv } from 'vite'
import { consultationHtml, headHtml, noscriptHtml, robotsTxt, sitemapXml } from './headTags.js'
import { SITE } from './site.js'

const MISSING = "VITE_SITE_URL is required for a production build (the site's public address, e.g. https://teionssalon.tt)"

// Fills the head and noscript placeholders in index.html and emits robots.txt, sitemap.xml,
// consultation.html and consultation/index.html (the same page with the consultation's title,
// description and canonical). Two files because hosts differ: some serve /consultation from
// consultation.html (vite preview does), others from consultation/index.html.
export default function seoPlugin() {
  let siteUrl = 'http://localhost:5173'
  let noindex = false
  return {
    name: 'teion-seo',
    configResolved(config) {
      const env = loadEnv(config.mode, process.cwd(), 'VITE_')
      noindex = env.VITE_NOINDEX === 'true'
      const value = env.VITE_SITE_URL?.replace(/\/+$/, '')
      if (value) siteUrl = value
      else if (config.command === 'build' && config.mode === 'production') throw new Error(MISSING)
      else if (config.command === 'build') siteUrl = 'http://localhost:4173'
    },
    transformIndexHtml(html) {
      return html
        .replace('<!--seo-head-->', () => headHtml(SITE, siteUrl, { noindex }))
        .replace('<!--seo-noscript-->', () => noscriptHtml(SITE))
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robotsTxt(siteUrl, { noindex }) })
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemapXml(siteUrl) })
    },
    // Runs after Vite has put its final index.html (with the hashed scripts) in the bundle.
    writeBundle: {
      order: 'post',
      async handler(options, bundle) {
        const index = bundle['index.html']
        if (!index || !options.dir) return
        const html = consultationHtml(String(index.source), SITE, siteUrl, { noindex })
        const dir = path.join(options.dir, 'consultation')
        await mkdir(dir, { recursive: true })
        await writeFile(path.join(dir, 'index.html'), html)
        await writeFile(path.join(options.dir, 'consultation.html'), html)
      },
    },
  }
}
