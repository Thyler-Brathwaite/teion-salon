import { useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import AccountLinks from '../layout/AccountLinks.jsx'
import { MENU_LINKS, crossFades } from './navLinks.js'
import '../css/MobileMenu.css'

// A native <dialog> (R6): showModal gives the focus trap, Esc and the inert background.
export default function MobileMenu({ open, onClose, current }) {
  const ref = useRef(null)
  const { pathname } = useLocation()

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    else if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      className="mobile-menu"
      data-field="black"
      aria-label="Menu"
      onClose={onClose}
      onClick={(event) => {
        // Following any link or action inside the sheet closes it.
        if (event.target.closest('a, .account-links button')) onClose()
      }}
    >
      <div className="mobile-menu-bar">
        <p className="mobile-menu-title">Menu</p>
        <button type="button" className="mobile-menu-close" onClick={onClose}>
          Close
        </button>
      </div>
      <nav aria-label="Menu links" className="mobile-menu-links">
        {MENU_LINKS.map((link) => (
          <Link
            key={link.label}
            className="mobile-menu-link"
            to={link.to}
            aria-current={current?.(link)}
            viewTransition={crossFades(link.to, pathname)}
          >
            {link.label}
          </Link>
        ))}
      </nav>
      <AccountLinks variant="sheet" />
      <Link className="mobile-menu-book" to="/book" viewTransition={crossFades('/book', pathname)}>
        Book now
      </Link>
    </dialog>
  )
}
