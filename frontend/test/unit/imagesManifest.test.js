import { describe, it, expect } from 'vitest'
import { IMAGES } from '../../src/content/images.js'

describe('image manifest', () => {
  it('has ten gallery entries with alt, integer size and unique ids', () => {
    expect(IMAGES.gallery).toHaveLength(10)
    const ids = new Set()
    for (const g of IMAGES.gallery) {
      expect(g.alt.length).toBeGreaterThan(0)
      expect(g.src).toBeTruthy()
      expect(Number.isInteger(g.width)).toBe(true)
      expect(Number.isInteger(g.height)).toBe(true)
      ids.add(g.id)
    }
    expect(ids.size).toBe(10)
  })

  it('never spells Teion as Tieon in alt text', () => {
    const alts = [
      IMAGES.hero?.alt,
      IMAGES.about?.alt,
      IMAGES.owner?.alt,
      ...IMAGES.gallery.map((g) => g.alt),
      ...Object.values(IMAGES.serviceGroups).map((s) => s.alt),
    ].filter(Boolean)
    for (const a of alts) expect(a).not.toMatch(/tieon/i)
  })

  it('gives every service group a photo with a src and alt (pricing part 1, P1-M)', () => {
    const keys = ['extensions', 'colour', 'relaxer', 'keratin', 'cutting', 'pixie', 'weddings']
    expect(Object.keys(IMAGES.serviceGroups).sort()).toEqual([...keys].sort())
    for (const s of Object.values(IMAGES.serviceGroups)) {
      expect(s.src).toBeTruthy()
      expect(s.alt).toBeTruthy()
    }
  })

  it('uses the exact about and owner alt texts (Teion\'s photos, 2026-12-23)', () => {
    expect(IMAGES.about.alt).toBe('Teion and a client with long natural curls, standing back to back')
    expect(IMAGES.owner.alt).toBe('Teion Sealey, owner and hair stylist, holding his scissors')
  })

  it('keeps the salon room as Meet Teion\'s background, apart from the about photo', () => {
    expect(IMAGES.ownerBackground.src).toMatch(/salon-room/)
    expect(IMAGES.ownerBackground.alt).toBe('')
    expect(IMAGES.ownerBackground.src).not.toBe(IMAGES.about.src)
  })

  it('uses Teion\'s own photos everywhere but the hero, its logo and Meet Teion\'s background', () => {
    const slots = [IMAGES.about, IMAGES.owner, IMAGES.hoursBackground, ...Object.values(IMAGES.serviceGroups), ...IMAGES.gallery]
    for (const s of slots) expect(s.src).toMatch(/\/teion\//)
    expect(IMAGES.gallery[0].id).toBe('silver-curls-bob')
  })

  it('has the page backgrounds', () => {
    expect(IMAGES.hero.src).toBeTruthy()
    expect(IMAGES.about.src).toBeTruthy()
    expect(IMAGES.owner.src).toBeTruthy()
    expect(IMAGES.hoursBackground.src).toBeTruthy()
  })

  it('shows the scissors hero photo on every screen, with no phone-only photo (16 Dec pick)', () => {
    expect(IMAGES.hero.src).toMatch(/hero-1/)
    expect(IMAGES.heroPhone).toBeUndefined()
  })

  it('gives the about and owner photos their real pixel size (FE-SEO-07)', () => {
    expect([IMAGES.about.width, IMAGES.about.height]).toEqual([1066, 1600])
    expect([IMAGES.owner.width, IMAGES.owner.height]).toEqual([682, 1024])
  })
})

// F7.0 (FE-PERF-02): a photo swap in the manifest can't silently drop the hero's preload
import { PRELOADS } from '../../src/perf/preloadPlugin.js'

describe('the hero photos are the ones index.html preloads', () => {
  it('the hero is hero-1, the one photo index.html preloads', () => {
    expect(IMAGES.hero.src.endsWith(PRELOADS[0].file)).toBe(true)
    expect(PRELOADS.filter((p) => p.attrs.as === 'image')).toHaveLength(1)
  })
})
