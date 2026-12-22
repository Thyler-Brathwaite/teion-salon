import { NavLink } from 'react-router-dom'
import { useMe } from '../../api/endpoints/me.js'
import AppScreen from '../../layout/AppScreen.jsx'
import EligibilityStatus from '../eligibility/EligibilityStatus.jsx'
import MeError from '../eligibility/MeError.jsx'

// Every account page shows the same three things in the same order: the account nav, the status banner, the page.
export default function AccountScreen({ title, lede, children }) {
  const me = useMe()
  return (
    <AppScreen title={title} lede={lede}>
      <nav className="app-nav" aria-label="Account">
        <NavLink className="app-nav-link" to="/account/appointments">
          My appointments
        </NavLink>
        <NavLink className="app-nav-link" to="/account/standby">
          Standby list
        </NavLink>
        <NavLink className="app-nav-link" to="/account/profile">
          My details
        </NavLink>
      </nav>
      {me.data ? <EligibilityStatus me={me.data} variant="banner" /> : null}
      {me.isError && !me.data ? (
        <div className="app-banner">
          <MeError error={me.error} onRetry={() => me.refetch()} busy={me.isFetching} />
        </div>
      ) : null}
      {children}
    </AppScreen>
  )
}
