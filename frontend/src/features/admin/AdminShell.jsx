import '@fontsource-variable/epilogue'
import { useQueryClient } from '@tanstack/react-query'
import { Suspense, lazy, useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import logo from '../../assets/logo.webp'
import { useMediaQuery } from '../../lib/useMediaQuery.js'
import Forbidden from '../../pages/Forbidden.jsx'
import { PhoneBars, Sidebar, TopBar } from './AdminNav.jsx'
import { AnnounceProvider } from './Announcer.jsx'
import BookSheet from './BookSheet.jsx'
import { BookSheetProvider } from './bookSheetState.jsx'
import AdminRoutes from './routes.jsx'
import { NAV } from './adminCopy.js'
import '../../css/admin/AdminShell.css'
import '../../css/admin/AdminUi.css'

const Toasts = lazy(() => import('../../layout/Toasts.jsx'))

// A 403 from any owner call means this session may not use the dashboard: show the access page (FE-ADM-01)
function useForbidden() {
  const queryClient = useQueryClient()
  const [forbidden, setForbidden] = useState(false)
  useEffect(
    () =>
      queryClient.getQueryCache().subscribe((event) => {
        const q = event.query
        if (q.queryKey[0] === 'admin' && q.state.error?.status === 403) setForbidden(true)
      }),
    [queryClient],
  )
  return forbidden
}

// Press feedback for pointers only (spec §6): a button pressed with a finger or a mouse shades and scales to 0.96
// (rows 0.99) while held; a press from the keyboard never moves or shades (no data-pressed)
function usePointerPress() {
  useEffect(() => {
    let pressed = null
    const release = () => {
      pressed?.removeAttribute('data-pressed')
      pressed = null
    }
    const down = (e) => {
      const el = e.target.closest?.('.admin-shell .adm-btn, .admin-shell .adm-chip, .admin-shell .adm-quiet-link, .admin-shell .svc-move, .dialog--panel .adm-btn, .dialog--admin .adm-btn')
      if (!el || el.disabled) return
      release()
      pressed = el
      el.setAttribute('data-pressed', '')
    }
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('pointerup', release, true)
    document.addEventListener('pointercancel', release, true)
    return () => {
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('pointerup', release, true)
      document.removeEventListener('pointercancel', release, true)
    }
  }, [])
}

function sectionTitle(pathname) {
  const match = [...NAV].reverse().find((n) => (n.end ? pathname === n.to || pathname === `${n.to}/` : pathname.startsWith(n.to)))
  return match?.label ?? ''
}

// The admin (Direction B, "The wallpaper"): a sidebar from 1024 px, a top bar from 768, phone bars below (F7A-C).
export default function AdminShell() {
  const wide = useMediaQuery('(min-width: 1024px)')
  const tablet = useMediaQuery('(min-width: 768px)')
  const { pathname } = useLocation()
  const forbidden = useForbidden()
  usePointerPress()

  if (forbidden) {
    return (
      <main id="main">
        <Forbidden />
      </main>
    )
  }

  let chrome
  if (wide) chrome = <Sidebar logo={logo} />
  else if (tablet) chrome = <TopBar logo={logo} />
  else chrome = <PhoneBars logo={logo} title={sectionTitle(pathname)} />

  return (
    <AnnounceProvider>
      <BookSheetProvider>
        <div data-theme="wallpaper" className={`admin-shell ${wide ? 'admin-shell--wide' : tablet ? 'admin-shell--tablet' : 'admin-shell--phone'}`}>
          {chrome}
          <main id="main" className="admin-main" tabIndex={-1}>
            <AdminRoutes />
          </main>
          <BookSheet />
          <Suspense fallback={null}>
            <Toasts />
          </Suspense>
        </div>
      </BookSheetProvider>
    </AnnounceProvider>
  )
}
