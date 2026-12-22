import { useEffect, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { useJoin, useJoinCheck, useMe } from '../../api/endpoints/me.js'
import { messageFor } from '../../api/errors.js'
import { useSession, useWakeSession } from '../../auth/session.jsx'
import AppScreen from '../../layout/AppScreen.jsx'
import LayoutSkeleton from '../../layout/LayoutSkeleton.jsx'
import { forgetJoin, joinPath, rememberJoin } from '../../lib/joinCode.js'
import Seo from '../../seo/Seo.jsx'
import ApplicationForm from '../account/ApplicationForm.jsx'
import { APPLY_LEDE, APPLY_TITLE } from '../account/applicationForm.js'
import EligibilityStatus from '../eligibility/EligibilityStatus.jsx'
import MeError from '../eligibility/MeError.jsx'
import { JOIN_COPY as C } from './joinCopy.js'

// Which screen to show. Only a choice of words: the server decides again when they join.
function screenFor({ isSignedIn, me, works, linkOff }) {
  if (!isSignedIn) return works ? 'invite' : 'dead'
  if (me.user.isOwner) return 'owner'
  // The form stays while the link stops under them, so nothing they typed is lost
  if (!me.client) return works || linkOff ? 'form' : 'dead'
  const { status, tier } = me.client
  if (status === 'approved' && tier === 'returning') return 'book'
  if (works && !linkOff && (status === 'pending' || status === 'approved')) return 'use'
  return me.eligibility.canBook ? 'book' : 'status'
}

function UseLink({ code, onLinkOff }) {
  const join = useJoin()
  const [notice, setNotice] = useState(null)
  const use = () => {
    setNotice(null)
    join.mutateAsync(code).catch((e) => (e?.code === 'JOIN_LINK_OFF' ? onLinkOff() : setNotice(messageFor(e))))
  }
  return (
    <AppScreen title={C.invite}>
      <p className="app-body">{C.useText}</p>
      {notice ? (
        <p className="app-notice" role="alert">
          {notice}
        </p>
      ) : null}
      <button type="button" className="app-button app-actions" onClick={use} disabled={join.isPending} aria-busy={join.isPending || undefined}>
        {C.use}
      </button>
    </AppScreen>
  )
}

function Invite({ code }) {
  const back = `?redirect_url=${encodeURIComponent(joinPath(code))}`
  return (
    <AppScreen title={C.invite}>
      <p className="app-body">{C.inviteText}</p>
      <Link className="app-button app-actions" to={`/sign-up${back}`}>
        {C.create}
      </Link>
      <Link className="app-button app-button-outline app-actions" to={`/sign-in${back}`}>
        {C.haveAccount}
      </Link>
    </AppScreen>
  )
}

function Screen({ code }) {
  const { isLoaded, isSignedIn } = useSession()
  const wake = useWakeSession()
  useEffect(() => {
    wake()
  }, [wake])
  const check = useJoinCheck(code)
  const me = useMe()
  // The link stopped after the check said it works (the server's answer to a join)
  const [linkOff, setLinkOff] = useState(false)

  const asking = isSignedIn ? [check, me] : [check]
  const failed = asking.find((q) => !q.data && q.error)
  const ready = isLoaded && asking.every((q) => q.data)
  const screen = ready ? screenFor({ isSignedIn, me: me.data, works: check.data.works, linkOff }) : null
  // Remembered while the link can still do something for them, so leaving by the header (Book now, Sign in) comes
  // back here (sign-in, sign-up and /apply look for it); forgotten once it can't
  const useful = !linkOff && ['invite', 'form', 'use'].includes(screen)
  useEffect(() => {
    if (!screen) return
    if (useful) rememberJoin(code)
    else forgetJoin()
  }, [screen, useful, code])

  if (isLoaded && failed) {
    return (
      <AppScreen title={C.invite}>
        <MeError error={failed.error} onRetry={() => failed.refetch()} busy={failed.isFetching} />
      </AppScreen>
    )
  }
  switch (screen) {
    case 'invite':
      return <Invite code={code} />
    case 'form':
      return (
        <AppScreen title={APPLY_TITLE} lede={linkOff ? APPLY_LEDE : C.formLede}>
          <ApplicationForm joinCode={linkOff ? undefined : code} onLinkOff={() => setLinkOff(true)} />
        </AppScreen>
      )
    case 'use':
      return <UseLink code={code} onLinkOff={() => setLinkOff(true)} />
    case 'dead':
      return (
        <AppScreen title={C.dead}>
          <p className="app-body">{C.deadText}</p>
          <Link className="app-button app-actions" to={isSignedIn ? '/apply' : '/sign-up?redirect_url=%2Fapply'}>
            {isSignedIn ? C.sendDetails : C.signUp}
          </Link>
        </AppScreen>
      )
    case 'owner':
      return (
        <AppScreen title={C.owner}>
          <p className="app-body">{C.ownerText}</p>
          <Link className="app-button app-actions" to="/admin/clients">
            {C.backToClients}
          </Link>
        </AppScreen>
      )
    case 'status':
      return <EligibilityStatus me={me.data} variant="screen" />
    case 'book':
      return <Navigate to="/book" replace />
    default:
      return <LayoutSkeleton />
  }
}

// /join/:code, the private link Teion sends his regulars (01 §3.58). Another link in the same tab starts afresh.
export default function JoinPage() {
  const code = (useParams().code ?? '').slice(0, 200)
  return (
    <>
      <Seo noindex />
      <Screen key={code} code={code} />
    </>
  )
}
