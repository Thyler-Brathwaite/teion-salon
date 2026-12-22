import { useEffect, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { useAdminSummary, useApproveClient, useClientPages } from '../../api/endpoints/admin.js'
import { messageFor } from '../../api/errors.js'
import PageTitle from '../../layout/PageTitle.jsx'
import { formatPhone } from '../../lib/phone.js'
import { formatDayShort, salonDateOf } from '../../lib/salonTime.js'
import { useAnnounce } from './Announcer.jsx'
import { RejectDialog } from './ClientDialogs.jsx'
import RegularsLinkDialog from './RegularsLinkDialog.jsx'
import { CLIENTS_COPY as C, REGULARS_COPY, sourceOf } from './adminCopy.js'
import { TZ_FALLBACK, fullName } from './adminTime.js'
import '../../css/admin/Clients.css'

const STATUSES = ['approved', 'pending', 'suspended', 'rejected']
const TIERS = ['new', 'returning']

function useDebounced(value, ms) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(id)
  }, [value, ms])
  return settled
}

// A waiting row's own Approve and Reject (FE-ADM-04)
function WaitingActions({ client }) {
  const approve = useApproveClient()
  const announce = useAnnounce()
  const [rejecting, setRejecting] = useState(false)
  const [error, setError] = useState('')
  const name = fullName(client)
  return (
    <>
      <div className="adm-row-acts">
        <button
          type="button"
          className="adm-btn"
          disabled={approve.isPending}
          aria-busy={approve.isPending || undefined}
          onClick={() =>
            approve.mutateAsync(client.id).then(
              () => announce(C.approved(name)),
              (e) => setError(messageFor(e, 'admin')),
            )
          }
        >
          {C.approve}
        </button>
        <button type="button" className="adm-btn" onClick={() => setRejecting(true)}>
          {C.reject}
        </button>
      </div>
      {error ? (
        <p className="adm-error" role="alert">
          {error}
        </p>
      ) : null}
      <RejectDialog client={client} open={rejecting} onClose={() => setRejecting(false)} />
    </>
  )
}

// Clients (F7B-M): Waiting for approval (opened first when anyone waits) and All, with status, tier and search
// in the URL, paged by the server's cursor. A row opens the client page (a side panel from 1024 px).
export default function ClientsPage() {
  const tz = TZ_FALLBACK
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const summary = useAdminSummary()
  const waitingCount = summary.data?.applicationsWaiting ?? 0
  const tab = params.get('tab') ?? (summary.data ? (waitingCount > 0 ? 'waiting' : 'all') : null)
  const status = STATUSES.includes(params.get('status')) ? params.get('status') : ''
  const tier = TIERS.includes(params.get('tier')) ? params.get('tier') : ''
  const [text, setText] = useState(params.get('q') ?? '')
  const [sharing, setSharing] = useState(false)
  const q = useDebounced(text.trim().slice(0, 50), 300)

  const setParam = (changes) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        for (const [k, v] of Object.entries(changes)) {
          if (v === '' || v == null) next.delete(k)
          else next.set(k, v)
        }
        return next
      },
      { replace: true },
    )

  useEffect(() => {
    if ((params.get('q') ?? '') !== q) setParam({ q })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the settled search writes the URL
  }, [q])

  const query = tab === 'waiting' ? { status: 'pending' } : { status, tier, q: params.get('q') ?? '' }
  const pages = useClientPages(tab ? query : null)
  const rows = tab ? (pages.data?.pages.flatMap((p) => p.data) ?? []) : []

  return (
    <div className="adm-page clients">
      <header className="adm-head">
        <PageTitle>{C.title}</PageTitle>
        <div className="adm-head-actions">
          <button type="button" className="adm-btn" onClick={() => setSharing(true)}>
            {REGULARS_COPY.title}
          </button>
        </div>
      </header>
      <div role="tablist" aria-label={C.tabs} className="clients-tabs">
        <button type="button" role="tab" className="adm-chip" aria-selected={tab === 'waiting'} onClick={() => setParam({ tab: 'waiting' })}>
          {summary.data ? C.waitingTab(waitingCount) : C.waitingTabPlain}
        </button>
        <button type="button" role="tab" className="adm-chip" aria-selected={tab === 'all'} onClick={() => setParam({ tab: 'all' })}>
          {C.allTab}
        </button>
      </div>

      {tab === 'all' ? (
        <div className="adm-panel adm-panel-body clients-filters">
          <label className="adm-field clients-search">
            <span className="adm-label">{C.search}</span>
            <input className="adm-input" type="search" placeholder={C.searchHint} value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <label className="adm-field">
            <span className="adm-label">{C.status}</span>
            <select className="adm-select" value={status} onChange={(e) => setParam({ status: e.target.value })}>
              <option value="">{C.anyStatus}</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {C.statusWords[s]}
                </option>
              ))}
            </select>
          </label>
          <label className="adm-field">
            <span className="adm-label">{C.tier}</span>
            <select className="adm-select" value={tier} onChange={(e) => setParam({ tier: e.target.value })}>
              <option value="">{C.anyTier}</option>
              {TIERS.map((t) => (
                <option key={t} value={t}>
                  {C.tierWords[t]}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : null}

      <section className="adm-panel" aria-label={C.list}>
        {pages.error ? (
          <p className="adm-panel-body adm-error" role="alert">
            {messageFor(pages.error, 'admin')}
          </p>
        ) : null}
        {pages.data && rows.length === 0 ? <p className="adm-panel-body adm-muted">{tab === 'waiting' ? C.noneWaiting : C.none}</p> : null}
        <ul className="clients-list" aria-label={C.list}>
          {rows.map((c) => (
            <li key={c.id} className="adm-row clients-row">
              <div>
                <p className="adm-row-name">
                  <Link to={`/admin/clients/${c.id}`} state={{ background: location }}>
                    {fullName(c)}
                  </Link>
                </p>
                <p className="adm-row-meta">
                  {[c.phone ? formatPhone(c.phone) : null, C.statusWords[c.status], C.tierWords[c.tier], sourceOf(c), C.joined(formatDayShort(salonDateOf(c.createdAt, tz)))]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              {c.status === 'pending' ? <WaitingActions client={c} /> : null}
            </li>
          ))}
        </ul>
        {pages.hasNextPage ? (
          <div className="adm-panel-body">
            <button type="button" className="adm-btn" disabled={pages.isFetchingNextPage} onClick={() => pages.fetchNextPage()}>
              {C.loadMore}
            </button>
          </div>
        ) : null}
      </section>
      {sharing ? <RegularsLinkDialog onClose={() => setSharing(false)} /> : null}
    </div>
  )
}
