import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { crossFades } from '../components/navLinks.js'
import { useMe } from '../api/endpoints/me.js'
import { endSession } from '../auth/endSession.js'
import { useSession } from '../auth/session.jsx'
import '../css/layout/AccountLinks.css'

// The signed-in client's places (B4, 01 §3.26). The owner also has the Dashboard.
function accountItems(isOwner) {
  return [
    { label: 'My appointments', to: '/account/appointments' },
    { label: 'Standby list', to: '/account/standby' },
    { label: 'My details', to: '/account/profile' },
    ...(isOwner ? [{ label: 'Dashboard', to: '/admin' }] : []),
  ]
}

function useSignOut() {
  const { signOut } = useSession()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  return async () => {
    // Home first: on a private page the guard would otherwise see the sign-out and open the sign-in form
    await navigate('/')
    await endSession({ signOut, queryClient })
  }
}

// The bar's one Account button: a disclosure (a button and a list, not an ARIA menu). It closes on Escape
// (focus back on the button), on a click outside, and when a link in it is followed (B4).
function AccountMenu({ items, onSignOut }) {
  const [open, setOpen] = useState(false)
  const wrap = useRef(null)
  const button = useRef(null)
  const panelId = useId()
  const { pathname } = useLocation()

  // A page change made some other way (Back, a link elsewhere) closes it (final review)
  const [openedOn, setOpenedOn] = useState(pathname)
  if (open && openedOn !== pathname) {
    setOpen(false)
    setOpenedOn(pathname)
  }

  useEffect(() => {
    if (!open) return undefined
    const outside = (event) => {
      if (!wrap.current?.contains(event.target)) setOpen(false)
    }
    const escape = (event) => {
      if (event.key !== 'Escape') return
      const inside = wrap.current?.contains(document.activeElement)
      setOpen(false)
      if (inside) button.current?.focus()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  return (
    <div
      className="account-menu"
      ref={wrap}
      onBlur={(event) => {
        // Focus leaving the panel closes it, so it never covers what has focus (WCAG 2.4.11; final review)
        if (open && event.relatedTarget && !wrap.current?.contains(event.relatedTarget)) setOpen(false)
      }}
    >
      <button
        ref={button}
        type="button"
        className="account-link account-menu-button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          setOpenedOn(pathname)
          setOpen((v) => !v)
        }}
      >
        Account
      </button>
      {open ? (
        <div className="account-panel" id={panelId} data-field="black">
          <ul className="account-panel-list">
            {items.map(({ label, to }) => (
              <li key={to}>
                <Link className="account-panel-link" to={to} viewTransition={crossFades(to, pathname)} onClick={() => setOpen(false)}>
                  {label}
                </Link>
              </li>
            ))}
            <li>
              <button
                type="button"
                className="account-panel-link"
                onClick={() => {
                  setOpen(false)
                  onSignOut()
                }}
              >
                Sign out
              </button>
            </li>
          </ul>
        </div>
      ) : null}
    </div>
  )
}

export default function AccountLinks({ variant = 'bar' }) {
  const { isLoaded, isSignedIn, isHinted } = useSession()
  const { data } = useMe()
  const signOut = useSignOut()

  // Until Clerk answers the visitor is shown as signed out, except while it loads because of the "was signed
  // in" hint, when the header shows neither (F70-F)
  if (!isLoaded && isHinted) return null
  if (!isSignedIn) {
    return (
      <div className={`account-links account-links--${variant}`} data-field="black">
        <Link className="account-link" to="/sign-in">
          Sign in
        </Link>
      </div>
    )
  }
  const items = accountItems(Boolean(data?.user.isOwner))
  if (variant === 'bar') {
    return (
      <div className="account-links account-links--bar" data-field="black">
        <AccountMenu items={items} onSignOut={signOut} />
      </div>
    )
  }
  return (
    <div className={`account-links account-links--${variant}`} data-field="black">
      {items.map(({ label, to }) => (
        <Link key={to} className="account-link" to={to}>
          {label}
        </Link>
      ))}
      <button type="button" className="account-link" onClick={signOut}>
        Sign out
      </button>
    </div>
  )
}
