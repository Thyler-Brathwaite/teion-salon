// F7.0 (F70-B, F70-G): the built index.html names the hero photos and the Archivo file, so the browser starts
// them before the JS runs. FE-PERF-02.
import { describe, expect, it } from 'vitest'
import { LOGO_PRELOAD, PRELOADS, afterViewport, preloadTags } from '../../src/perf/preloadPlugin.js'
import { HERO_LOGO_SIZES } from '../../src/content/heroLogo.js'

const HERO = { fileName: 'assets/hero-1-AbC.webp', originalFileNames: ['src/assets/hero-1.webp'] }
const PHONE = { fileName: 'assets/hero-2-DeF.webp', originalFileNames: ['src/assets/hero-2.webp'] }
const FONT = {
  fileName: 'assets/archivo-latin-wdth-normal-XyZ.woff2',
  originalFileNames: ['node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2'],
}
// the hero's logo (01 §3.57): two renditions, chosen by srcset and sizes
const LOGO_S = { fileName: 'assets/logo-hero-720-abc.webp', originalFileNames: ['src/assets/logo-hero-720.webp'] }
const LOGO_L = { fileName: 'assets/logo-hero-1280-def.webp', originalFileNames: ['src/assets/logo-hero-1280.webp'] }
const LOGOS = [LOGO_S, LOGO_L]
const OTHER = { fileName: 'assets/salon-bg-QqQ.webp', originalFileNames: ['src/assets/salon-bg.webp'] }

describe('preloadTags (FE-PERF-02)', () => {
  it('preloads the font with a tag, and the hero photos with a head script', () => {
    const [script, font] = preloadTags([OTHER, HERO, FONT, PHONE, ...LOGOS])
    expect(font).toEqual({
      tag: 'link',
      attrs: { rel: 'preload', as: 'font', type: 'font/woff2', href: '/assets/archivo-latin-wdth-normal-XyZ.woff2', crossorigin: true },
      injectTo: 'head-prepend',
    })
    expect(script).toMatchObject({ tag: 'script', injectTo: 'head-prepend' })
  })

  // Final review, Important 2: only the landing page shows the hero, so only it asks for the photo
  // width: the screen's width, for the script's own matchMedia check (the wide logo preload)
  const run = (script, pathname, width = 1440) => {
    const head = []
    const document = {
      head: { append: (el) => head.push(el) },
      createElement: () => ({}),
    }
    const matchMedia = (q) => ({ matches: q === '(min-width: 600px)' ? width >= 600 : false })
    new Function('location', 'document', 'matchMedia', script.children)({ pathname }, document, matchMedia)
    return head
  }

  // a phone takes the small logo by name, never the srcset preload (a 3x iPhone fetched both, 2026-12-11)
  // Before the viewport meta a phone's layout is 980 px wide, so every width check (media, matchMedia) would read a
  // wide screen: the hero script goes right after the viewport meta, ahead of the stylesheet that would delay it
  it('places the hero script right after the viewport meta', () => {
    const html = '<head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width" /><title>t</title></head>'
    expect(afterViewport(html, 'S')).toBe(
      '<head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width" /><script>S</script><title>t</title></head>',
    )
    expect(() => afterViewport('<head><title>t</title></head>', 'S')).toThrow('preload: no viewport meta')
  })

  it('on a phone the script adds no srcset preload for the logo', () => {
    const [script] = preloadTags([HERO, FONT, PHONE, ...LOGOS])
    const links = run(script, '/', 390)
    expect(links.filter((l) => l.imageSrcset)).toEqual([])
    expect(links.map((l) => l.href)).toContain('/assets/logo-hero-720-abc.webp')
  })

  it('on the landing page the script adds one preload per hero photo, by media query and with high priority', () => {
    const [script] = preloadTags([HERO, FONT, PHONE, ...LOGOS])
    expect(run(script, '/')).toEqual([
      { rel: 'preload', as: 'image', href: '/assets/hero-1-AbC.webp', media: '(min-width: 1024px)', fetchPriority: 'high' },
      { rel: 'preload', as: 'image', href: '/assets/hero-2-DeF.webp', media: '(max-width: 1023px)', fetchPriority: 'high' },
      // phones name the small file directly, the one their <img> takes. The logo keeps the default priority, so the
      // photo, the page's largest paint, wins the connection (final review, 2026-12-11)
      { rel: 'preload', as: 'image', href: '/assets/logo-hero-720-abc.webp', media: '(max-width: 599px)' },
      {
        rel: 'preload',
        as: 'image',
        media: '(min-width: 600px)',
        imageSrcset: '/assets/logo-hero-720-abc.webp 720w, /assets/logo-hero-1280-def.webp 1280w',
        imageSizes: HERO_LOGO_SIZES,
      },
    ])
  })

  it('names the logo with the same sizes the hero image uses', () => {
    // below 600 px the slot is 240px on purpose: even a 3x phone picks the 720 file (Lighthouse check, 2026-12-11)
    expect(HERO_LOGO_SIZES).toBe('(min-width: 1024px) min(44vw, 640px), (min-width: 600px) min(86vw, 560px), 240px')
    expect(LOGO_PRELOAD).toEqual({
      phone: { media: '(max-width: 599px)', file: 'logo-hero-720.webp' },
      wide: { media: '(min-width: 600px)', srcset: [['logo-hero-720.webp', '720w'], ['logo-hero-1280.webp', '1280w']], sizes: HERO_LOGO_SIZES },
    })
  })

  it('fails the build when a logo rendition is missing', () => {
    expect(() => preloadTags([HERO, FONT, PHONE, LOGO_S])).toThrow('preload: no asset for logo-hero-1280.webp')
  })

  it('on any other page it adds nothing', () => {
    const [script] = preloadTags([HERO, FONT, PHONE, ...LOGOS])
    for (const pathname of ['/book', '/consultation', '/sign-in', '/account/appointments', '/admin']) {
      expect(run(script, pathname), pathname).toEqual([])
    }
  })

  it('matches on names when there are no original file names', () => {
    const [script] = preloadTags([{ fileName: 'a/h1.webp', names: ['hero-1.webp'] }, PHONE, FONT, ...LOGOS])
    expect(run(script, '/')[0].href).toBe('/a/h1.webp')
  })

  it('fails the build when a hero photo is missing', () => {
    expect(() => preloadTags([HERO, FONT, ...LOGOS])).toThrow('preload: no asset for hero-2.webp')
  })

  it('does not take a file whose name only ends the same way', () => {
    expect(() => preloadTags([{ fileName: 'x.webp', originalFileNames: ['src/assets/not-hero-1.webp'] }, PHONE, FONT, ...LOGOS])).toThrow(
      'preload: no asset for hero-1.webp',
    )
  })

  it('lists the hero photos first, then the font', () => {
    expect(PRELOADS.map((p) => p.file)).toEqual(['hero-1.webp', 'hero-2.webp', 'archivo-latin-wdth-normal.woff2'])
  })
})
