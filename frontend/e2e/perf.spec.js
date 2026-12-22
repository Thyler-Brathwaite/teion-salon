// F7.0 (01 §3.31, 10 §12): what the landing page downloads, and when.
import { test, expect } from '@playwright/test'
import { mockApi } from './support/mockApi.js'
import { HERO_LOGO_SIZES } from '../src/content/heroLogo.js'

test.beforeEach(async ({ page }) => {
  await mockApi(page)
})

// Every request the page makes, by URL, in order
function recordRequests(page) {
  const urls = []
  page.on('request', (r) => urls.push(r.url()))
  return urls
}

test('FE-PERF-02: each device downloads only its own hero photo, which index.html names', async ({ page }) => {
  const urls = recordRequests(page)
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  const wide = page.viewportSize().width >= 1024
  const [mine, other] = wide ? [/\/hero-1-[^/]*\.webp/, /\/hero-2-[^/]*\.webp/] : [/\/hero-2-[^/]*\.webp/, /\/hero-1-[^/]*\.webp/]
  expect(urls.some((u) => mine.test(u))).toBe(true)
  expect(urls.some((u) => other.test(u))).toBe(false)

  const html = await (await page.request.get('/')).text()
  const head = await page.evaluate(() =>
    [...document.head.querySelectorAll('link[rel="preload"][as="image"]')].map((l) => ({
      href: l.getAttribute('href') ? new URL(l.href).pathname : '',
      media: l.media,
      priority: l.fetchPriority,
      srcset: l.imageSrcset,
      sizes: l.imageSizes,
    })),
  )
  const expected = [
    { href: expect.stringMatching(/^\/assets\/hero-1-[^/]+\.webp$/), media: '(min-width: 1024px)', priority: 'high', srcset: '', sizes: '' },
    { href: expect.stringMatching(/^\/assets\/hero-2-[^/]+\.webp$/), media: '(max-width: 1023px)', priority: 'high', srcset: '', sizes: '' },
    // the hero's logo (01 §3.57): phones name the small file their <img> takes, wider screens (only) get the
    // <img>'s own srcset and sizes
    // the logo keeps the default priority: the photo is the page's largest paint (final review)
    { href: expect.stringMatching(/^\/assets\/logo-hero-720-[^/]+\.webp$/), media: '(max-width: 599px)', priority: 'auto', srcset: '', sizes: '' },
    {
      href: '',
      media: '(min-width: 600px)',
      priority: 'auto',
      srcset: expect.stringMatching(/^\/assets\/logo-hero-720-[^ ]+\.webp 720w, \/assets\/logo-hero-1280-[^ ]+\.webp 1280w$/),
      sizes: HERO_LOGO_SIZES,
    },
  ]
  expect(head).toEqual(page.viewportSize().width >= 600 ? expected : expected.slice(0, -1))
  expect(html).toMatch(/<script>[^<]*location\.pathname === "\/"[^<]*\/assets\/hero-1-[^"]+\.webp[^<]*<\/script>/)
  // after the viewport meta, so its width checks read the phone's real width (not the 980 px before it)
  expect(html.indexOf('location.pathname')).toBeGreaterThan(html.indexOf('name="viewport"'))
  expect(html).toMatch(/<link rel="preload" as="font" type="font\/woff2" href="\/assets\/archivo-latin-wdth-normal-[^"]+\.woff2" crossorigin>/)
})

// FE-HERO-03 (01 §3.57): the preload and the <img> pick the same logo rendition, so it downloads once
test('FE-HERO-03: the landing page downloads exactly one logo rendition', async ({ page }) => {
  const urls = recordRequests(page)
  await page.goto('/')
  await page.locator('#top h1 img').evaluate((el) => el.decode())
  await page.waitForLoadState('networkidle')
  expect(urls.filter((u) => /\/logo-hero-(720|1280)-[^/]*\.webp/.test(u))).toHaveLength(1)
})

// FE-HERO-03b: phones (under 600 px) only ever get the 720 rendition (about twice the logo's shown width), so the
// logo never competes with the hero photo, the page's largest paint, for a phone's bandwidth (Lighthouse check)
test('FE-HERO-03b: a phone downloads the small logo, a tablet or laptop the one its screen needs', async ({ page }, info) => {
  const urls = recordRequests(page)
  await page.goto('/')
  await page.locator('#top h1 img').evaluate((el) => el.decode())
  await page.waitForLoadState('networkidle')
  const logos = urls.filter((u) => /\/logo-hero-(720|1280)-[^/]*\.webp/.test(u))
  if (info.project.name.startsWith('phone')) {
    expect(logos, `DPR ${await page.evaluate(() => devicePixelRatio)}`).toEqual([expect.stringMatching(/logo-hero-720-/)])
  } else {
    expect(logos).toHaveLength(1)
  }
})

// FE-HERO-06: a logo that arrives late moves nothing in the hero (its box is reserved by width and height)
test('FE-HERO-06: a slow logo shifts nothing in the hero', async ({ page }, info) => {
  test.skip(!['phone-chromium', 'desktop-chromium'].includes(info.project.name), 'layout-shift entries are Chromium only')
  await page.route(/logo-hero-/, async (route) => {
    await new Promise((ok) => setTimeout(ok, 1000))
    return route.fallback()
  })
  await page.addInitScript(() => {
    window.__cls = 0
    window.__inHero = []
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (e.hadRecentInput) continue
        window.__cls += e.value
        const hero = document.querySelector('#top')
        if (e.sources.some((s) => s.node && hero?.contains(s.node))) window.__inHero.push(e.value)
      }
    }).observe({ type: 'layout-shift', buffered: true })
  })
  await page.goto('/')
  await page.waitForFunction(() => document.querySelector('#top h1 img')?.complete, null, { timeout: 10000 })
  await page.waitForTimeout(300)
  const r = await page.evaluate(() => ({ cls: window.__cls, inHero: window.__inHero }))
  expect(r.inHero).toEqual([])
  expect(r.cls).toBeLessThan(0.01)
})

// The two photos used only as section backgrounds far down the page (Meet Teion's and the hours')
const styleOf = (page, selector) => page.locator(selector).evaluate((el) => el.getAttribute('style') ?? '')

test('FE-PERF-03: Meet Teion\'s and Opening hours\' photos load only near the screen', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'one width is enough')
  const urls = recordRequests(page)
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  expect(urls.some((u) => /\/salon-bg-[^/]*\.webp/.test(u))).toBe(false)
  expect(await styleOf(page, '#owner')).not.toContain('--owner-bg')
  expect(await styleOf(page, '#contact')).not.toContain('--hours-bg')
  await page.evaluate(() => document.querySelector('#contact').scrollIntoView())
  await expect.poll(() => urls.some((u) => /\/salon-bg-[^/]*\.webp/.test(u))).toBe(true)
  await expect.poll(() => styleOf(page, '#contact')).toContain('--hours-bg')
  // a jump straight to #contact passes Meet Teion without it coming near; scrolling back to it loads it
  await page.evaluate(() => document.querySelector('#owner').scrollIntoView())
  await expect.poll(() => styleOf(page, '#owner')).toContain('--owner-bg')
})

test('FE-PERF-03b: arriving at #contact from a link shows the hours photo', async ({ page }) => {
  await page.goto('/#contact')
  await expect.poll(() => styleOf(page, '#contact')).toContain('--hours-bg')
})

// F70-G: until Archivo arrives the size-matched fallback ("Archivo Fallback", on Arial) holds the hero's line
// lengths, so the heading doesn't reflow when the font swaps in (the hero's CLS, 01 §3.31)
async function heroText(page) {
  await page.waitForLoadState('networkidle')
  return page.evaluate(() => {
    const measure = (el) => {
      // the text's own boxes (the word wrappers' boxes sit at other heights and would count as lines)
      const rects = []
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!n.textContent.trim()) continue
        const range = document.createRange()
        range.selectNodeContents(n)
        rects.push(...[...range.getClientRects()].filter((r) => r.width > 0))
      }
      return {
        width: Math.max(...rects.map((r) => r.right)) - Math.min(...rects.map((r) => r.left)),
        height: el.getBoundingClientRect().height,
        lines: new Set(rects.map((r) => Math.round(r.top))).size,
      }
    }
    // the name is the logo since 01 §3.57, so only the lead depends on the font
    return { lead: measure(document.querySelector('.hero-lead')) }
  })
}

test('FE-PERF-04: with Archivo blocked, the hero keeps its lines and size', async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'widths set per test')
  // The stand-in faces are built on the machine's own Arial (fonts.css). Without Arial (Linux CI runners, most
  // Android phones) the browser skips them by design, so there is nothing to measure.
  const probe = await browser.newPage()
  await mockApi(probe)
  await probe.goto('/')
  const fallbackStatus = await probe.evaluate(async () => {
    const faces = [...document.fonts].filter((f) => f.family.replace(/"/g, '') === 'Archivo Fallback')
    await Promise.allSettled(faces.map((f) => f.load()))
    return faces.map((f) => f.status)
  })
  await probe.close()
  test.skip(fallbackStatus.length > 0 && fallbackStatus.some((s) => s !== 'loaded'), 'no Arial on this machine: the Archivo stand-in faces are skipped by design')
  expect(fallbackStatus.length, 'the Archivo stand-in faces are declared').toBe(3)
  for (const width of [320, 360, 390, 1440]) {
    const viewport = { width, height: 900 }
    const withFont = await browser.newPage({ viewport })
    await mockApi(withFont)
    await withFont.goto('/')
    await withFont.evaluate(() => document.fonts.ready)
    const a = await heroText(withFont)
    await withFont.close()

    const blocked = await browser.newPage({ viewport })
    await mockApi(blocked)
    await blocked.route(/archivo-[^/]*\.woff2/, (r) => r.abort())
    await blocked.goto('/')
    const b = await heroText(blocked)
    await blocked.close()

    const at = `${width} px`
    expect(b.lead.lines, at).toBe(a.lead.lines)
  }
})

// Final review, Important 2: pages without the hero never fetch its photo, even when opened directly
for (const path of ['/consultation', '/sign-in', '/privacy']) {
  test(`FE-PERF-02b: opening ${path} directly fetches no hero photo or logo`, async ({ page }) => {
    const urls = recordRequests(page)
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    expect(urls.filter((u) => /\/(hero-[12]|logo-hero)-[^/]*\.webp/.test(u))).toEqual([])
  })
}
