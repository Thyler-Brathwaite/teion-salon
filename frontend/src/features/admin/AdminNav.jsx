import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useAdminSummary } from '../../api/endpoints/admin.js'
import { endSession } from '../../auth/endSession.js'
import { useSession } from '../../auth/session.jsx'
import { NAV, PHONE_BAR, SHELL } from './adminCopy.js'
import '../../css/admin/AdminNav.css'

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

// The counts the nav shows, from GET /admin/summary: applicants waiting on Clients (09 §11.2), and new lines
// on Problems (F7B-F)
const countsOf = (summary) => ({ clients: summary?.applicationsWaiting ?? 0, problems: summary?.problemsUnseen ?? 0 })

function Count({ text, after = '' }) {
  return (
    <span className="adm-count">
      <span className="visually-hidden">, </span>
      {text}
      {after ? <span className="visually-hidden">{after}</span> : null}
    </span>
  )
}

function Item({ item, counts = {} }) {
  const count = counts[item.key] > 0 ? counts[item.key] : 0
  return (
    <NavLink to={item.to} end={item.end} className="adm-nav-link">
      <span className="adm-nav-label">{item.label}</span>
      {count && item.key === 'clients' ? <Count text={SHELL.waiting(count)} after=" for approval" /> : null}
      {count && item.key === 'problems' ? <Count text={SHELL.newCount(count)} /> : null}
    </NavLink>
  )
}

function Links({ items, counts, label = 'Admin', className }) {
  return (
    <nav aria-label={label} className={className}>
      {items.map((item) => (
        <Item key={item.key} item={item} counts={counts} />
      ))}
    </nav>
  )
}

// A disclosure that closes itself when the page changes (a link inside it was followed, or Back)
function useDisclosure() {
  const { pathname } = useLocation()
  const [openOn, setOpenOn] = useState(null)
  const open = openOn === pathname
  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => e.key === 'Escape' && setOpenOn(null)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])
  return { open, toggle: () => setOpenOn(open ? null : pathname) }
}

// From 1024 px: the left sidebar on bone, the logo on its black plate and the band under it (F7A-C).
export function Sidebar({ logo }) {
  const { data } = useAdminSummary()
  const signOut = useSignOut()
  return (
    <aside className="adm-side">
      <div className="adm-plate" data-field="black">
        <img src={logo} alt="Teion's Salon" className="adm-logo" />
      </div>
      <Links items={NAV} counts={countsOf(data)} className="adm-side-nav" />
      <div className="adm-side-foot">
        <Link to="/" className="adm-quiet-link">
          {SHELL.viewSite}
        </Link>
        <button type="button" className="adm-quiet-link" onClick={signOut}>
          {SHELL.signOut}
        </button>
      </div>
    </aside>
  )
}

// 768–1023 px: a top bar; Menu opens the same sections
export function TopBar({ logo, actions }) {
  const { data } = useAdminSummary()
  const signOut = useSignOut()
  const { open, toggle } = useDisclosure()
  const panelId = useId()
  return (
    <header className="adm-topbar">
      <div className="adm-topbar-row">
        <span className="adm-plate adm-plate--small" data-field="black">
          <img src={logo} alt="Teion's Salon" className="adm-logo" />
        </span>
        <button type="button" className="adm-btn" aria-expanded={open} aria-controls={panelId} onClick={toggle}>
          {SHELL.menu}
        </button>
        <span className="adm-topbar-actions">{actions}</span>
      </div>
      {open ? (
        <div id={panelId} className="adm-menu-panel">
          <Links items={NAV} counts={countsOf(data)} className="adm-menu-nav" />
          <div className="adm-side-foot">
            <Link to="/" className="adm-quiet-link">
              {SHELL.viewSite}
            </Link>
            <button type="button" className="adm-quiet-link" onClick={signOut}>
              {SHELL.signOut}
            </button>
          </div>
        </div>
      ) : null}
    </header>
  )
}

// Below 768 px: a 48 px top bar with the page title, and a bottom bar (Today, Appointments, Clients, More)
export function PhoneBars({ logo, title, actions }) {
  const { data } = useAdminSummary()
  const signOut = useSignOut()
  const { open, toggle } = useDisclosure()
  const panelId = useId()
  const bar = NAV.filter((n) => PHONE_BAR.includes(n.key))
  const rest = NAV.filter((n) => !PHONE_BAR.includes(n.key))
  return (
    <>
      <header className="adm-phonetop">
        <span className="adm-plate adm-plate--small" data-field="black">
          <img src={logo} alt="Teion's Salon" className="adm-logo" />
        </span>
        <span className="adm-phonetop-title" aria-hidden="true">
          {title}
        </span>
        <span className="adm-topbar-actions">{actions}</span>
      </header>
      {open ? (
        <div id={panelId} className="adm-more-panel">
          <nav aria-label={SHELL.more} className="adm-menu-nav">
            {rest.map((item) => (
              <Item key={item.key} item={item} counts={countsOf(data)} />
            ))}
            <Link to="/" className="adm-nav-link">
              {SHELL.viewSite}
            </Link>
            <button type="button" className="adm-nav-link" onClick={signOut}>
              {SHELL.signOut}
            </button>
          </nav>
        </div>
      ) : null}
      <nav aria-label="Admin" className="adm-bottombar">
        {bar.map((item) => (
          <Item key={item.key} item={item} counts={countsOf(data)} />
        ))}
        {/* More carries the count of what is under it (Problems) */}
        <button type="button" className="adm-nav-link" aria-expanded={open} aria-controls={panelId} onClick={toggle}>
          <span className="adm-nav-label">{SHELL.more}</span>
          {countsOf(data).problems > 0 ? <Count text={SHELL.newCount(countsOf(data).problems)} /> : null}
        </button>
      </nav>
    </>
  )
}
