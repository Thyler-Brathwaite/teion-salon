import { motionAllowed } from '../lib/useReveal.js'

// The header's links, in order (09 §8.1). The bar has no Home: the logo is the home link (B4, 01 §3.26).
// `section` is the landing section a link points at, for the underline that follows the reader (B3).
export const NAV_LINKS = [
  { label: 'About us', to: '/#about', section: 'about' },
  { label: 'Services', to: '/#services', section: 'services' },
  { label: 'Our work', to: '/#gallery', section: 'gallery' },
  { label: 'Consultation', to: '/consultation' },
  { label: 'Contact', to: '/#contact', section: 'contact' },
]

// The menu sheet keeps Home first.
export const MENU_LINKS = [{ label: 'Home', to: '/' }, ...NAV_LINKS]

// The link that is current: the landing section being read (aria-current="location"), or a page of its own
// such as /consultation, or Home on the landing (aria-current="page") (B3).
export function currentFor(link, pathname, section) {
  if (link.section) return pathname === '/' && section === link.section ? 'location' : undefined
  return pathname === link.to ? 'page' : undefined
}

// Whether following `to` cross-fades to a new page (C10, 01 §3.26): only when it leaves the current page (a link
// to a section of the same page glides instead), and never with reduced motion.
export function crossFades(to, pathname) {
  const path = to.split('#')[0] || '/'
  return path !== pathname && motionAllowed()
}
