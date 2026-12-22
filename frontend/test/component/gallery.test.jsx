import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import Gallery from '../../src/components/Gallery.jsx'
import { IMAGES as real } from '../../src/content/images.js'

const override = vi.hoisted(() => ({ items: null }))

vi.mock('../../src/content/images.js', async (orig) => {
  const mod = await orig()
  return { IMAGES: { ...mod.IMAGES, get gallery() { return override.items ?? mod.IMAGES.gallery } } }
})

describe('Our Work gallery (FE-HOME-08)', () => {
  // Final review (re-graded Important): in the sideways scene the stage clips the row, so lazy photos would
  // only start loading as they slide in; there the wall's photos load eagerly (the featured one stays lazy)
  it('loads the wall eagerly where the sideways scene runs, lazily elsewhere', () => {
    override.items = null
    const before = { matchMedia: window.matchMedia, CSS: globalThis.CSS }
    try {
      window.matchMedia = vi.fn().mockImplementation((query) => ({
        matches: true,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }))
      globalThis.CSS = { ...(before.CSS ?? {}), supports: () => true }
      const { container, unmount } = render(<Gallery />)
      const wall = [...container.querySelectorAll('.gallery-wall img')]
      expect(wall.length).toBeGreaterThan(0)
      for (const img of wall) expect(img).toHaveAttribute('loading', 'eager')
      expect(container.querySelector('.gallery-feature img')).toHaveAttribute('loading', 'lazy')
      unmount()
    } finally {
      window.matchMedia = before.matchMedia
      globalThis.CSS = before.CSS
    }
    const { container } = render(<Gallery />)
    for (const img of container.querySelectorAll('.gallery-wall img')) expect(img).toHaveAttribute('loading', 'lazy')
  })

  it('shows the manifest images in order, none wrapped in a link, with the Facebook link', () => {
    override.items = null
    const { container } = render(<Gallery />)
    const section = container.querySelector('section#gallery')
    expect(section).toHaveAttribute('data-field', 'black')
    expect(screen.getByRole('heading', { level: 2, name: 'Our Work' })).toBeInTheDocument()
    const imgs = [...container.querySelectorAll('img')]
    expect(imgs.map((i) => i.getAttribute('alt'))).toEqual(real.gallery.map((g) => g.alt))
    expect(imgs).toHaveLength(10)
    for (const i of imgs) {
      expect(i.closest('a')).toBeNull()
      expect(i).toHaveAttribute('loading', 'lazy')
      expect(i).toHaveAttribute('decoding', 'async')
      expect(i).toHaveAttribute('width')
      expect(i).toHaveAttribute('height')
    }
    const link = screen.getByRole('link', { name: /See more on Facebook/ })
    expect(link).toHaveAttribute('href', 'https://www.facebook.com/p/Teions-Hair-Salon-100057228619113/')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link.getAttribute('rel')).toMatch(/noopener/)
  })

  it('renders whatever the manifest holds: three items give three images in the same wall', () => {
    override.items = real.gallery.slice(0, 3)
    const { container } = render(<Gallery />)
    expect(container.querySelectorAll('img')).toHaveLength(3)
    expect(container.querySelectorAll('.gallery-wall')).toHaveLength(1)
    override.items = null
  })

  // C8 (01 §3.26): the first photo opens the section as one large picture in a window; the wall keeps the rest
  it('C8: the first photo is the featured picture, the wall holds the rest, and none is lost', () => {
    override.items = null
    const { container } = render(<Gallery />)
    const featured = container.querySelector('.gallery-feature img')
    expect(featured).toHaveAttribute('alt', real.gallery[0].alt)
    expect(container.querySelectorAll('.gallery-wall img')).toHaveLength(real.gallery.length - 1)
    expect(container.querySelector('.gallery-wall').getAttribute('data-moment')).toBe('gallery-wall')
    // direction B: the wall sits on a stage inside its scene, which pins and slides it sideways on desktops
    expect(container.querySelector('.gallery-scene > .gallery-stage > .gallery-wall')).not.toBeNull()
  })
})
