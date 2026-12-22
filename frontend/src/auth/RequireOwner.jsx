import { Outlet } from 'react-router-dom'
import { useMe } from '../api/endpoints/me.js'
import { messageFor } from '../api/errors.js'
import LayoutSkeleton from '../layout/LayoutSkeleton.jsx'
import Forbidden from '../pages/Forbidden.jsx'

export default function RequireOwner() {
  const { data, error, isPending, refetch } = useMe()
  if (isPending) return <LayoutSkeleton />
  if (error) {
    return (
      <main id="main" className="app-page" data-field="bone">
        <p className="app-text" role="alert">
          {messageFor(error)}
        </p>
        <button type="button" className="app-button" onClick={() => refetch()}>
          Try again
        </button>
      </main>
    )
  }
  if (!data.user.isOwner) {
    return (
      <main id="main">
        <Forbidden />
      </main>
    )
  }
  return <Outlet />
}
