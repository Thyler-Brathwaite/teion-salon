import { useId, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAdminAppointment, useAppointmentAudit, useBookingLookup, useMarkOutcome, useUpdateOwnerNotes } from '../../api/endpoints/admin.js'
import { messageFor } from '../../api/errors.js'
import PageTitle from '../../layout/PageTitle.jsx'
import { formatPhone } from '../../lib/phone.js'
import { appointmentPrice, forText, hairText, heldMinutes, servicesName } from '../../lib/appointmentText.js'
import { formatDuration } from '../../lib/salonTime.js'
import { singleLine } from '../../lib/singleLine.js'
import Dialog from '../../ui/Dialog.jsx'
import { useAnnounce } from './Announcer.jsx'
import CancelDialog from './CancelDialog.jsx'
import FreedSlot from './FreedSlot.jsx'
import { APPTS_COPY, BOOK_COPY, DETAIL_COPY as C, TODAY_COPY } from './adminCopy.js'
import { TZ_FALLBACK, clock, dayAndTime, fullName, useNow } from './adminTime.js'
import { fromKeyboard, useBookSheet } from './bookSheetState.jsx'
import '../../css/admin/Detail.css'
import { useJustDone } from '../../lib/useJustDone.js'

function OwnerNotes({ appointment }) {
  const save = useUpdateOwnerNotes()
  const done = useJustDone(save)
  const announce = useAnnounce()
  const id = useId()
  const [text, setText] = useState(appointment.ownerNotes ?? '')
  const [error, setError] = useState(null)
  // The latest version known: the appointment's own (it moves with every write, a reschedule included), or the
  // one our save answered with if that is newer (final review, Important 3)
  const [savedVersion, setSavedVersion] = useState(0)
  const version = Math.max(appointment.version, savedVersion)
  const submit = () => {
    setError(null)
    save.mutate(
      { id: appointment.id, ownerNotes: singleLine(text), version },
      {
        onSuccess: (saved) => {
          setSavedVersion(saved.version)
          setText(saved.ownerNotes ?? singleLine(text))
          announce(C.notesSaved)
        },
        onError: (e) => setError(e),
      },
    )
  }
  return (
    <div className="detail-notes">
      <label className="adm-label" htmlFor={id}>
        {C.yourNotes}
      </label>
      <textarea id={id} className="adm-textarea" maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
      {error ? (
        <p className="adm-error" role="alert">
          {messageFor(error, 'admin')}
        </p>
      ) : null}
      <div className="adm-row-acts">
        <button type="button" className="adm-btn" disabled={save.isPending} aria-busy={save.isPending || undefined} data-done={done ? '' : undefined} onClick={submit}>
          {C.saveNotes}
        </button>
        {error?.code === 'VERSION_CONFLICT' ? <ReloadNotes appointmentId={appointment.id} onReloaded={() => setError(null)} /> : null}
      </div>
    </div>
  )
}

function ReloadNotes({ appointmentId, onReloaded }) {
  const query = useAdminAppointment(appointmentId)
  return (
    <button
      type="button"
      className="adm-btn adm-btn--text"
      onClick={async () => {
        const { data } = await query.refetch()
        if (data) onReloaded(data)
      }}
    >
      {C.reload}
    </button>
  )
}

function Activity({ id, timezone }) {
  const [open, setOpen] = useState(false)
  const audit = useAppointmentAudit(id, { enabled: open })
  return (
    <details className="detail-activity" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="adm-h2">{C.activity}</summary>
      {audit.data ? (
        <ul className="detail-list">
          {audit.data.data.map((row) => (
            <li key={row.id} className="detail-activity-row">
              <span>{C.actionWords[row.action] ?? row.action}</span>
              <span className="adm-muted adm-small">{`${dayAndTime(row.at, timezone)} · ${C.actorWords[row.actor?.type] ?? ''}`}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </details>
  )
}

function Outcome({ appointment }) {
  const mark = useMarkOutcome()
  const announce = useAnnounce()
  const [error, setError] = useState(null)
  // Busy on the pressed button only; the visit then leaves this view, so no ✓ (owner's pick R)
  const busy = (outcome) => (mark.isPending && mark.variables?.outcome === outcome) || undefined
  const act = (outcome, said) =>
    mark.mutate({ id: appointment.id, outcome }, { onSuccess: () => announce(said), onError: (e) => setError(messageFor(e, 'admin')) })
  return (
    <>
      <button type="button" className="adm-btn" disabled={mark.isPending} aria-busy={busy('complete')} onClick={() => act('complete', TODAY_COPY.markedCompleted)}>
        {C.completed}
      </button>
      <button type="button" className="adm-btn" disabled={mark.isPending} aria-busy={busy('no-show')} onClick={() => act('no-show', TODAY_COPY.markedNoShow)}>
        {C.noShow}
      </button>
      {error ? (
        <p className="adm-error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  )
}

// FE-ADM-73: Completed ⇄ No-show, for an outcome marked by mistake (the server allows it, 02 §state machine).
// Switching to No-show never makes the client New again: if they are still Returning, say so and point to their page.
function ChangeOutcome({ appointment }) {
  const mark = useMarkOutcome()
  const announce = useAnnounce()
  const [error, setError] = useState(null)
  const [stillReturning, setStillReturning] = useState(false)
  const to = appointment.status === 'completed' ? 'no-show' : 'complete'
  const first = appointment.client?.firstName ?? ''
  const change = () => {
    setError(null)
    setStillReturning(false)
    mark.mutate(
      { id: appointment.id, outcome: to },
      {
        onSuccess: (saved) => {
          announce(C.changedTo[saved.status])
          setStillReturning(saved.status === 'no_show' && saved.client?.tier === 'returning')
        },
        onError: (e) => setError(messageFor(e, 'admin')),
      },
    )
  }
  return (
    <>
      <button type="button" className="adm-btn" disabled={mark.isPending} aria-busy={mark.isPending || undefined} onClick={change}>
        {C.changeTo[appointment.status]}
      </button>
      {error ? (
        <p className="adm-error" role="alert">
          {error}
        </p>
      ) : null}
      {stillReturning && appointment.status === 'no_show' ? (
        <p className="adm-text detail-still">
          {C.stillReturning(first)}{' '}
          <Link to={`/admin/clients/${appointment.client.id}`}>{C.openTheirPage(first)}</Link>
        </p>
      ) : null}
    </>
  )
}

// One appointment (F7A-L): who, what, when, status and source; the client's note and Teion's own; the rules set
// aside, the moves and the activity trail. Actions by state: confirmed and not started → Reschedule, Cancel;
// started → Completed, No-show; completed or no-show → the other (FE-ADM-73). Full page on a phone or a direct visit; a side panel on a laptop (AppointmentPanel).
export function AppointmentView({ id, titleId, inPanel = false }) {
  const timezone = TZ_FALLBACK
  const query = useAdminAppointment(id)
  const { openReschedule, openBook } = useBookSheet()
  const lookup = useBookingLookup()
  const [cancelling, setCancelling] = useState(false)
  const now = useNow()
  const a = query.data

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
        <Link className="adm-btn" to="/admin/appointments">
          {C.back}
        </Link>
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
  if (!a) return <div className="adm-panel chair-placeholder" aria-hidden="true" id={titleId} />

  const title = C.title(fullName(a.client), servicesName(a))
  const started = Date.parse(a.startAt) <= now
  const confirmed = a.status === 'confirmed'

  return (
    <article className="detail">
      <header className="detail-head">
        {inPanel ? (
          <h2 id={titleId} className="adm-h2 detail-title">
            {title}
          </h2>
        ) : (
          <PageTitle title={title}>{title}</PageTitle>
        )}
        <p className="adm-text adm-num">{C.when(`${dayAndTime(a.startAt, timezone)} – ${clock(a.endAt, timezone)}`)}</p>
        <p className="detail-tags">
          <span className="adm-pill">{APPTS_COPY.statusWords[a.status] ?? a.status}</span>
          <span className="adm-muted">{APPTS_COPY.sourceWords[a.source] ?? ''}</span>
        </p>
      </header>

      {confirmed ? (
        <div className="adm-row-acts detail-actions">
          {started ? (
            <Outcome appointment={a} />
          ) : (
            <>
              <button type="button" className="adm-btn" onClick={(e) => openReschedule(a, { instant: fromKeyboard(e) })}>
                {C.reschedule}
              </button>
              <button type="button" className="adm-btn" onClick={() => setCancelling(true)}>
                {C.cancel}
              </button>
            </>
          )}
        </div>
      ) : null}

      {a.status === 'completed' || a.status === 'no_show' ? (
        <div className="adm-row-acts detail-actions">
          <ChangeOutcome key={a.id} appointment={a} />
        </div>
      ) : null}

      {/* P2-L: after a consultation, Teion books the visit it was for, with the client and that service ticked */}
      {a.status === 'completed' && a.service?.kind === 'consultation' ? (
        <div className="adm-row-acts detail-actions">
          <button
            type="button"
            className="adm-btn"
            onClick={async (e) => {
              const instant = fromKeyboard(e)
              const found = await lookup({ clientId: a.client.id, serviceId: a.consultFor?.serviceId ?? null })
              // A fresh draft: nothing from an unfinished booking (another client's services, day, standby or
              // hold) carries over, so the sheet lands on the services with this one suggested (final review)
              openBook(
                { client: found.client, suggested: found.service ? [found.service] : [], service: null, services: null, lengthMinutes: null, date: null, startAt: null, standbyEntryId: null, holdId: null, notes: '' },
                { instant },
              )
            }}
          >
            {C.bookVisit}
          </button>
        </div>
      ) : null}

      {a.status === 'cancelled' && Date.parse(a.startAt) > now ? <FreedSlot appointment={a} timezone={timezone} /> : null}

      <section className="detail-block">
        <h3 className="adm-h2">{C.client}</h3>
        <p className="adm-text">{fullName(a.client)}</p>
        {a.client?.phone ? (
          <a className="adm-btn detail-call" href={`tel:${a.client.phone}`}>
            {C.call(formatPhone(a.client.phone))}
          </a>
        ) : null}
        {a.client?.email ? (
          <p className="adm-text">
            <a href={`mailto:${a.client.email}`}>{a.client.email}</a>
          </p>
        ) : (
          <p className="adm-small adm-muted">{BOOK_COPY.noEmail}</p>
        )}
        <p className="adm-small adm-muted">{BOOK_COPY.tier[a.client?.tier] ?? ''}</p>
      </section>

      <section className="detail-block">
        <h3 className="adm-h2">{C.service}</h3>
        <p className="adm-text">{servicesName(a)}</p>
        {a.lengthSetByOwner ? (
          <>
            <p className="adm-small adm-muted">{C.lengthSet(formatDuration(heldMinutes(a)))}</p>
            <p className="adm-small adm-muted">{appointmentPrice(a)}</p>
          </>
        ) : (
          <p className="adm-small adm-muted">{`${formatDuration(heldMinutes(a))} · ${appointmentPrice(a)}`}</p>
        )}
        {forText(a.consultFor) ? <p className="adm-text">{C.forLine(forText(a.consultFor))}</p> : null}
        {hairText(a.hair) ? <p className="adm-text">{C.hairLine(hairText(a.hair))}</p> : null}
      </section>

      {a.clientNotes ? (
        <section className="detail-block">
          <h3 className="adm-h2">{C.theirNote}</h3>
          <p className="adm-text">{a.clientNotes}</p>
        </section>
      ) : null}

      <OwnerNotes key={a.id} appointment={a} />

      {a.policyOverrides?.length ? (
        <section className="detail-block">
          <h3 className="adm-h2">{C.overrides}</h3>
          <ul className="detail-list">
            {a.policyOverrides.map((o) => (
              <li key={o.rule}>{`${C.overrideWords[o.rule] ?? o.rule}: ${o.reason}`}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {a.rescheduleHistory?.length ? (
        <section className="detail-block">
          <h3 className="adm-h2">{C.history}</h3>
          <ul className="detail-list">
            {a.rescheduleHistory.map((h) => (
              <li key={h.at + h.toStartAt}>{C.movedFrom(dayAndTime(h.fromStartAt, timezone), dayAndTime(h.toStartAt, timezone))}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <Activity id={a.id} timezone={timezone} />

      {confirmed && !started ? <CancelDialog appointment={a} open={cancelling} onClose={() => setCancelling(false)} timezone={timezone} /> : null}
    </article>
  )
}

export default function AppointmentDetailPage() {
  const { id } = useParams()
  return (
    <div className="adm-page">
      <Link className="adm-btn adm-btn--text detail-back" to="/admin/appointments">
        <span aria-hidden="true">‹ </span>
        {C.back}
      </Link>
      <AppointmentView id={id} />
    </div>
  )
}

// On a laptop, opened from Today or the list: a side panel over that page; closing it goes back (F7A-B)
export function AppointmentPanel() {
  const { id } = useParams()
  const navigate = useNavigate()
  const titleId = useId()
  return (
    <Dialog open variant="panel" labelledBy={titleId} onClose={() => navigate(-1)} className="detail-panel">
      <div className="detail-panel-bar">
        <button type="button" className="adm-btn" onClick={() => navigate(-1)}>
          {C.close}
        </button>
      </div>
      <AppointmentView id={id} titleId={titleId} inPanel />
    </Dialog>
  )
}
