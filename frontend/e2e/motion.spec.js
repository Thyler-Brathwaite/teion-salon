import { test, expect, chromium } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { mockApi } from './support/mockApi.js'
import { teionServicesFixture } from '../test/support/fixtures/services.js'

// Landing motion (F2 Task 11, 09 §14). The rest of the suite runs with reduced motion (Ruling O); this file opts in.
test.use({ reducedMotion: 'no-preference' })

// The moving parts whose moment waits until they are seen (useReveal; data-moment names them, C5).
const REVEALED = ['gallery-wall', 'hours-today']
const part = (name) => `[data-moment="${name}"]`
// The sections that hold a pinned scene on desktops (FE-MOTION-13/14)
const SCENES = ['#gallery']
const HERO_TEXT = '.hero-mark img, .hero-phrase, .hero-lead, .hero-actions'

// A Wednesday, so today's frame in the hours travels from Monday's cell (on a Monday it has nowhere to go
// and FE-MOTION-10a read it as stuck: tests never depend on today's date). setFixedTime keeps timers running.
const FIXED_NOW = '2026-11-25T14:42:00Z' // Wed 10:42 Trinidad time

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(FIXED_NOW)
  await mockApi(page, { services: teionServicesFixture() })
  // Logs every CSS animation start: the element (as a stable number), its pseudo-element and the animation's name.
  await page.addInitScript(() => {
    const ids = new WeakMap()
    let next = 0
    window.__starts = []
    document.addEventListener(
      'animationstart',
      (e) => {
        if (!ids.has(e.target)) ids.set(e.target, ++next)
        // scroll-linked animations follow the scroll both ways by design, so they start again on every pass
        const anim = e.target
          .getAnimations({ subtree: Boolean(e.pseudoElement) })
          .find((a) => a.animationName === e.animationName && (a.effect.pseudoElement ?? '') === (e.pseudoElement ?? ''))
        const linked = Boolean(anim && !(anim.timeline instanceof DocumentTimeline))
        window.__starts.push({ el: ids.get(e.target), pseudo: e.pseudoElement, name: e.animationName, linked })
      },
      true,
    )
  })
})

async function openLanding(page) {
  await page.goto('/')
  await expect(page.locator('#services .service-card')).toHaveCount(7)
  await expect(page.locator('#contact .hours-week li.is-today')).toHaveCount(1)
  await page.evaluate(() => document.fonts.ready)
}

// Scrolls the whole page in steps of 75 % of the screen, pausing so each section's moment can start. Every
// point of the page passes through the reveal zone (the top 85 % of the screen) at some stop.
async function scrollThrough(page, direction = 'down') {
  const { height, vh } = await page.evaluate(() => ({ height: document.documentElement.scrollHeight, vh: innerHeight }))
  const stops = []
  for (let y = 0; y <= height; y += Math.round(vh * 0.75)) stops.push(y)
  if (direction === 'up') stops.reverse()
  for (const y of stops) {
    await page.evaluate((top) => window.scrollTo(0, top), y)
    await page.waitForTimeout(100)
  }
}

// Text and images in main whose own or inherited opacity is below 1.
function faded() {
  const out = []
  for (const el of document.querySelectorAll('main :is(h1, h2, h3, p, li, img, a)')) {
    let opacity = 1
    for (let n = el; n && n !== document.body; n = n.parentElement) opacity *= parseFloat(getComputedStyle(n).opacity)
    if (opacity < 0.999) out.push(`${el.tagName.toLowerCase()}.${el.className} ${opacity.toFixed(2)}`)
  }
  return out
}

// Layout boxes: a moment that shifted the layout would show here. Each box's place is taken from its own
// section, because a pinned scene (direction B) makes its section taller on desktops and so moves every later
// section (FE-MOTION-13/14 cover that); `scenes` lists the pinned sections, which are left out. Animations are
// suspended while measuring: layout never depends on one, and the boxes are then the layout's own.
function layout(scenes = []) {
  const pause = document.createElement('style')
  pause.textContent = '*, *::before, *::after { animation: none !important; }'
  document.head.append(pause)
  const pinned = (el) => scenes.some((sel) => el.closest(sel))
  const boxes = [...document.querySelectorAll('main section, main section :is(h1, h2, h3, p, li, img, a)')]
    .filter((el) => !pinned(el))
    .map((el) => {
      const section = el.closest('section')
      const r = el.getBoundingClientRect()
      const s = section.getBoundingClientRect()
      const place = el === section ? '' : ` ${Math.round(r.top - s.top)},${Math.round(r.left - s.left)}`
      return `${el.tagName.toLowerCase()}.${el.className}${place} ${el.offsetWidth}x${el.offsetHeight}`
    })
  pause.remove()
  return boxes
}

test('FE-MOTION-01: the hero arrives in one sequence that has ended by 1.2 s, with its name intact', async ({ page }) => {
  await page.goto('/', { waitUntil: 'commit' })
  const hero = page.locator('#top')
  await expect(hero.locator('h1')).toBeAttached()
  // the logo's rise starts once it has loaded (FE-HERO-07)
  await expect(hero.locator('.hero-mark[data-loaded]')).toBeAttached()
  const timings = await hero.evaluate(
    (el, sel) => [...el.querySelectorAll(sel)].map((n) => n.getAnimations().map((a) => a.effect.getComputedTiming().endTime)),
    HERO_TEXT,
  )
  expect(timings).toHaveLength(6) // the logo, three phrases, the lead and the buttons
  for (const ends of timings) {
    expect(ends.length).toBeGreaterThan(0)
    for (const end of ends) expect(end).toBeLessThanOrEqual(1200)
  }
  await page.waitForTimeout(1200)
  const after = await hero.evaluate(
    (el, sel) => [...el.querySelectorAll(sel)].map((n) => ({ opacity: getComputedStyle(n).opacity, running: n.getAnimations().length })),
    HERO_TEXT,
  )
  for (const state of after) expect(state).toEqual({ opacity: '1', running: 0 })
  await expect(page.getByRole('heading', { level: 1, name: "Teion's Salon" })).toBeVisible()
})

for (const [label, height] of [
  ['the device screen', null],
  ['a short screen, 390 px tall (Ruling T)', 390],
]) {
  test(`FE-MOTION-02: each moment plays once per page load, on ${label}`, async ({ page }) => {
    test.slow() // three passes over a phone page about 12,000 px tall
    if (height) await page.setViewportSize({ width: page.viewportSize().width, height })
    await openLanding(page)
    await scrollThrough(page)
    await scrollThrough(page, 'up')
    await scrollThrough(page)
    await page.waitForTimeout(1200)

    const reveal = await page.evaluate(() =>
      Object.fromEntries([...document.querySelectorAll('[data-reveal]')].map((s) => [s.dataset.moment, s.dataset.reveal])),
    )
    expect(reveal).toEqual(Object.fromEntries(REVEALED.map((id) => [id, 'seen'])))

    const starts = (await page.evaluate(() => window.__starts)).filter((s) => !s.linked)
    const counts = new Map()
    for (const s of starts) {
      const key = `${s.el}${s.pseudo}:${s.name}`
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    expect([...counts].filter(([, n]) => n > 1)).toEqual([])

    const count = (name) => starts.filter((s) => s.name === name).length
    expect(count('hero-settle')).toBe(1) // the photo
    // the hero's logo (the section headings stay still, FE-MOTION-15; "Style." follows the scroll)
    expect(count('mask-rise')).toBe(1)
    // three tagline phrases, the lead and the buttons (the service cards deal in with the scroll)
    expect(count('rise')).toBe(5)
    expect(count('marker-slide')).toBe(1) // today's frame in the hours
    expect(count('logo-shine')).toBe(1) // one light across the hero's logo (01 §3.57)
  })
}

// FE-HERO-05 (01 §3.57): as the logo settles, one shine crosses its letters, once; never with reduced motion,
// in print or with forced colours. The shine is masked by the logo's own loaded file.
async function shineState(page) {
  const shine = page.locator('#top .hero-shine')
  await expect(shine).toBeAttached()
  return shine.evaluate((el) => {
    const img = el.closest('.hero-mark').querySelector('img')
    const anims = el.firstElementChild.getAnimations().map((a) => {
      const t = a.effect.getTiming()
      return { name: a.animationName, duration: t.duration, delay: t.delay, iterations: t.iterations }
    })
    return { mask: el.style.getPropertyValue('--logo-mask'), src: img.currentSrc, hidden: el.getAttribute('aria-hidden'), anims }
  })
}

test('FE-HERO-05a: one shine crosses the logo as it arrives, then stops', async ({ page }) => {
  await page.goto('/')
  const r = await shineState(page)
  expect(r.mask).toBe(`url("${r.src}")`)
  expect(r.hidden).toBe('true')
  expect(r.anims).toEqual([{ name: 'logo-shine', duration: 700, delay: 430, iterations: 1 }])
  await page.waitForTimeout(1300)
  const running = await page.locator('#top .hero-shine > span').evaluate((el) => el.getAnimations().length)
  expect(running).toBe(0)
})

test('FE-HERO-05b: with the logo already cached, the shine still plays once', async ({ page }) => {
  await page.goto('/')
  await page.locator('#top h1 img').evaluate((el) => el.decode())
  await page.reload()
  const r = await shineState(page)
  expect(r.anims).toEqual([{ name: 'logo-shine', duration: 700, delay: 430, iterations: 1 }])
})

// FE-HERO-07 (final review): the logo rises when it has loaded, not on a fixed clock, so a slow logo still rises in
// instead of popping in after its rise; until then it waits hidden inside its mask
test('FE-HERO-07: a slow logo waits in its mask, then rises once it is in', async ({ page }) => {
  await page.route(/logo-hero-/, async (route) => {
    await new Promise((ok) => setTimeout(ok, 1000))
    return route.fallback()
  })
  // not 'load': that event waits for the slow logo itself, and the check below would come too late
  await page.goto('/', { waitUntil: 'commit' })
  const img = page.locator('#top h1 img')
  await expect(img).toBeAttached()
  const before = await img.evaluate((el) => ({ loaded: el.closest('.hero-mark').hasAttribute('data-loaded'), translate: getComputedStyle(el).translate, anims: el.getAnimations().length }))
  expect(before).toEqual({ loaded: false, translate: '0px 105%', anims: 0 })
  await expect(page.locator('#top .hero-mark[data-loaded]')).toBeAttached({ timeout: 10000 })
  expect(await img.evaluate((el) => el.getAnimations().map((a) => a.animationName))).toEqual(['mask-rise'])
  await page.waitForTimeout(900)
  expect(await img.evaluate((el) => ({ translate: getComputedStyle(el).translate, anims: el.getAnimations().length }))).toEqual({ translate: 'none', anims: 0 })
})

test.describe('FE-HERO-05c: with reduced motion the logo is simply there', () => {
  test.use({ reducedMotion: 'reduce' })
  test('no shine and no rise', async ({ page }) => {
    await page.goto('/')
    const img = page.locator('#top h1 img')
    await img.evaluate((el) => el.decode())
    await expect(page.locator('#top .hero-shine')).toBeAttached()
    expect(await page.locator('#top .hero-shine').evaluate((el) => getComputedStyle(el).display)).toBe('none')
    expect(await img.evaluate((el) => el.getAnimations().length)).toBe(0)
  })
})

test('FE-HERO-05d: in print and with forced colours there is no shine, and the logo shows', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#top .hero-shine')).toBeAttached()
  for (const media of [{ media: 'print' }, { media: 'screen', forcedColors: 'active' }]) {
    await page.emulateMedia(media)
    const r = await page.locator('#top .hero-mark').evaluate((mark) => ({
      shine: getComputedStyle(mark.querySelector('.hero-shine')).display,
      img: mark.querySelector('img').checkVisibility(),
    }))
    expect(r, JSON.stringify(media)).toEqual({ shine: 'none', img: true })
  }
})

// A rotated phone or a resized window crosses breakpoints; nothing that has played may start again
// (final review, Important 3: Meet Teion's rule switched keyframes at 768 px and replayed).
test('FE-MOTION-11: after every moment has played, resizing across 1024, 900 and 768 px starts none again', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'resizes the desktop window')
  await openLanding(page)
  await scrollThrough(page)
  await page.waitForTimeout(1200)
  const entrances = () => page.evaluate(() => window.__starts.filter((s) => !s.linked))
  const before = (await entrances()).length
  for (const width of [1000, 850, 700, 1100, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.waitForTimeout(800)
  }
  expect((await entrances()).slice(before).map((s) => `${s.name}${s.pseudo}`)).toEqual([])
})

// Back must return the reader to their place, which <ScrollRestoration> restores; the landing must not
// scroll to the section over it, with or without a glide (final review, Important 1).
test('FE-MOTION-12: Back to /#services puts the reader back where they were', async ({ page }) => {
  await page.goto('/#services')
  await expect(page.locator('#services .service-card')).toHaveCount(7)
  await page.waitForFunction(() => document.readyState === 'complete')
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(300)
  const saved = await page.evaluate(() => {
    const top = document.getElementById('services').getBoundingClientRect().top + window.scrollY
    window.scrollTo(0, top + 300)
    return Math.round(window.scrollY)
  })
  await page.waitForTimeout(200)
  // a DOM click, so nothing scrolls the link into view first
  await page.locator('#services').getByRole('link', { name: 'Book a consultation' }).evaluate((a) => a.click())
  await expect(page).toHaveURL(/\/consultation$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/#services$/)
  await page.waitForTimeout(1200)
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - saved)).toBeLessThanOrEqual(2)
})

// FE-MOTION-12, past the scenes (Review Focus 4): a hash link below both scenes lands under the header, and
// Back from a page opened there returns to the same place
test('FE-MOTION-12: past the pinned scenes, /#how-booking-works lands under the header and Back keeps the place', async ({ page }) => {
  await page.goto('/#how-booking-works')
  await expect(page.locator('#services .service-card')).toHaveCount(7)
  await page.waitForFunction(() => document.readyState === 'complete')
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(1200)
  const gap = await page.evaluate(
    () => document.querySelector('#how-booking-works').getBoundingClientRect().top - document.querySelector('header').getBoundingClientRect().bottom,
  )
  expect(gap).toBeGreaterThanOrEqual(-1)
  expect(gap).toBeLessThanOrEqual(24)
  const saved = await page.evaluate(() => {
    window.scrollTo(0, window.scrollY + 200)
    return Math.round(window.scrollY)
  })
  await page.waitForTimeout(200)
  await page.locator('#how-booking-works').getByRole('link', { name: 'Book a consultation' }).evaluate((a) => a.click())
  await expect(page).toHaveURL(/\/consultation$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/#how-booking-works$/)
  await page.waitForTimeout(1200)
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - saved)).toBeLessThanOrEqual(2)
})

// Freezes every running entrance animation (not the scroll-linked ones) at its start, middle and end, and
// returns the animated values: a value that can't interpolate flips at the halfway point instead of moving.
function sampleMoments() {
  const rows = []
  for (const a of document.getAnimations()) {
    if (!(a.timeline instanceof DocumentTimeline) || !a.animationName) continue
    a.pause()
    const { delay, duration } = a.effect.getComputedTiming()
    const { target, pseudoElement } = a.effect
    const props = [...new Set(a.effect.getKeyframes().flatMap((k) => Object.keys(k)))].filter(
      (p) => !['offset', 'computedOffset', 'easing', 'composite'].includes(p),
    )
    const at = (t) => {
      a.currentTime = t
      const cs = getComputedStyle(target, pseudoElement)
      return props.map((p) => cs[p]).join(' | ')
    }
    rows.push({
      name: `${a.animationName} on ${target.className || target.tagName}${pseudoElement ?? ''}`,
      start: at(delay),
      middle: at(delay + duration / 2),
      end: at(delay + duration - 1),
    })
  }
  return rows
}

test('FE-MOTION-10a: every moment moves: halfway through, each animated value is between its start and its end', async ({ page }, info) => {
  test.skip(info.project.name === 'tablet-chromium', 'phone and desktop sizes')
  await page.goto('/', { waitUntil: 'commit' })
  await expect(page.locator('#top h1')).toBeAttached()
  const rows = await page.evaluate(sampleMoments)
  await page.evaluate(() => document.getAnimations().forEach((a) => a.finish()))
  await expect(page.locator('#services .service-card')).toHaveCount(7)
  for (const id of REVEALED) {
    await page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'center' }), part(id))
    await page.waitForFunction((s) => document.querySelector(s).dataset.reveal === 'seen', part(id))
    rows.push(...(await page.evaluate(sampleMoments)))
    await page.evaluate(() =>
      document.getAnimations().forEach((a) => {
        if (a.timeline instanceof DocumentTimeline) a.finish()
      }),
    )
  }
  // the hero's eight, today's frame and the wall's arrival (the rest follow the scroll since direction B)
  expect(rows.length).toBeGreaterThanOrEqual(10)
  const stuck = rows.filter((r) => r.middle === r.start || r.middle === r.end).map((r) => `${r.name}: ${r.start} → ${r.middle} → ${r.end}`)
  expect(stuck).toEqual([])
})

// Direction B (OD-32): the scroll-linked effects. Each row names the first element matching `selector`, an
// optional pseudo-element and the computed property that moves. pinnedOnly rows run where the scenes pin
// (1024 x 720 and up), desktopOnly rows from 1024 px wide; keepsEnd rows end somewhere other than the finished
// (reduced-motion) page, e.g. the hero once scrolled away.
const EFFECTS = [
  { name: 'hero-zoom', selector: '#top .hero-photo', prop: 'transform', keepsEnd: true },
  { name: 'hero-dark', selector: '#top .hero-frame', pseudo: '::after', prop: 'opacity', keepsEnd: true },
  { name: 'hero-text', selector: '#top .hero-inner', prop: 'translate', keepsEnd: true },
  { name: 'about-ink', selector: '#about .about-lead .ink-word', prop: 'opacity' },
  { name: 'about-style', selector: '#about .about-mask > span', prop: 'translate' },
  { name: 'services-deal', selector: '#services .service-card', prop: 'transform' },
  { name: 'owner-wipe', selector: '#owner .owner-img', prop: 'clipPath' },
  { name: 'owner-rule', selector: '#owner .owner-label', pseudo: '::before', prop: 'scale' },
  { name: 'owner-slide', selector: '#owner .owner-text', prop: 'transform', desktopOnly: true },
  { name: 'why-bar', selector: '#why .why-bar', prop: 'scale' },
  { name: 'why-col', selector: '#why .why-col', prop: 'translate' },
  { name: 'why-col-4', selector: '#why .why-col:nth-child(4)', prop: 'translate' },
  { name: 'wall-slide', selector: '#gallery .gallery-wall', prop: 'translate', pinnedOnly: true, keepsEnd: true },
  { name: 'how-rule', selector: '#how-booking-works .how-step', pseudo: '::before', prop: 'scale' },
  { name: 'how-rule-3', selector: '#how-booking-works .how-step:nth-child(3)', pseudo: '::before', prop: 'scale' },
  { name: 'hours-drift', selector: '#contact', pseudo: '::before', prop: 'translate', keepsEnd: true },
  { name: 'final-sweep', selector: '#final', pseudo: '::before', prop: 'clipPath' },
  { name: 'final-rise', selector: '#final .final-btn', prop: 'translate' },
]

// Scrolls from the top to the bottom in steps of 5 % of the screen, reading every effect's value at each stop,
// then reads them again back at the top.
async function sampleAlongScroll(page, effects) {
  const read = (list) =>
    page.evaluate(
      (rows) =>
        Object.fromEntries(
          rows.map((r) => {
            const el = document.querySelector(r.selector)
            return [r.name, el ? getComputedStyle(el, r.pseudo ?? null)[r.prop] : 'missing']
          }),
        ),
      list,
    )
  const { height, vh } = await page.evaluate(() => ({ height: document.documentElement.scrollHeight, vh: innerHeight }))
  const out = Object.fromEntries(effects.map((e) => [e.name, { values: [] }]))
  for (let y = 0; y <= height; y += Math.round(vh * 0.05)) {
    await page.evaluate((top) => window.scrollTo(0, top), y)
    await page.waitForTimeout(30)
    const now = await read(effects)
    for (const e of effects) out[e.name].values.push(now[e.name])
  }
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await page.waitForTimeout(60)
  const bottom = await read(effects)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(60)
  const top = await read(effects)
  for (const e of effects) Object.assign(out[e.name], { bottom: bottom[e.name], backAtTop: top[e.name] })
  return out
}

// Two computed values are the same once every way of writing "no change" reads as none.
function same(a, b) {
  const plain = (v) => {
    const t = String(v).trim()
    if (['none', '1', '1 1', 'matrix(1, 0, 0, 1, 0, 0)'].includes(t)) return 'none'
    // a translate or inset() of zeros, in any units
    if (/^(inset\()?[-\d.\s%a-z]*\)?$/.test(t) && !/^\d+(\.\d+)?$/.test(t)) {
      const nums = [...t.matchAll(/-?[\d.]+/g)].map((m) => Number(m[0]))
      if (nums.length && nums.every((n) => n === 0)) return 'none'
    }
    return t
  }
  return plain(a) === plain(b)
}

function effectsFor(viewport) {
  const desktop = viewport.width >= 1024
  const pinned = desktop && viewport.height >= 720
  return EFFECTS.filter((e) => (!e.pinnedOnly || pinned) && (!e.desktopOnly || desktop))
}

test('FE-MOTION-10b: every scroll-linked effect moves, finishes and reverses', async ({ page }) => {
  test.slow()
  await openLanding(page)
  const supported = await page.evaluate(() => CSS.supports('animation-timeline: view()'))
  test.skip(!supported, 'no scroll-driven animations in this browser: the finished page is shown')
  await page.waitForTimeout(1300)
  const effects = effectsFor(page.viewportSize())
  const samples = await sampleAlongScroll(page, effects)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  // WebKit under load can answer from the old style for a moment: let a frame pass before reading
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  const still = await page.evaluate(
    (rows) => Object.fromEntries(rows.map((r) => [r.name, getComputedStyle(document.querySelector(r.selector), r.pseudo ?? null)[r.prop]])),
    effects,
  )
  const problems = []
  for (const e of effects) {
    const s = samples[e.name]
    const distinct = new Set(s.values).size
    if (distinct < 3) problems.push(`${e.name}: only ${distinct} value(s): ${[...new Set(s.values)].join(' / ')}`)
    if (!same(s.backAtTop, s.values[0])) problems.push(`${e.name}: back at the top it is ${s.backAtTop}, not ${s.values[0]}`)
    if (!e.keepsEnd && !same(s.bottom, still[e.name])) problems.push(`${e.name}: ends at ${s.bottom}, the finished page has ${still[e.name]}`)
  }
  expect(problems).toEqual([])
})

// FE-MOTION-16: About's words fill to full ink by the time they reach the middle of the screen
test("FE-MOTION-16: About's words are full ink above the middle of the screen", async ({ page }) => {
  await openLanding(page)
  test.skip(!(await page.evaluate(() => CSS.supports('animation-timeline: view()'))), 'no scroll-driven animations')
  await page.evaluate(() => {
    const p = document.querySelector('#about .about-lead')
    window.scrollTo(0, p.getBoundingClientRect().top + window.scrollY - innerHeight * 0.4)
  })
  await page.waitForTimeout(150)
  const words = await page.evaluate(() =>
    [...document.querySelectorAll('#about .about-lead .ink-word')].map((w) => {
      const r = w.getBoundingClientRect()
      return { text: w.textContent, centre: (r.top + r.bottom) / 2, opacity: Number(getComputedStyle(w).opacity), vh: innerHeight }
    }),
  )
  const above = words.filter((w) => w.centre < w.vh / 2)
  expect(above.length).toBeGreaterThan(3)
  expect(above.filter((w) => w.opacity < 1).map((w) => `${w.text} ${w.opacity}`)).toEqual([])
  const last = words.at(-1)
  if (last.centre > last.vh * 0.6 && last.centre < last.vh) expect(last.opacity).toBeLessThan(1)
})

// FE-MOTION-18 (Review Focus 1): a link inside a part that moves with the scroll is visible and clickable
// wherever focusing it scrolls the page
test('FE-MOTION-18: a focused link inside a moving part is visible and clickable', async ({ page }) => {
  await openLanding(page)
  for (const sel of ['#services .service-card-book', '#owner .btn', '#final .final-btn']) {
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.waitForTimeout(100)
    await page.locator(sel).first().focus()
    await page.waitForTimeout(150)
    const state = await page.locator(sel).first().evaluate((el) => {
      let faded = null
      for (let n = el; n && n !== document.body; n = n.parentElement) if (getComputedStyle(n).opacity !== '1') faded = n.className
      const r = el.getBoundingClientRect()
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      return { faded, onTop: el.contains(hit), inView: r.top >= 0 && r.bottom <= innerHeight }
    })
    expect(state, sel).toEqual({ faded: null, onTop: true, inView: true })
  }
})

// Scrolls through a pinned scene's extra length in 10 steps (from where the section meets the header to where
// its end meets the bottom of the screen) and returns the stage's top at each step.
async function scenePinned(page, sectionSel, stageSel) {
  const { from, to } = await page.evaluate((sel) => {
    const el = document.querySelector(sel)
    const top = el.getBoundingClientRect().top + window.scrollY
    return { from: top - 64, to: top + el.offsetHeight - innerHeight }
  }, sectionSel)
  const tops = []
  for (let i = 0; i <= 10; i++) {
    await page.evaluate((y) => window.scrollTo(0, y), Math.round(from + ((to - from) * i) / 10))
    await page.waitForTimeout(60)
    tops.push(await page.evaluate((sel) => document.querySelector(sel).getBoundingClientRect().top, stageSel))
  }
  return tops
}

// FE-MOTION-13 (direction B): on a desktop the scenes hold their stage under the header while they play
// OD-32, owner 2026-11-07: Why Teion's no longer holds (it read like the end of the page). Its four reasons
// slide up into place one after another as the section scrolls in, and the section is never taller than its
// content, at any size.
test("FE-MOTION-23: Why Teion's never holds, and its reasons arrive one after another", async ({ page }) => {
  test.slow() // samples the whole page
  await openLanding(page)
  const why = () => page.evaluate(() => document.querySelector('#why').offsetHeight)
  const moving = await why()
  if (await page.evaluate(() => CSS.supports('animation-timeline: view()'))) {
    const rows = EFFECTS.filter((e) => e.name.startsWith('why-col'))
    const samples = await sampleAlongScroll(page, rows)
    const starts = (v) => v.findIndex((x) => x !== v[0])
    const first = starts(samples['why-col'].values)
    const fourth = starts(samples['why-col-4'].values)
    expect(first).toBeGreaterThan(-1)
    expect(fourth).toBeGreaterThan(first)
  }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect(moving).toBe(await why())
})

test('FE-MOTION-13: the gallery wall holds and slides sideways until its last photo is in view', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'the scenes pin from 1024 x 720')
  await openLanding(page)
  test.skip(!(await page.evaluate(() => CSS.supports('animation-timeline: view()'))), 'no scroll-driven animations')
  const tops = await scenePinned(page, '#gallery .gallery-scene', '#gallery .gallery-stage')
  const drift = tops.slice(1, 9).filter((t) => Math.abs(t - 64) > 1)
  expect(drift, tops.join(', ')).toEqual([])
  // scenePinned ends where the scene's end meets the bottom of the screen: the slide has finished
  const last = await page.evaluate(() => {
    const r = document.querySelector('#gallery .gallery-wall img:last-child').getBoundingClientRect()
    return { left: r.left, right: r.right, vw: document.documentElement.clientWidth }
  })
  expect(last.left).toBeGreaterThanOrEqual(0)
  expect(last.right).toBeLessThanOrEqual(last.vw)
})

// FE-MOTION-19 (Review Focus 3): crossing 1024 px inside the scene leaves no stale slide and no sideways page
test('FE-MOTION-19: resizing across 1024 px inside the gallery scene keeps the page whole', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'resizes the desktop window')
  await openLanding(page)
  test.skip(!(await page.evaluate(() => CSS.supports('animation-timeline: view()'))), 'no scroll-driven animations')
  const sceneHeight = () => page.evaluate(() => document.querySelector('#gallery .gallery-scene').offsetHeight)
  const before = await sceneHeight()
  await page.evaluate(() => {
    const el = document.querySelector('#gallery .gallery-scene')
    window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY + el.offsetHeight / 3)
  })
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  expect(await wide()).toBeLessThanOrEqual(0)
  await page.setViewportSize({ width: 900, height: 900 })
  await page.waitForTimeout(400)
  expect(await wide()).toBeLessThanOrEqual(0)
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('#gallery .gallery-wall')).display)).not.toBe('flex')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForTimeout(400)
  expect(await wide()).toBeLessThanOrEqual(0)
  expect(Math.abs((await sceneHeight()) - before)).toBeLessThanOrEqual(2)
})

// FE-MOTION-17: How booking works' three rules draw one after another as the steps scroll in
test("FE-MOTION-17: the steps' rules draw in turn", async ({ page }) => {
  test.slow() // samples the whole page, about 300 stops on a phone
  await openLanding(page)
  test.skip(!(await page.evaluate(() => CSS.supports('animation-timeline: view()'))), 'no scroll-driven animations')
  const rows = EFFECTS.filter((e) => e.name.startsWith('how-rule'))
  const samples = await sampleAlongScroll(page, rows)
  const first = samples['how-rule'].values
  const third = samples['how-rule-3'].values
  const firstDone = first.indexOf(first.at(-1))
  const thirdStarts = third.findIndex((v) => v !== third[0])
  expect(thirdStarts).toBeGreaterThan(-1)
  expect(thirdStarts).toBeGreaterThan(firstDone)
})

// FE-MOTION-20: the final band's gold sweeps in over bone, never black, so its black text reads mid-sweep
test("FE-MOTION-20: the final band's text is readable mid-sweep", async ({ page }) => {
  await openLanding(page)
  test.skip(!(await page.evaluate(() => CSS.supports('animation-timeline: view()'))), 'no scroll-driven animations')
  await page.evaluate(() => {
    const el = document.querySelector('#final')
    window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - innerHeight * 0.8)
  })
  await page.waitForTimeout(150)
  const { ground, bone, sweep } = await page.evaluate(() => {
    const probe = document.createElement('div')
    probe.style.background = 'var(--bone)'
    document.body.append(probe)
    const bone = getComputedStyle(probe).backgroundColor
    probe.remove()
    const el = document.querySelector('#final')
    return { ground: getComputedStyle(el).backgroundColor, bone, sweep: getComputedStyle(el, '::before').clipPath }
  })
  expect(ground).toBe(bone)
  expect(sweep).toMatch(/^inset\(0(px)? [1-9]/) // part-way: some of the band is still to fill
})

// FE-MOTION-21 (final review, Important 1): as the hero recedes, its buttons lag behind the page but never
// past the hero's own bottom, so a button that takes focus (Shift+Tab from About) is never cut off or covered
for (const size of [null, { width: 1280, height: 650 }]) {
  test(`FE-MOTION-21: the hero's buttons stay inside the hero while it recedes${size ? ' (1280 x 650)' : ''}`, async ({ page }, info) => {
    test.skip(Boolean(size) && info.project.name !== 'desktop-chromium', 'a short laptop window')
    if (size) await page.setViewportSize(size)
    await openLanding(page)
    test.skip(!(await page.evaluate(() => CSS.supports('animation-timeline: view()'))), 'no scroll-driven animations')
    await page.waitForTimeout(1300)
    const past = []
    const height = await page.evaluate(() => document.querySelector('#top').offsetHeight)
    for (let y = 0; y <= height; y += Math.round(height / 20)) {
      await page.evaluate((top) => window.scrollTo(0, top), y)
      await page.waitForTimeout(30)
      const over = await page.evaluate(() => {
        const hero = document.querySelector('#top').getBoundingClientRect()
        const actions = document.querySelector('#top .hero-actions').getBoundingClientRect()
        return actions.bottom - hero.bottom
      })
      if (over > 0.5) past.push(`at ${y}: ${over.toFixed(1)} px past`)
    }
    expect(past).toEqual([])
  })
}

// Final review (re-graded Important): on a tall window the page ends before a cover-based range would, so the
// final band's sweep and rise must finish once the band is fully on screen
test('FE-MOTION-22: on a tall window the final band finishes its sweep and rise at the page bottom', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'a tall desktop window')
  await page.setViewportSize({ width: 1440, height: 1400 })
  await openLanding(page)
  test.skip(!(await page.evaluate(() => CSS.supports('animation-timeline: view()'))), 'no scroll-driven animations')
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await page.waitForTimeout(300)
  const end = await page.evaluate(() => ({
    sweep: getComputedStyle(document.querySelector('#final'), '::before').clipPath,
    rise: getComputedStyle(document.querySelector('#final .final-btn')).translate,
  }))
  expect(same(end.sweep, 'none'), end.sweep).toBe(true)
  expect(same(end.rise, 'none'), end.rise).toBe(true)
})

// Final review minor: a step's rule is a border wherever backgrounds are dropped (print, forced colours)
for (const mode of ['print', 'forced-colors']) {
  test(`FE-MOTION-24: How booking works keeps its step rules in ${mode}`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'one size is enough')
    await openLanding(page)
    await page.emulateMedia(mode === 'print' ? { media: 'print' } : { forcedColors: 'active' })
    const rule = await page.evaluate(() => {
      const step = document.querySelector('#how-booking-works .how-step')
      return { border: getComputedStyle(step).borderTopWidth, layer: getComputedStyle(step, '::before').display }
    })
    expect(rule).toEqual({ border: '4px', layer: 'none' })
  })
}

// FE-MOTION-14 (Review Focus 2): where the scenes don't pin (phones, tablets, short laptop windows) a scene
// section is exactly as tall as with reduced motion
test('FE-MOTION-14: below the pinning size a scene section is no taller than its content', async ({ page }, info) => {
  if (info.project.name === 'desktop-chromium') await page.setViewportSize({ width: 1280, height: 650 })
  await openLanding(page)
  const heights = () => page.evaluate((sels) => sels.map((s) => document.querySelector(s).offsetHeight), SCENES)
  const moving = await heights()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect(moving).toEqual(await heights())
})

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' })

  test('FE-MOTION-03: nothing animates and nothing is held back', async ({ page }) => {
    await openLanding(page)
    await scrollThrough(page)
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
    expect(await page.evaluate(() => window.__starts.length)).toBe(0)
    await expect(page.locator('[data-reveal]')).toHaveCount(0)
    expect(await page.evaluate(faded)).toEqual([])
  })
})

test('FE-MOTION-04: without IntersectionObserver nothing is ever hidden (Ruling N)', async ({ page }) => {
  await page.addInitScript(() => {
    delete window.IntersectionObserver
  })
  await openLanding(page)
  await page.waitForTimeout(1300) // the hero's own sequence, which needs no observer
  await scrollThrough(page)
  await page.waitForTimeout(300)
  await expect(page.locator('[data-reveal]')).toHaveCount(0)
  expect(await page.evaluate(faded)).toEqual([])
})

// One page load, so fonts and data are the same in every measurement (Ruling X): with the sections below the
// hero still held back (once the hero's own sequence has ended), after every moment has played, and with
// reduced motion switched on, which turns all the motion CSS off.
test('FE-MOTION-05: motion shifts nothing: every box has the same place and size as with reduced motion', async ({ page }) => {
  await openLanding(page)
  await page.waitForTimeout(1300)
  const vp = page.viewportSize()
  const scenes = vp.width >= 1024 && vp.height >= 720 ? SCENES : []
  const held = await page.evaluate(layout, scenes)
  await scrollThrough(page)
  await page.waitForTimeout(1500)
  const played = await page.evaluate(layout, scenes)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const still = await page.evaluate(layout, scenes)
  expect(held).toEqual(still)
  expect(played).toEqual(still)
})

test('FE-MOTION-06: during the hero sequence nothing covers the Book button, and it can be clicked', async ({ page }) => {
  await page.goto('/', { waitUntil: 'commit' })
  const book = page.locator('#top').getByRole('link', { name: 'Book an appointment' })
  await expect(book).toBeAttached()
  await page.waitForTimeout(200)
  const onTop = await book.evaluate((a) => {
    const r = a.getBoundingClientRect()
    return a.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
  })
  expect(onTop).toBe(true)
  await book.click()
  await expect(page).toHaveURL(/\/(book|sign-in)/)
})

test('FE-MOTION-07: once the motion has settled, axe finds no serious or critical issues', async ({ page }, info) => {
  test.skip(info.project.name === 'tablet-chromium', 'phone and desktop sizes, as FE-A11Y-03')
  await openLanding(page)
  await scrollThrough(page)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(1500)
  const blockingIn = (results) =>
    results.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
  // About's words below the middle of the screen are faint until they rise to it (direction B, spec rule 4),
  // so they are checked separately, once the page has passed them and they are full ink
  expect(blockingIn(await new AxeBuilder({ page }).exclude('.ink-word').analyze())).toEqual([])
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await page.waitForTimeout(300)
  expect(blockingIn(await new AxeBuilder({ page }).include('#about').analyze())).toEqual([])
})

test('FE-MOTION-08: the hero photo drifts with the scroll; the gallery wall slides only where the scenes pin', async ({ page }) => {
  await openLanding(page)
  const supported = await page.evaluate(() => CSS.supports('animation-timeline: view()'))
  test.skip(!supported, 'no scroll-driven animations in this browser: the depth effects are simply off')

  await page.evaluate(() => window.scrollTo(0, 400))
  await expect.poll(() => page.locator('#top .hero-photo').evaluate((el) => getComputedStyle(el).translate)).not.toBe('none')

  // direction B: the columns no longer drift; from 1024 x 720 the wall slides instead (FE-MOTION-13)
  const wall = page.locator('#gallery .gallery-wall')
  const names = await wall.evaluate((el) => [el, ...el.querySelectorAll('img')].flatMap((n) => n.getAnimations().map((a) => a.animationName)))
  expect(names).not.toContain('gallery-drift')
  const { width, height } = page.viewportSize()
  expect(names.includes('wall-slide')).toBe(width >= 1024 && height >= 720)
})

test('FE-MOTION-09: the Services link glides to its section and lands under the header', async ({ browserName, viewport, baseURL }) => {
  test.skip(browserName !== 'chromium' || (viewport?.width ?? 0) < 1088, 'the header links show on desktop; Chromium only')
  // Playwright's headless Chromium never animates a smooth scroll (even a plain smooth scrollTo lands at
  // once), so this test launches its own Chromium with smooth scrolling on (Ruling W).
  const browser = await chromium.launch({ args: ['--enable-smooth-scrolling'] })
  try {
    const page = await browser.newPage({ baseURL, viewport, reducedMotion: 'no-preference' })
    await mockApi(page, { services: teionServicesFixture() })
    await glidesToServices(page)
  } finally {
    await browser.close()
  }
})

async function glidesToServices(page) {
  await openLanding(page)
  // Samples scrollY on every frame for 2 s: a glide passes through many positions, a jump through none.
  await page.evaluate(() => {
    window.__ys = []
    const t0 = performance.now()
    const tick = () => {
      window.__ys.push(window.scrollY)
      if (performance.now() - t0 < 2000) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Services' }).click()
  await expect(page).toHaveURL(/\/#services$/)
  await page.waitForTimeout(2100)
  const ys = await page.evaluate(() => window.__ys)
  const end = ys.at(-1)
  expect(end).toBeGreaterThan(0)
  expect(new Set(ys.filter((y) => y > 0 && y < end)).size).toBeGreaterThanOrEqual(3)
  // only ever downwards: the router's jump is never painted before the glide (no flash of the end)
  expect(ys.filter((y, i) => i > 0 && y < ys[i - 1] - 1)).toEqual([])

  const gap = await page.evaluate(() => {
    const header = document.querySelector('header').getBoundingClientRect()
    return document.querySelector('#services').getBoundingClientRect().top - header.bottom
  })
  expect(gap).toBeGreaterThanOrEqual(-1)
  expect(gap).toBeLessThanOrEqual(24)
}

// C5 (01 §3.26): each moment starts while the part that moves is on screen, not when its section's top edge
// arrives (which often left the moving part below the screen). Scrolls in small steps and notes, for every
// part, where its top was when it was marked seen.
test('C5: every moment starts while its moving part is on screen', async ({ page }) => {
  test.slow()
  await openLanding(page)
  const parts = await page.locator('[data-moment]').count()
  expect(parts).toBeGreaterThanOrEqual(2) // the gallery wall and today's frame (P9)
  await page.evaluate(() => {
    window.__firedAt = {}
    const watch = new MutationObserver((records) => {
      for (const r of records) {
        const el = r.target
        if (el.dataset.reveal === 'seen' && !(el.dataset.moment in window.__firedAt)) {
          window.__firedAt[el.dataset.moment] = el.getBoundingClientRect().top / innerHeight
        }
      }
    })
    for (const el of document.querySelectorAll('[data-moment]')) watch.observe(el, { attributes: true, attributeFilter: ['data-reveal'] })
  })
  const { height, vh } = await page.evaluate(() => ({ height: document.documentElement.scrollHeight, vh: innerHeight }))
  for (let y = 0; y <= height; y += Math.round(vh * 0.1)) {
    await page.evaluate((top) => window.scrollTo(0, top), y)
    await page.waitForTimeout(40)
  }
  const fired = await page.evaluate(() => window.__firedAt)
  expect(Object.keys(fired)).toHaveLength(parts)
  const offScreen = Object.entries(fired).filter(([, at]) => at < 0 || at > 0.8).map(([name, at]) => `${name} at ${Math.round(at * 100)} %`)
  expect(offScreen).toEqual([])
})

// FE-MOTION-15 (direction B, OD-32): section headings stay still; nothing in them animates or waits
test('FE-MOTION-15: no section heading animates or is held back', async ({ page }) => {
  await openLanding(page)
  await scrollThrough(page)
  const headings = await page.evaluate(() =>
    [...document.querySelectorAll('main section h2')].map((h) => ({
      text: h.textContent,
      running: h.getAnimations({ subtree: true }).length,
      opacity: getComputedStyle(h).opacity,
    })),
  )
  expect(headings.length).toBeGreaterThanOrEqual(7)
  for (const h of headings) expect(h, h.text).toMatchObject({ running: 0, opacity: '1' })
  await expect(page.locator('.rh-word')).toHaveCount(0)
})

// C7: a settled service card lifts 4 px under a pointer, and gives (0.98) while its Book link is pressed
test('C7: a service card lifts on hover and gives on press', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'hover needs a fine pointer')
  await openLanding(page)
  const card = page.locator('#services .service-card').first()
  await card.scrollIntoViewIfNeeded()
  // no entrance still running (the deal follows the scroll and moves transform, not translate or scale)
  await expect
    .poll(() => card.evaluate((el) => el.getAnimations().filter((a) => a.timeline instanceof DocumentTimeline).length), { timeout: 3000 })
    .toBe(0)
  await card.hover()
  await expect.poll(() => card.evaluate((el) => getComputedStyle(el).translate), { timeout: 2000 }).toBe('0px -4px')
  await card.locator('.service-card-book').hover()
  await page.mouse.down()
  await expect.poll(() => card.evaluate((el) => getComputedStyle(el).scale), { timeout: 2000 }).toBe('0.98')
  await page.mouse.up()
})

// C8: the featured photo opens from a window as the gallery scrolls in (Chromium has scroll timelines)
test('C8: the featured gallery photo opens from a window as it scrolls in', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'scroll-driven animations')
  await openLanding(page)
  const clipAt = async (fromBottom) => {
    await page.evaluate((f) => {
      const el = document.querySelector('.gallery-feature')
      window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - innerHeight * f)
    }, fromBottom)
    await page.waitForTimeout(150)
    return page.evaluate(() => getComputedStyle(document.querySelector('.gallery-feature')).clipPath)
  }
  // a real window while entering; fully open (zero, written 0px or 0%) once well in
  const insets = (clip) => [...clip.matchAll(/(-?[\d.]+)(px|%)/g)].map((m) => Number(m[1]))
  const entering = await clipAt(0.95)
  expect(entering).toMatch(/^inset\(/)
  expect(Math.max(...insets(entering))).toBeGreaterThan(5)
  const open = await clipAt(0.05)
  expect(open).toMatch(/^inset\(/)
  expect(insets(open).every((v) => v === 0)).toBe(true)
})

test('C8: with reduced motion the featured photo is open wherever the page is', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openLanding(page)
  await page.evaluate(() => {
    const el = document.querySelector('.gallery-feature')
    window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - innerHeight * 0.95)
  })
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('.gallery-feature')).clipPath)).toBe('none')
})

// C9 (OD-31): weighted scrolling on desktop only; one wheel step glides over several frames
test('C9: on a desktop the page scrolls with weight; on a phone it does not', async ({ page }, info) => {
  await openLanding(page)
  const phone = info.project.name.startsWith('phone')
  const hasLenis = await page.evaluate(() => document.documentElement.classList.contains('lenis'))
  expect(hasLenis).toBe(!phone && info.project.name !== 'tablet-chromium')
  if (!hasLenis) return
  await page.mouse.move(400, 400)
  await page.mouse.wheel(0, 500)
  await page.waitForTimeout(60)
  const early = await page.evaluate(() => window.scrollY)
  await page.waitForTimeout(900)
  const late = await page.evaluate(() => window.scrollY)
  expect(late).toBeGreaterThan(early)
  expect(late).toBeGreaterThan(400)
})

test('C9: with reduced motion there is no weighted scrolling', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openLanding(page)
  expect(await page.evaluate(() => document.documentElement.classList.contains('lenis'))).toBe(false)
})

// Final review, Important 1: Lenis's momentum must not carry into the next page
test('C9 review: scrolling, then following a link at once, opens the next page at the top', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'Lenis runs on desktops')
  await mockApi(page, { services: teionServicesFixture() })
  await page.goto('/consultation')
  await page.waitForTimeout(800)
  await page.mouse.move(600, 500)
  await page.mouse.wheel(0, 900)
  await page.waitForTimeout(40)
  await page.locator('header.navbar .navbar-logo').click()
  await expect(page.locator('#top h1')).toBeVisible()
  await page.waitForTimeout(800)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
})

// Final review, Important 2: the wheel over a scrollable box (Clerk's settings window, a long note) scrolls the box
test('C9 review: the wheel over a scrollable box scrolls that box, not the page', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'Lenis runs on desktops')
  await openLanding(page)
  await page.evaluate(() => {
    const box = document.createElement('div')
    box.id = 'scroll-box'
    box.style.cssText = 'position:fixed;top:120px;left:120px;width:400px;height:200px;overflow:auto;z-index:999;background:white'
    box.innerHTML = '<div style="height:2000px">long</div>'
    document.body.append(box)
  })
  await page.mouse.move(300, 200)
  await page.mouse.wheel(0, 300)
  await page.waitForTimeout(600)
  const r = await page.evaluate(() => ({ box: document.getElementById('scroll-box').scrollTop, page: window.scrollY }))
  expect(r.box).toBeGreaterThan(0)
  expect(r.page).toBe(0)
})
