import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import '../css/Hero.css'
import { IMAGES } from '../content/images.js'

const LOGO = IMAGES.heroLogo

export default function Hero() {
  // The logo rises, and the shine (masked by the logo's own file) plays, once the logo has loaded or was cached: a
  // slow logo then still rises in instead of popping in after its rise (final review, 2026-12-11)
  const logoRef = useRef(null)
  const [mask, setMask] = useState(null)
  const logoLoaded = () => setMask(`url("${logoRef.current.currentSrc}")`)
  useEffect(() => {
    const img = logoRef.current
    if (img.complete && img.naturalWidth > 0) setMask(`url("${img.currentSrc}")`)
  }, [])

  return (
    <section
      id="top"
      data-field="black"
      className="hero"
      style={{ '--hero-image': `url(${IMAGES.hero.src})`, '--hero-image-phone': `url(${IMAGES.heroPhone.src})` }}
    >
      <div className="hero-frame" aria-hidden="true">
        <div className="hero-photo" />
      </div>
      <div className="hero-inner">
        {/* the name is Teion's logo (01 §3.57), and still reads "Teion's Salon"; the mark is the mask it rises from */}
        <h1 className="hero-name">
          <span className="hero-mark" data-loaded={mask ? '' : undefined}>
            <img
              ref={logoRef}
              onLoad={logoLoaded}
              srcSet={LOGO.srcSet}
              sizes={LOGO.sizes}
              src={LOGO.src}
              alt={LOGO.alt}
              width={LOGO.width}
              height={LOGO.height}
              decoding="async"
            />
            {mask && (
              <span className="hero-shine" aria-hidden="true" style={{ '--logo-mask': mask }}>
                <span />
              </span>
            )}
          </span>
        </h1>
        {/* the tagline's phrases are spans for the hero's arrival (09 §14); the text reads exactly as before */}
        <p className="cond hero-tagline">
          <span className="hero-phrase gold-polish">Your Hair.</span>{' '}
          <span className="hero-phrase gold-polish">Your Style.</span>{' '}
          <span className="hero-phrase gold-polish">Your Confidence.</span>
        </p>
        <p className="hero-lead">
          Discover beautiful styles and professional hair care tailored just for you at Teion's Salon.
        </p>
        <div className="hero-actions">
          <Link className="btn btn-primary" to="/book">Book an appointment</Link>
          <Link className="btn btn-outline" to="/#services">Services</Link>
        </div>
      </div>
    </section>
  )
}
