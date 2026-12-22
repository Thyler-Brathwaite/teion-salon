import { useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import logo from '../assets/logo.webp'
import AccountLinks from '../layout/AccountLinks.jsx'
import useActiveSection from '../lib/useActiveSection.js'
import '../css/Navbar.css'
import MobileMenu from './MobileMenu.jsx'
import { NAV_LINKS, crossFades, currentFor } from './navLinks.js'

const SECTIONS = NAV_LINKS.filter((l) => l.section).map((l) => l.section)

// One gold bar under the current link. It travels between links by transform alone (translate and scaleX
// of a 1 px bar); on its first appearance it fades in where it is, without travelling (B3).
function useIndicator(navRef, currentLabel) {
  const [style, setStyle] = useState({ shown: false, x: 0, w: 0, instant: true })
  useLayoutEffect(() => {
    const nav = navRef.current
    const place = () => {
      const link = nav ? [...nav.querySelectorAll('.navbar-link')].find((a) => a.textContent === currentLabel) : null
      setStyle((prev) =>
        link
          ? { shown: true, x: link.offsetLeft, w: link.offsetWidth, instant: !prev.shown }
          : { ...prev, shown: false, instant: true },
      )
    }
    place()
    window.addEventListener('resize', place)
    // the links change size when the web font arrives (final review)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    observer?.observe(nav)
    for (const a of nav?.querySelectorAll('.navbar-link') ?? []) observer?.observe(a)
    return () => {
      window.removeEventListener('resize', place)
      observer?.disconnect()
    }
  }, [navRef, currentLabel])
  return style
}

export default function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuButtonRef = useRef(null)
  const navRef = useRef(null)
  const { pathname } = useLocation()
  const section = useActiveSection(SECTIONS, pathname === '/')
  const currentLabel = NAV_LINKS.find((l) => currentFor(l, pathname, section))?.label ?? null
  const bar = useIndicator(navRef, currentLabel)

  function closeMenu() {
    setMenuOpen(false)
    menuButtonRef.current?.focus()
  }

  return (
    <header className="navbar" data-field="black">
      <Link className="navbar-logo" to="/" viewTransition={crossFades('/', pathname)}>
        <img src={logo} alt="Teion's Salon, home" width="135" height="60" />
      </Link>
      <nav aria-label="Main" className="navbar-links" ref={navRef}>
        {NAV_LINKS.map((link) => (
          <Link
            key={link.label}
            className="navbar-link"
            to={link.to}
            aria-current={currentFor(link, pathname, section)}
            viewTransition={crossFades(link.to, pathname)}
          >
            {link.label}
          </Link>
        ))}
        <span
          className="navbar-indicator"
          aria-hidden="true"
          data-instant={bar.instant || undefined}
          style={{ opacity: bar.shown ? 1 : 0, transform: `translateX(${bar.x}px) scaleX(${bar.w})` }}
        />
      </nav>
      <div className="navbar-actions">
        <div className="navbar-account">
          <AccountLinks variant="bar" />
        </div>
        <Link className="navbar-book" to="/book" viewTransition={crossFades('/book', pathname)}>
          Book now
        </Link>
        <button
          ref={menuButtonRef}
          type="button"
          className="navbar-menu"
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(true)}
        >
          Menu
        </button>
      </div>
      <MobileMenu open={menuOpen} onClose={closeMenu} current={(link) => currentFor(link, pathname, section)} />
    </header>
  )
}
