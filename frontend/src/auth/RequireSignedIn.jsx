import { useEffect } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import Seo from '../seo/Seo.jsx'
import LayoutSkeleton from '../layout/LayoutSkeleton.jsx'
import { useSession, useWakeSession } from './session.jsx'

export default function RequireSignedIn() {
  const { isLoaded, isSignedIn } = useSession()
  const wake = useWakeSession()
  const { pathname, search } = useLocation()
  // Every page behind this guard needs Clerk, so the guard asks for it and waits (F7.0, F70-D)
  useEffect(() => {
    wake()
  }, [wake])
  if (!isLoaded) return <LayoutSkeleton />
  if (!isSignedIn) {
    return <Navigate replace to={'/sign-in?redirect_url=' + encodeURIComponent(pathname + search)} />
  }
  return (
    <>
      <Seo noindex />
      <Outlet />
    </>
  )
}
