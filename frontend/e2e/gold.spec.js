// Polished gold (01 §3.48; plan docs/superpowers/plans/2026-11-28-polished-gold.md): FE-GOLD-02..04.
import { test, expect } from '@playwright/test'
import { mockApi, signInAs } from './support/mockApi.js'
import { axeSerious } from './support/layoutChecks.js'
import { meAs } from '../test/support/fixtures/me.js'
import { servicesFixture, teionServicesFixture } from '../test/support/fixtures/services.js'

test.beforeEach(async ({ page }) => {
  await mockApi(page, { services: teionServicesFixture() })
})

// The letters that shine (R-C): the hero's phrase boxes, and the black sections' gold headings (the hero's name is
// the logo since 01 §3.57, which carries its own gold).
const LETTERS = ['.hero-phrase', '.services-title', '.owner-title', '.hours-contact-title', '.hours-day:not(.is-closed) .hours-day-name']

async function lettersStyle(page) {
  await page.locator('.hours-day-name').first().waitFor({ state: 'attached' })
  return page.evaluate((selectors) => {
    const out = []
    for (const sel of selectors) {
      const els = [...document.querySelectorAll(sel)]
      if (els.length === 0) out.push({ sel, missing: true })
      for (const el of els) {
        const s = getComputedStyle(el)
        const r = el.getBoundingClientRect()
        out.push({
          sel,
          image: s.backgroundImage,
          clip: s.webkitBackgroundClip || s.backgroundClip,
          color: s.color,
          width: r.width,
          height: r.height,
          inside: r.left >= -0.5 && r.right <= window.innerWidth + 0.5,
        })
      }
    }
    return { out, h1: getComputedStyle(document.querySelector('#top h1')).backgroundImage }
  }, LETTERS)
}

test.describe('with motion on', () => {
  test.use({ reducedMotion: 'no-preference' })

  test('FE-GOLD-02: the gold letters on black are polished, visible after the hero arrives', async ({ page }) => {
    await page.goto('/')
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(1200) // the arrival ends by 1130 ms (09 §14)
    const { out, h1 } = await lettersStyle(page)
    expect(out.filter((e) => e.missing)).toEqual([])
    for (const e of out) {
      expect(e.image, e.sel).toContain('linear-gradient')
      expect(e.clip, e.sel).toBe('text')
      expect(e.color, e.sel).toBe('rgba(0, 0, 0, 0)')
      expect(e.width * e.height, e.sel).toBeGreaterThan(0)
      expect(e.inside, e.sel).toBe(true)
    }
    expect(h1).toBe('none')
    // closed days keep their name in ink, told apart from open days (OpeningHours.css)
    const closed = await page.locator('.hours-day.is-closed .hours-day-name').evaluateAll((els) => els.map((el) => getComputedStyle(el).backgroundImage))
    expect(closed.length).toBeGreaterThan(0)
    for (const image of closed) expect(image).toBe('none')
  })
})

test('FE-GOLD-03: under forced colours the gold letters keep a real colour', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('chromium'), 'forced colours are emulated in Chromium')
  await page.emulateMedia({ forcedColors: 'active' })
  await page.goto('/')
  const { out } = await lettersStyle(page)
  expect(out.filter((e) => e.missing)).toEqual([])
  for (const e of out) expect(e.color, e.sel).not.toBe('rgba(0, 0, 0, 0)')
})

// FE-GOLD-04: the gold surfaces paint the gentle polish over flat gold; small state marks stay flat.
const FLAT_GOLD = 'rgb(240, 187, 13)'

async function paint(page, selector, pseudo = null) {
  return page.locator(selector).first().evaluate((el, p) => {
    const s = getComputedStyle(el, p)
    return { image: s.backgroundImage, color: s.backgroundColor, shadow: s.boxShadow }
  }, pseudo)
}

test.describe('FE-GOLD-04: polished surfaces', () => {
  test('the landing page: sections, a service card and the hero button', async ({ page }) => {
    await page.goto('/')
    await page.locator('.service-card').first().waitFor()
    for (const sel of ['#about', '#how-booking-works', '#final', '.service-card']) {
      const p = await paint(page, sel)
      if (sel === '#final' && p.color !== FLAT_GOLD) continue // with motion the band is bone and its ::before sweeps the gold
      expect(p.image, sel).toContain('linear-gradient')
      expect(p.color, sel).toBe(FLAT_GOLD)
    }
    const btn = await paint(page, '#top .btn-primary')
    expect(btn.image).toContain('linear-gradient')
    expect(btn.color).toBe(FLAT_GOLD)
    expect(btn.shadow).toContain('inset')
    expect(await axeSerious(page)).toEqual([])
  })

  test("the header's Book now, and the phone menu's", async ({ page }, info) => {
    await page.goto('/')
    const nav = await paint(page, '.navbar-book')
    expect(nav.image).toContain('linear-gradient')
    expect(nav.color).toBe(FLAT_GOLD)
    expect(nav.shadow).toContain('inset')
    if (!info.project.name.startsWith('phone')) return
    await page.getByRole('button', { name: 'Menu' }).click()
    await page.locator('.mobile-menu-book').waitFor()
    const menu = await paint(page, '.mobile-menu-book')
    expect(menu.image).toContain('linear-gradient')
    expect(menu.color).toBe(FLAT_GOLD)
    expect(menu.shadow).toContain('inset')
  })

  test('the consultation band', async ({ page }) => {
    await page.goto('/consultation')
    const p = await paint(page, '.consult-band')
    expect(p.image).toContain('linear-gradient')
    expect(p.color).toBe(FLAT_GOLD)
  })

  test('the booking band, with the calendar marks flat', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-11-02T12:00:00Z') })
    await signInAs(page, { id: 'user_new', firstName: 'Shani', lastName: 'Persad' })
    await mockApi(page, { me: meAs('returning'), services: servicesFixture() })
    await page.goto('/book?service=svc-hair-styling')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await page.waitForLoadState('networkidle')
    const band = await paint(page, '.app-band')
    expect(band.image).toContain('linear-gradient')
    expect(band.color).toBe(FLAT_GOLD)
    const key = await paint(page, '.cal-key-limited', '::after')
    expect(key.image).toBe('none')
    expect(key.color).toBe(FLAT_GOLD)
    expect(await axeSerious(page)).toEqual([])
  })

  test.describe('with motion on', () => {
    test.use({ reducedMotion: 'no-preference' })

    test("Final booking's swept layer", async ({ page }) => {
      await page.goto('/')
      const sweeps = await page.evaluate(() => CSS.supports('animation-timeline: view()'))
      test.skip(!sweeps, 'no scroll-driven sweep here: the band itself is gold (covered above)')
      const p = await paint(page, '#final', '::before')
      expect(p.image).toContain('linear-gradient')
      expect(p.color).toBe(FLAT_GOLD)
    })
  })
})

test('FE-GOLD-03b: printed, the gold letters keep a real colour and drop the clipped shine', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('chromium'), 'print media is emulated the same way everywhere; once is enough')
  await page.emulateMedia({ media: 'print' })
  await page.goto('/')
  const { out } = await lettersStyle(page)
  expect(out.filter((e) => e.missing)).toEqual([])
  for (const e of out) {
    expect(e.color, e.sel).not.toBe('rgba(0, 0, 0, 0)')
    expect(e.image, e.sel).toBe('none')
  }
})

// FE-GOLD-05: the clipped shine has room past each side of the text, so a letter drawn past its box (an overhang,
// another engine's metrics) keeps its gold; the margin cancels the padding, so the layout is unchanged.
test.describe('FE-GOLD-05: room for overhanging letters', () => {
  test.use({ reducedMotion: 'no-preference' })

  test('every polished box has side room, cancelled by its margin, and the hero mask makes room for it', async ({ page }) => {
    await page.goto('/')
    await page.evaluate(() => document.fonts.ready)
    await page.locator('.hours-day-name').first().waitFor({ state: 'attached' })
    const boxes = await page.evaluate(() =>
      [...document.querySelectorAll('.gold-polish')].map((el) => {
        const s = getComputedStyle(el)
        const mask = el.parentElement.classList.contains('hero-word') ? getComputedStyle(el.parentElement) : null
        return {
          text: el.textContent.trim(),
          font: parseFloat(s.fontSize),
          pl: parseFloat(s.paddingLeft),
          pr: parseFloat(s.paddingRight),
          ml: parseFloat(s.marginLeft),
          mr: parseFloat(s.marginRight),
          maskPl: mask ? parseFloat(mask.paddingLeft) : null,
          maskPr: mask ? parseFloat(mask.paddingRight) : null,
        }
      }),
    )
    expect(boxes.length).toBeGreaterThan(8)
    for (const b of boxes) {
      expect(b.pl, b.text).toBeGreaterThanOrEqual(b.font * 0.05)
      expect(b.pr, b.text).toBeGreaterThanOrEqual(b.font * 0.05)
      expect(b.ml, b.text).toBeCloseTo(-b.pl, 1)
      expect(b.mr, b.text).toBeCloseTo(-b.pr, 1)
      if (b.maskPl !== null) {
        expect(b.maskPl, `${b.text} mask`).toBeGreaterThanOrEqual(b.pl - 0.01)
        expect(b.maskPr, `${b.text} mask`).toBeGreaterThanOrEqual(b.pr - 0.01)
      }
    }
  })
})
