import { Navigate } from 'react-router-dom'
import { useMe } from '../../api/endpoints/me.js'
import AppScreen from '../../layout/AppScreen.jsx'
import LayoutSkeleton from '../../layout/LayoutSkeleton.jsx'
import EligibilityStatus from '../eligibility/EligibilityStatus.jsx'
import MeError from '../eligibility/MeError.jsx'
import { BOOK_TITLE } from '../eligibility/statusCopy.js'
import BookingFlow from './BookingFlow.jsx'

// The gate (FE-ELIG-01..09, 11): GET /me's eligibility decides where a visitor to /book goes.
export default function BookingPage() {
  const me = useMe()
  if (me.isPending) return <LayoutSkeleton />
  if (!me.data) {
    return (
      <AppScreen title={BOOK_TITLE}>
        <MeError error={me.error} onRetry={() => me.refetch()} busy={me.isFetching} />
      </AppScreen>
    )
  }
  const { eligibility } = me.data
  if (eligibility.reason === 'NO_APPLICATION') return <Navigate to="/apply" replace />
  if (!eligibility.canBook) return <EligibilityStatus me={me.data} variant="screen" />
  return <BookingFlow me={me.data} />
}
