// F7.0 (F70-B, F70-G; 10 §12): names the hero photos and the Archivo file in the built index.html, so the
// browser starts them before the JS runs. The hero photo is a CSS background set by React, which the browser
// would otherwise find only after the app has rendered. Each photo carries the same media query as the CSS
// switch (Hero.css, Ruling H), so a device downloads only its own. Dev mode is unchanged.
//
// The same index.html serves every page (and seoPlugin copies it for /consultation), but only the landing page
// shows the hero. So the photos are named by a tiny script at the top of <head> that adds their preloads on `/`
// only, instead of plain tags every page would follow (final review, Important 2). The font is a plain tag:
// every customer page uses Archivo. The hero's logo (01 §3.57) is named by srcset and sizes, the same ones its
// <img> uses, so the browser fetches the one rendition the page will show.
import { HERO_LOGO_SIZES } from '../content/heroLogo.js'

export const PRELOADS = [
  { file: 'hero-1.webp', attrs: { as: 'image' }, after: { media: '(min-width: 1024px)', fetchpriority: 'high' } },
  { file: 'hero-2.webp', attrs: { as: 'image' }, after: { media: '(max-width: 1023px)', fetchpriority: 'high' } },
  { file: 'archivo-latin-wdth-normal.woff2', attrs: { as: 'font', type: 'font/woff2' }, after: { crossorigin: true } },
]

// Phones (under 600 px) name the small file directly, the one their <img> takes (its sizes are capped at 240px
// there); wider screens use the <img>'s own srcset and sizes.
export const LOGO_PRELOAD = {
  phone: { media: '(max-width: 599px)', file: 'logo-hero-720.webp' },
  wide: { media: '(min-width: 600px)', srcset: [['logo-hero-720.webp', '720w'], ['logo-hero-1280.webp', '1280w']], sizes: HERO_LOGO_SIZES },
}

const matches = (name, file) => name === file || name.endsWith('/' + file)

function heroScript(photos, logo) {
  // the photos are the page's largest paint (high priority); the logo keeps the default, so it never slows them
  const list = JSON.stringify([...photos.map((p) => [p.href, p.media, true]), [logo.phone.href, logo.phone.media, false]])
  return (
    `if (location.pathname === "/") { for (const [href, media, high] of ${list}) {` +
    ' const l = document.createElement("link"); l.rel = "preload"; l.as = "image"; l.href = href;' +
    ' l.media = media; if (high) l.fetchPriority = "high"; document.head.append(l) }' +
    // only wider screens get the srcset preload: checked here as well as by its media
    ` if (matchMedia(${JSON.stringify(logo.wide.media)}).matches) {` +
    ' const l = document.createElement("link"); l.rel = "preload"; l.as = "image";' +
    ` l.media = ${JSON.stringify(logo.wide.media)};` +
    ` l.imageSrcset = ${JSON.stringify(logo.wide.srcset)}; l.imageSizes = ${JSON.stringify(logo.wide.sizes)};` +
    ' document.head.append(l) } }'
  )
}

// assets: the bundle's output files ({ fileName, originalFileNames?, names? }). Throws when one is missing, so a
// renamed photo fails the build instead of quietly losing its preload. Returns the hero script, then the font tag.
export function preloadTags(assets) {
  const href = (file) => {
    const asset = assets.find((a) => [...(a.originalFileNames ?? []), ...(a.names ?? [])].some((n) => matches(n, file)))
    if (!asset) throw new Error(`preload: no asset for ${file}`)
    return '/' + asset.fileName
  }
  const found = PRELOADS.map(({ file, attrs, after }) => ({ attrs, after, href: href(file) }))
  const { phone, wide } = LOGO_PRELOAD
  const logo = {
    phone: { href: href(phone.file), media: phone.media },
    wide: { media: wide.media, srcset: wide.srcset.map(([file, w]) => `${href(file)} ${w}`).join(', '), sizes: wide.sizes },
  }
  const photos = found.filter((p) => p.attrs.as === 'image').map((p) => ({ href: p.href, media: p.after.media }))
  const fonts = found.filter((p) => p.attrs.as === 'font')
  return [
    { tag: 'script', children: heroScript(photos, logo), injectTo: 'head-prepend' },
    ...fonts.map(({ attrs, after, href }) => ({ tag: 'link', attrs: { rel: 'preload', ...attrs, href, ...after }, injectTo: 'head-prepend' })),
  ]
}

// The hero script must run after the viewport meta: before it a phone's layout is 980 px wide, so the script's width
// checks (the photos' and logo's media, the logo's matchMedia) would read a wide screen. Placed right after it, the
// script still runs before the stylesheet, which would otherwise hold it back.
export function afterViewport(html, children) {
  const meta = html.match(/<meta name="viewport"[^>]*>/)
  if (!meta) throw new Error('preload: no viewport meta')
  const at = meta.index + meta[0].length
  return `${html.slice(0, at)}<script>${children}</script>${html.slice(at)}`
}

export default function preloadPlugin() {
  return {
    name: 'teion-preload',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.bundle) return undefined
        const [script, ...tags] = preloadTags(Object.values(ctx.bundle))
        return { html: afterViewport(html, script.children), tags }
      },
    },
  }
}
