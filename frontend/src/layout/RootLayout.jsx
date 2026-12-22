import { Suspense, lazy, useLayoutEffect, useState } from 'react'
import { Outlet, ScrollRestoration, useLocation } from 'react-router-dom'
import Navbar from '../components/Navbar.jsx'
import { markNavigated } from '../lib/routeFocus.js'
import { haltSmoothScroll } from '../lib/smoothScroll.js'
import ConnectionNotice from './ConnectionNotice.jsx'
import SiteFooter from './SiteFooter.jsx'
import '../css/layout/transitions.css'

// Only signed-in screens raise toasts, so the container (and react-toastify) loads in its own chunk, off the
// home page's entry JS (F6, 10 §12); a toast raised before it mounts waits in toastify's queue.
const Toasts = lazy(() => import('./Toasts.jsx'))

export default function RootLayout() {
  const { key } = useLocation()
  const [firstKey] = useState(key)
  // Set while rendering so the new page's title already knows a navigation happened when it mounts.
  if (key !== firstKey) markNavigated()
  // After <ScrollRestoration> (a child, so its layout effect runs first) has set the new page's position, stop
  // any weighted glide so it can't carry over (C9, final review). An in-page glide starts later, in a microtask.
  useLayoutEffect(() => {
    haltSmoothScroll()
  }, [key])

  return (
    <>
      <a
        className="skip-link"
        href="#main"
        onClick={(event) => {
          event.preventDefault()
          document.getElementById('main')?.focus()
        }}
      >
        Skip to content
      </a>
      <Navbar />
      <ConnectionNotice />
      <main id="main" tabIndex={-1}>
        <Outlet />
      </main>
      <SiteFooter />
      <Suspense fallback={null}>
        <Toasts />
      </Suspense>
      <ScrollRestoration />
    </>
  )
}
