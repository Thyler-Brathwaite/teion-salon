import { useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'react-toastify'
import { useMe } from '../../api/endpoints/me.js'
import { useServices } from '../../api/endpoints/services.js'
import { useLeaveStandby, useMyStandby } from '../../api/endpoints/standby.js'
import { messageFor } from '../../api/errors.js'
import { formatDayShort, standbyDateBounds } from '../../lib/salonTime.js'
import { SITE } from '../../seo/site.js'
import InlineError from '../../ui/InlineError.jsx'
import AccountScreen from './AccountScreen.jsx'
import JoinStandbyForm from './JoinStandbyForm.jsx'
import StandbyEntry from './StandbyEntry.jsx'
import { COPY } from './accountCopy.js'
import '../../css/account/Account.css'

// The standby list (09 §10.3, mockup #standby): Teion phones from it (OD-25). The list is only the
// server's live entries; who may join comes from /me's client status (F5-P).
export default function StandbyPage() {
  const [params] = useSearchParams()
  const me = useMe()
  const list = useMyStandby()
  const services = useServices({ kind: 'service' })
  const leave = useLeaveStandby()
  const headingRef = useRef(null)
  const [notice, setNotice] = useState(null)
  const [bounds] = useState(() => standbyDateBounds(new Date(), SITE.timezone))
  const entries = list.data ?? []
  const approved = me.data?.client?.status === 'approved'

  const onLeave = async (entry) => {
    setNotice(null)
    try {
      await leave.mutateAsync(entry.id)
      toast(COPY.leftToast(formatDayShort(entry.preferredDate)))
      headingRef.current?.focus()
    } catch (e) {
      if (e?.status === 404 || e?.code === 'INVALID_STATE_TRANSITION') setNotice({ text: COPY.alreadyLeft })
      else setNotice({ text: messageFor(e), requestId: e?.requestId, error: true })
    }
  }

  const showEntry = (id) => document.getElementById(`standby-${id}`)?.focus()

  return (
    <AccountScreen title={COPY.standbyTitle} lede={COPY.standbyLede}>
      <h2 className="app-section standby-heading" ref={headingRef} tabIndex={-1}>
        {COPY.yourList}
      </h2>
      {notice?.error ? <InlineError message={notice.text} requestId={notice.requestId} /> : null}
      {notice && !notice.error ? (
        <p className="app-body" role="status">
          {notice.text}
        </p>
      ) : null}
      {list.isPending ? <p className="app-body">{COPY.loadingStandby}</p> : null}
      {list.isError ? (
        <InlineError message={messageFor(list.error)} requestId={list.error?.requestId} onRetry={() => list.refetch()} busy={list.isFetching} />
      ) : null}
      {list.isSuccess && entries.length === 0 ? <p className="app-body">{COPY.emptyStandby}</p> : null}
      {entries.length ? (
        <ul className="appt-list">
          {entries.map((entry) => (
            <StandbyEntry key={entry.id} entry={entry} onLeave={onLeave} leaving={leave.isPending} />
          ))}
        </ul>
      ) : null}

      {me.data && !approved ? <p className="app-body standby-not-approved">{COPY.notApproved}</p> : null}
      {approved && list.isSuccess ? (
        <JoinStandbyForm
          services={services.data?.data ?? []}
          entries={entries}
          bounds={bounds}
          prefill={{ service: params.get('service'), date: params.get('date') }}
          onShowEntry={showEntry}
        />
      ) : null}
    </AccountScreen>
  )
}
