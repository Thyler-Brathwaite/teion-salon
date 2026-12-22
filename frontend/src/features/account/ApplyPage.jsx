import { Navigate } from 'react-router-dom'
import { useMe } from '../../api/endpoints/me.js'
import AppScreen from '../../layout/AppScreen.jsx'
import LayoutSkeleton from '../../layout/LayoutSkeleton.jsx'
import { rememberedJoinPath } from '../../lib/joinCode.js'
import EligibilityStatus from '../eligibility/EligibilityStatus.jsx'
import MeError from '../eligibility/MeError.jsx'
import ApplicationForm from './ApplicationForm.jsx'
import { APPLY_LEDE, APPLY_TITLE } from './applicationForm.js'

// /apply: the form for someone with no application; otherwise their status, or /book when they can book (F3-K).
export default function ApplyPage() {
  const me = useMe()
  if (me.isPending) return <LayoutSkeleton />
  if (!me.data) {
    return (
      <AppScreen title={APPLY_TITLE}>
        <MeError error={me.error} onRetry={() => me.refetch()} busy={me.isFetching} />
      </AppScreen>
    )
  }
  const { eligibility } = me.data
  if (eligibility.canBook) return <Navigate to="/book" replace />
  if (eligibility.reason !== 'NO_APPLICATION') return <EligibilityStatus me={me.data} variant="screen" />
  // They came from Teion's link and left its page by the header: back to it, or they would wait for approval
  const join = rememberedJoinPath()
  if (join) return <Navigate to={join} replace />
  return (
    <AppScreen title={APPLY_TITLE} lede={APPLY_LEDE}>
      <ApplicationForm />
    </AppScreen>
  )
}
