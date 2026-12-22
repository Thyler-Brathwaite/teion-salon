import { findLeaks } from '../../scripts/check-bundle.mjs'

describe('findLeaks (FE-SHELL-05)', () => {
  it('flags the fake session marker', () => {
    expect(findLeaks([{ path: 'a.js', text: 'x TEION_FAKE_SESSION_DO_NOT_SHIP' }])).toHaveLength(1)
  })
  it('flags a secret key', () => {
    expect(findLeaks([{ path: 'a.js', text: 'k="sk_live_abcdefghij12"' }])).toHaveLength(1)
  })
  it('ignores look-alikes and publishable keys', () => {
    expect(findLeaks([{ path: 'a.js', text: 'mask_url task_id pk_test_abc' }])).toHaveLength(0)
  })
})

// F6 (10 §12, OD-33): the JS that index.html loads before anything else is at most 136 kB gzipped (planned 110)
import { ENTRY_BUDGET, entryScripts } from '../../scripts/check-bundle.mjs'

describe('entry budget (F6, 10 §12, OD-33)', () => {
  it('is 137 kB gzipped (OD-33, raised 1 kB in F7a)', () => {
    expect(ENTRY_BUDGET).toBe(137_000)
  })

  it('counts the entry script and its modulepreloads, nothing lazy and no CSS', () => {
    const html = `<script type="module" crossorigin src="/assets/index-a.js"></script>
      <link rel="modulepreload" crossorigin href="/assets/vendor-b.js">
      <link rel="stylesheet" crossorigin href="/assets/index-c.css">
      <link rel="preload" as="font" href="/assets/archivo.woff2">`
    expect(entryScripts(html)).toEqual(['assets/index-a.js', 'assets/vendor-b.js'])
  })
})

// F7.0 (FE-PERF-02): the built index.html must keep its preloads
import { findPreloads } from '../../scripts/check-bundle.mjs'

describe('findPreloads (FE-PERF-02)', () => {
  // the hero photos are named by the head script, for the landing page only (final review, Important 2)
  const desktop = '<script>if (location.pathname === "/") for (const [href, media] of [["/assets/hero-1-A.webp","(min-width: 1024px)"],'
  const phone = '["/assets/hero-2-B.webp","(max-width: 1023px)"]]) {}</script>'
  const logo = '<script>if (location.pathname === "/") { l.imageSrcset = "/assets/logo-hero-720-D.webp 720w, /assets/logo-hero-1280-E.webp 1280w" }</script>'
  const font = '<link rel="preload" as="font" type="font/woff2" href="/assets/archivo-latin-wdth-normal-C.woff2" crossorigin>'
  it('finds all three', () => {
    expect(findPreloads(`<head>${desktop}${phone}${logo}${font}</head>`)).toEqual({ heroDesktop: true, heroPhone: true, heroLogo: true, font: true })
  })
  it('reports the missing one', () => {
    expect(findPreloads(`<head>${desktop}${font}</head>`)).toEqual({ heroDesktop: true, heroPhone: false, heroLogo: false, font: true })
  })
  it('does not count a photo without its media query', () => {
    expect(findPreloads('<script>["/assets/hero-2-B.webp"]</script>').heroPhone).toBe(false)
  })
  it('does not count a hero photo outside a script', () => {
    expect(findPreloads('<link rel="preload" as="image" href="/assets/hero-2-B.webp" media="(max-width: 1023px)">').heroPhone).toBe(false)
  })
})
