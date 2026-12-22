import { useId, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useApproveClient, useClient, useClientHistory, useClientTier, useUpdateClient } from '../../api/endpoints/admin.js'
import { messageFor } from '../../api/errors.js'
import PageTitle from '../../layout/PageTitle.jsx'
import { formatPhone, normalisePhone } from '../../lib/phone.js'
import { formatDayShort, salonDateOf } from '../../lib/salonTime.js'
import { singleLine } from '../../lib/singleLine.js'
import Dialog from '../../ui/Dialog.jsx'
import { useAnnounce } from './Announcer.jsx'
import { LinkDialog, RejectDialog, StatusDialog } from './ClientDialogs.jsx'
import StandbyAddDialog from './StandbyAddDialog.jsx'
import { APPTS_COPY, CLIENTS_COPY as C, STANDBY_COPY, sourceOf } from './adminCopy.js'
import { TZ_FALLBACK, dayAndTime, fullName } from './adminTime.js'
import { fromKeyboard, useBookSheet } from './bookSheetState.jsx'
import '../../css/admin/Clients.css'
import '../../css/admin/Detail.css'
import { servicesName } from '../../lib/appointmentText.js'
import { useJustDone } from '../../lib/useJustDone.js'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// The newest version known: the client's own, or one a save of ours answered with (as owner notes, F7A-L)
function useVersion(client) {
  const [saved, setSaved] = useState(0)
  return [Math.max(client.version, saved), setSaved]
}

function Details({ client, version, onSaved }) {
  const save = useUpdateClient()
  const announce = useAnnounce()
  const ids = { first: useId(), last: useId(), phone: useId(), email: useId() }
  const [editing, setEditing] = useState(false)
  const [f, setF] = useState(null)
  const [error, setError] = useState(null)
  const start = () => {
    setF({ firstName: client.firstName, lastName: client.lastName, phone: client.phone ? formatPhone(client.phone) : '', email: client.email ?? '' })
    setError(null)
    setEditing(true)
  }
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }))
  const submit = (e) => {
    e.preventDefault()
    const firstName = singleLine(f.firstName)
    const lastName = singleLine(f.lastName)
    const phone = f.phone.trim() ? normalisePhone(f.phone) : null
    const email = f.email.trim().toLowerCase()
    if (!firstName || !lastName) return setError({ message: C.nameNeeded })
    if (f.phone.trim() && !phone) return setError({ message: C.phoneBad })
    if (email && !EMAIL.test(email)) return setError({ message: C.emailBad })
    const fields = { firstName, lastName, ...(phone ? { phone } : {}), ...(email ? { email } : {}) }
    return save.mutateAsync({ id: client.id, fields, version }).then(
      (saved) => {
        onSaved(saved.version)
        setEditing(false)
        announce(C.detailsSaved)
      },
      (err) => setError(err),
    )
  }

  if (!editing) {
    return (
      <section className="detail-block" aria-label={C.details}>
        <h3 className="adm-h2">{C.details}</h3>
        {client.phone ? (
          <a className="adm-btn detail-call" href={`tel:${client.phone}`}>
            {C.call(formatPhone(client.phone))}
          </a>
        ) : (
          <p className="adm-small adm-muted">{C.noPhone}</p>
        )}
        {client.email ? (
          <p className="adm-text">
            <a href={`mailto:${client.email}`}>{client.email}</a>
          </p>
        ) : (
          <p className="adm-small adm-muted">{C.noEmail}</p>
        )}
        <button type="button" className="adm-btn adm-btn--text" onClick={start}>
          {C.editDetails}
        </button>
      </section>
    )
  }
  return (
    <form className="detail-block client-edit" onSubmit={submit} noValidate>
      <h3 className="adm-h2">{C.details}</h3>
      <div className="walkin-names">
        <div className="adm-field">
          <label className="adm-label" htmlFor={ids.first}>
            {C.firstName}
          </label>
          <input id={ids.first} className="adm-input" value={f.firstName} onChange={set('firstName')} maxLength={50} autoComplete="off" />
        </div>
        <div className="adm-field">
          <label className="adm-label" htmlFor={ids.last}>
            {C.lastName}
          </label>
          <input id={ids.last} className="adm-input" value={f.lastName} onChange={set('lastName')} maxLength={50} autoComplete="off" />
        </div>
      </div>
      <div className="adm-field">
        <label className="adm-label" htmlFor={ids.phone}>
          {C.phone}
        </label>
        <input id={ids.phone} className="adm-input" type="tel" inputMode="tel" value={f.phone} onChange={set('phone')} autoComplete="off" />
      </div>
      <div className="adm-field">
        <label className="adm-label" htmlFor={ids.email}>
          {C.email}
        </label>
        <input id={ids.email} className="adm-input" type="email" inputMode="email" value={f.email} onChange={set('email')} maxLength={254} autoComplete="off" />
      </div>
      {error ? (
        <p className="adm-error" role="alert">
          {error.message && !error.code ? error.message : messageFor(error, 'admin')}
        </p>
      ) : null}
      <div className="adm-row-acts">
        <button type="submit" className="adm-btn" disabled={save.isPending} aria-busy={save.isPending || undefined}>
          {C.saveDetails}
        </button>
        {error?.code === 'VERSION_CONFLICT' ? <ReloadClient id={client.id} onReloaded={() => setEditing(false)} /> : null}
        <button type="button" className="adm-btn adm-btn--text" onClick={() => setEditing(false)}>
          {C.cancelEdit}
        </button>
      </div>
    </form>
  )
}

function ReloadClient({ id, onReloaded }) {
  const query = useClient(id)
  return (
    <button
      type="button"
      className="adm-btn adm-btn--text"
      onClick={async () => {
        await query.refetch()
        onReloaded()
      }}
    >
      {C.reload}
    </button>
  )
}

function Notes({ client, version, onSaved }) {
  const save = useUpdateClient()
  const announce = useAnnounce()
  const id = useId()
  const [text, setText] = useState(client.ownerNotes ?? '')
  const [error, setError] = useState(null)
  const notesDone = useJustDone(save)
  const submit = () =>
    save.mutateAsync({ id: client.id, fields: { ownerNotes: singleLine(text) }, version }).then(
      (saved) => {
        setError(null)
        onSaved(saved.version)
        announce(C.notesSaved)
      },
      (e) => setError(e),
    )
  return (
    <div className="detail-notes">
      <label className="adm-label" htmlFor={id}>
        {C.yourNotes}
      </label>
      <textarea id={id} className="adm-textarea" maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
      {error ? (
        <p className="adm-error" role="alert">
          {messageFor(error, 'admin')}
        </p>
      ) : null}
      <div className="adm-row-acts">
        <button type="button" className="adm-btn" disabled={save.isPending} aria-busy={save.isPending || undefined} data-done={notesDone ? '' : undefined} onClick={submit}>
          {C.saveNotes}
        </button>
      </div>
    </div>
  )
}

function Status({ client }) {
  const approve = useApproveClient()
  const announce = useAnnounce()
  const [dialog, setDialog] = useState(null)
  const [kept, setKept] = useState(null)
  const [error, setError] = useState('')
  const name = fullName(client)
  const keptId = useId()
  return (
    <section className="detail-block">
      <h3 className="adm-h2">{C.statusTitle}</h3>
      <p className="detail-tags">
        <span className="adm-pill">{C.statusWords[client.status]}</span>
      </p>
      <div className="adm-row-acts">
        {client.status === 'pending' ? (
          <>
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
            <button type="button" className="adm-btn" onClick={() => setDialog('reject')}>
              {C.reject}
            </button>
          </>
        ) : null}
        {client.status === 'approved' ? (
          <button type="button" className="adm-btn" onClick={() => setDialog('suspended')}>
            {C.suspend}
          </button>
        ) : null}
        {client.status === 'suspended' ? (
          <button type="button" className="adm-btn" onClick={() => setDialog('approved')}>
            {C.reinstate}
          </button>
        ) : null}
        {client.status === 'rejected' ? (
          <button type="button" className="adm-btn" onClick={() => setDialog('pending')}>
            {C.reopen}
          </button>
        ) : null}
      </div>
      {error ? (
        <p className="adm-error" role="alert">
          {error}
        </p>
      ) : null}
      {kept?.length ? (
        <section className="client-kept" aria-labelledby={keptId}>
          <h4 id={keptId} className="adm-label">
            {C.stillBooked}
          </h4>
          <p className="adm-small adm-muted">{C.stillBookedText}</p>
          <ul className="detail-list">
            {kept.map((a) => (
              <li key={a.id}>
                <Link to={`/admin/appointments/${a.id}`}>{`${dayAndTime(a.startAt)} · ${servicesName(a)}`}</Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <RejectDialog client={client} open={dialog === 'reject'} onClose={() => setDialog(null)} />
      {['suspended', 'approved', 'pending'].map((s) => (
        <StatusDialog
          key={s}
          client={client}
          status={s}
          open={dialog === s}
          onClose={() => setDialog(null)}
          onDone={(saved) => setKept(s === 'suspended' ? (saved.upcomingAppointments ?? []) : null)}
        />
      ))}
    </section>
  )
}

function Tier({ client }) {
  const change = useClientTier()
  const tierDone = useJustDone(change)
  const announce = useAnnounce()
  const [error, setError] = useState('')
  const set = (tier) =>
    tier === client.tier
      ? null
      : change.mutateAsync({ id: client.id, tier }).then(
          () => announce(C.tierSaid(tier)),
          (e) => setError(messageFor(e, 'admin')),
        )
  return (
    <section className="detail-block">
      <h3 className="adm-h2">{C.tierTitle}</h3>
      <div className="adm-row-acts" role="group" aria-label={C.tierTitle}>
        {['new', 'returning'].map((t) => (
          <button
            key={t}
            type="button"
            className="adm-chip"
            aria-pressed={client.tier === t}
            disabled={change.isPending}
            aria-busy={(change.isPending && change.variables?.tier === t) || undefined}
            data-done={tierDone && change.variables?.tier === t ? '' : undefined}
            onClick={() => set(t)}
          >
            {C.tierWords[t]}
          </button>
        ))}
      </div>
      {error ? (
        <p className="adm-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  )
}

function Matches({ client, matches }) {
  const [linking, setLinking] = useState(null)
  const id = useId()
  if (!matches?.length) return null
  return (
    <section className="detail-block" aria-labelledby={id}>
      <h3 id={id} className="adm-h2">
        {C.matchesTitle}
      </h3>
      <p className="adm-small adm-muted">{C.matchesText}</p>
      <ul className="detail-list">
        {matches.map((m) => (
          <li key={m.id} className="client-match">
            <span>{[fullName(m), m.phone ? formatPhone(m.phone) : null, C.joined(formatDayShort(salonDateOf(m.createdAt, TZ_FALLBACK)))].filter(Boolean).join(' · ')}</span>
            <button type="button" className="adm-btn" onClick={() => setLinking(m)}>
              {C.linkName(fullName(m))}
            </button>
          </li>
        ))}
      </ul>
      {linking ? <LinkDialog into={client} from={linking} open onClose={() => setLinking(null)} /> : null}
    </section>
  )
}

function History({ clientId, tz }) {
  const id = useId()
  const [scope, setScope] = useState('upcoming')
  const pages = useClientHistory(clientId, scope)
  const rows = pages.data?.pages.flatMap((p) => p.data) ?? []
  return (
    <section className="detail-block" aria-labelledby={id}>
      <h3 id={id} className="adm-h2">
        {C.history}
      </h3>
      <div role="tablist" aria-label={C.history} className="clients-tabs">
        {['upcoming', 'past'].map((s) => (
          <button key={s} type="button" role="tab" className="adm-chip" aria-selected={scope === s} onClick={() => setScope(s)}>
            {C[s]}
          </button>
        ))}
      </div>
      {pages.data && rows.length === 0 ? <p className="adm-small adm-muted">{scope === 'past' ? C.noPast : C.noUpcoming}</p> : null}
      <ul className="detail-list">
        {rows.map((a) => (
          <li key={a.id}>
            <Link to={`/admin/appointments/${a.id}`}>{`${dayAndTime(a.startAt, tz)} · ${servicesName(a)}`}</Link>
            {a.status !== 'confirmed' ? <span className="adm-muted">{` · ${APPTS_COPY.statusWords[a.status] ?? a.status}`}</span> : null}
          </li>
        ))}
      </ul>
      {pages.hasNextPage ? (
        <button type="button" className="adm-btn" disabled={pages.isFetchingNextPage} onClick={() => pages.fetchNextPage()}>
          {C.loadMore}
        </button>
      ) : null}
    </section>
  )
}

// One client (F7B-N): details (Edit with the version), status (approve/reject, suspend/reinstate, reopen, each
// asked first with a reason), tier, notes, a walk-in record to link, history, and Book with the client filled in.
export function ClientView({ id, titleId, inPanel = false }) {
  const tz = TZ_FALLBACK
  const query = useClient(id)
  const { openBook } = useBookSheet()
  const client = query.data?.client
  const [version, setSaved] = useVersion(client ?? { version: 0 })
  const [addingStandby, setAddingStandby] = useState(false)

  if (query.error?.status === 404) {
    return (
      <section className="adm-page">
        {inPanel ? (
          <h2 id={titleId} className="adm-h2">
            {C.notFound}
          </h2>
        ) : (
          <PageTitle>{C.notFound}</PageTitle>
        )}
        <p className="adm-text">{C.notFoundText}</p>
      </section>
    )
  }
  if (query.error) {
    return (
      <p className="adm-error" role="alert">
        {messageFor(query.error, 'admin')}
      </p>
    )
  }
  if (!client) return <div className="adm-panel chair-placeholder" aria-hidden="true" id={titleId} />

  const name = fullName(client)
  return (
    <article className="detail client-detail">
      <header className="detail-head">
        {inPanel ? (
          <h2 id={titleId} className="adm-h2 detail-title">
            {name}
          </h2>
        ) : (
          <PageTitle title={name}>{name}</PageTitle>
        )}
        <p className="detail-tags">
          <span className="adm-muted">{[C.tierWords[client.tier], sourceOf(client), C.joined(formatDayShort(salonDateOf(client.createdAt, tz)))].filter(Boolean).join(' · ')}</span>
        </p>
      </header>
      {client.status === 'approved' ? (
        <div className="adm-row-acts detail-actions">
          <button type="button" className="adm-btn" onClick={(e) => openBook({ client }, { instant: fromKeyboard(e) })}>
            {C.book(client.firstName)}
          </button>
          <button type="button" className="adm-btn" onClick={() => setAddingStandby(true)}>
            {STANDBY_COPY.addToStandby}
          </button>
        </div>
      ) : null}
      {addingStandby ? <StandbyAddDialog open client={client} onClose={() => setAddingStandby(false)} /> : null}
      <Details key={`d-${client.id}`} client={client} version={version} onSaved={setSaved} />
      <Status client={client} />
      <Tier client={client} />
      <Notes key={`n-${client.id}`} client={client} version={version} onSaved={setSaved} />
      <Matches client={client} matches={query.data.possibleMatches} />
      <History clientId={client.id} tz={tz} />
    </article>
  )
}

export default function ClientDetailPage() {
  const { id } = useParams()
  return (
    <div className="adm-page">
      <Link className="adm-btn adm-btn--text detail-back" to="/admin/clients">
        <span aria-hidden="true">‹ </span>
        {C.back}
      </Link>
      <ClientView id={id} />
    </div>
  )
}

// From 1024 px, opened from the list: a side panel over it; closing goes back (as appointments, F7A-B)
export function ClientPanel() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const titleId = useId()
  return (
    <Dialog open variant="panel" labelledBy={titleId} onClose={() => navigate(-1)} className="detail-panel" key={location.key}>
      <div className="detail-panel-bar">
        <button type="button" className="adm-btn" onClick={() => navigate(-1)}>
          {C.close}
        </button>
      </div>
      <ClientView id={id} titleId={titleId} inPanel />
    </Dialog>
  )
}
