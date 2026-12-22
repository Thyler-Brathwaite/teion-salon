import { useCallback, useEffect, useRef } from 'react'
import '../css/Gallery.css'
import { IMAGES } from '../content/images.js'
import { SITE } from '../seo/site.js'
import useReveal, { motionAllowed } from '../lib/useReveal.js'
import useWallOverflow from '../lib/useWallOverflow.js'
import { useMediaQuery } from '../lib/useMediaQuery.js'

// Marks each image with its column (data-col, 0 at the left) so that the wall's arrival can step by column
// (Gallery.css, C8). CSS columns have no per-column selector, so the columns are measured, and measured again
// whenever the wall changes size.
function useColumns(wall) {
  useEffect(() => {
    const el = wall.current
    if (!el || !motionAllowed() || typeof ResizeObserver === 'undefined') return undefined
    const measure = () => {
      const images = [...el.querySelectorAll('img')]
      const left = (img) => Math.round(img.offsetLeft)
      const columns = [...new Set(images.map(left))].sort((a, b) => a - b)
      for (const img of images) {
        const col = columns.indexOf(left(img))
        img.dataset.col = String(col)
        // the wall's arrival steps by column, at most four steps (C8)
        img.style.setProperty('--col', String(Math.min(col, 3)))
      }
    }
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [wall])
}

// Where the sideways scene runs (Gallery.css): the stage clips the row, so a lazy photo would only start
// loading as it slides into view; there the wall loads eagerly instead (final review).
const SCENE_QUERY = 'screen and (min-width: 1024px) and (min-height: 720px) and (prefers-reduced-motion: no-preference)'
const scrollTimelines = () => typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('animation-timeline: view()')

export default function Gallery() {
  const wallLoading = useMediaQuery(SCENE_QUERY) && scrollTimelines() ? 'eager' : 'lazy'
  const wall = useRef(null)
  const scene = useRef(null)
  const stage = useRef(null)
  useColumns(wall)
  useWallOverflow(scene, stage, wall)
  const reveal = useReveal()
  const [featured, ...rest] = IMAGES.gallery
  // One callback ref that both measures the columns (the ref object) and holds the wall's arrival back
  const wallRef = useCallback(
    (node) => {
      wall.current = node
      return reveal(node)
    },
    [reveal],
  )
  return (
    <section id="gallery" className="gallery" data-field="black">
      <div className="gallery-inner">
        <h2 className="cond gallery-title">Our Work</h2>
        {/* C8 (01 §3.26): the first photo opens the section from a window as it scrolls in (Gallery.css) */}
        {featured ? (
          <figure className="gallery-feature">
            <img
              src={featured.src}
              alt={featured.alt}
              width={featured.width}
              height={featured.height}
              loading="lazy"
              decoding="async"
              style={{ objectPosition: featured.focal }}
            />
          </figure>
        ) : null}
        {/* direction B (OD-32): on desktops the scene holds the stage while the wall slides sideways (Gallery.css) */}
        <div className="gallery-scene" ref={scene}>
          <div className="gallery-stage" ref={stage}>
            <div className="gallery-wall" ref={wallRef} data-moment="gallery-wall">
              {rest.map((g) => (
                <img
                  key={g.id}
                  src={g.src}
                  alt={g.alt}
                  width={g.width}
                  height={g.height}
                  loading={wallLoading}
                  decoding="async"
                  style={{ objectPosition: g.focal }}
                />
              ))}
            </div>
          </div>
        </div>
        <div className="gallery-more">
          <a className="btn btn-outline" href={SITE.facebookUrl} target="_blank" rel="noopener">
            See more on Facebook
          </a>
        </div>
      </div>
    </section>
  )
}
