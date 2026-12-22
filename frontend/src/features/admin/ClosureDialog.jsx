import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAdminAppointments, useCreateClosure } from '../../api/endpoints/admin.js'
import { messageFor } from '../../api/errors.js'
import { intentKey, settleIntent } from '../../lib/idempotency.js'
import { formatClock } from '../../lib/salonTime.js'
import { singleLine } from '../../lib/singleLine.js'
import Dialog from '../../ui/Dialog.jsx'
import { useAnnounce } from './Announcer.jsx'
import { dayAndTime, shortName } from './adminTime.js'
import { CLOSURES_COPY as C } from './scheduleCopy.js'
import { TIMES, minutesOf, salonIso, salonTodayOf, spanOf, wholeDays } from './scheduleTime.js'
import { servicesName } from '../../lib/appointmentText.js'

function TimeSelect({ label, value, onChange }) {
  return (
    <label className="adm-field">
      <span className="adm-label">{label}</span>
      <select className="adm-select" value={value} onChange={(e) => onChange(e.target.value)}>
        {TIMES.map((t) => (
          <option key={t} value={t}>
            {formatClock(t, { minutes: true })}
          </option>
        ))}
      </select>
    </label>
  )
}

// The appointments a refused closure would cover, by the ids the server named (read for those days). Follow-up D:
// Teion can cancel exactly these and close in one step, emailing the clients (ticked by default).
function Conflicts({ ids, startedIds, startAt, endAt, tz, changed, notify, onNotify, onConfirm, pending }) {
  const { first, last } = spanOf(startAt, endAt, tz, '')
  // Read fresh (remounted per set of ids), so a set that grew shows its new appointment (final review)
  const list = useAdminAppointments({ from: first, to: last, sort: 'start_asc', limit: 100 }, { fresh: true })
  const rows = (list.data?.data ?? []).filter((a) => ids.includes(a.id))
  return (
    <div className="closure-conflicts">
      <div className="adm-error" role="alert">
        {changed ? <p>{C.conflictChanged}</p> : null}
        <p>{C.conflict(ids.length)}</p>
      </div>
      {rows.length ? (
        <ul aria-label={C.conflictList}>
          {rows.map((a) => (
            <li key={a.id}>
              <Link to={`/admin/appointments/${a.id}`}>{[shortName(a.client), dayAndTime(a.startAt, tz), servicesName(a), ...(a.client?.email ? [] : [C.noEmail])].join(' · ')}</Link>
            </li>
          ))}
        </ul>
      ) : null}
      {startedIds.length ? <p className="adm-small">{C.started(startedIds.length)}</p> : null}
      {/* Offered only for a set Teion can see in full, with nothing in it that has started */}
      {ids.length && !startedIds.length && !list.isFetching && rows.length === ids.length ? (
        <div className="closure-cancel">
          <label className="adm-choice">
            <input type="checkbox" checked={notify} onChange={(e) => onNotify(e.target.checked)} />
            {C.emailEach}
          </label>
          <button type="button" className="adm-btn adm-btn--danger" disabled={pending} aria-busy={pending} onClick={onConfirm}>
            {C.cancelAndClose(ids.length)}
          </button>
          <p className="adm-small">{C.orMoveFirst}</p>
        </div>
      ) : null}
    </div>
  )
}

// Add closure (F7C1-E): whole days or part of one, a public label and a private reason. One key per opening
// of the dialog: a retry after a dropped connection reuses it, a new opening makes a new one (FE-ADM-21e).
// initial (public holidays, from Today › Needs you): the holiday's whole day and name, and its holidayKey, sent
// while the form still closes exactly that day.
export default function ClosureDialog({ tz, initial = null, onClose }) {
  const titleId = useId()
  const ids = { first: useId(), last: useId(), day: useId(), label: useId(), reason: useId() }
  const [intent] = useState(() => `admin-closure:${crypto.randomUUID()}`)
  const [cancelIntent] = useState(() => `admin-closure-cancel:${crypto.randomUUID()}`)
  const [notify, setNotify] = useState(true)
  const create = useCreateClosure()
  const announce = useAnnounce()
  const today = salonTodayOf(tz)
  const [f, setF] = useState({ kind: 'whole', first: initial?.first ?? today, last: initial?.last ?? today, day: today, from: '09:00', to: '17:00', label: initial?.label ?? '', reason: '' })
  const [problem, setProblem] = useState('')
  const [error, setError] = useState(null)
  // Any change to the form drops a refusal's panel, so Cancel and close never sends an older span (final review)
  const set = (k) => (e) => {
    setError(null)
    setF((s) => ({ ...s, [k]: e.target.value }))
  }
  const setTo = (k) => (value) => {
    setError(null)
    setF((s) => ({ ...s, [k]: value }))
  }

  const span = () => (f.kind === 'whole' ? wholeDays(f.first, f.last, tz) : { startAt: salonIso(f.day, f.from, tz), endAt: salonIso(f.day, f.to, tz) })

  const submit = async () => {
    setError(null)
    if (f.kind === 'whole' && (!f.first || !f.last)) return setProblem(C.pickDays)
    if (f.kind === 'part' && !f.day) return setProblem(C.pickDay)
    if (f.kind === 'whole' && f.last < f.first) return setProblem(C.lastBeforeFirst)
    if (f.kind === 'part' && minutesOf(f.to) <= minutesOf(f.from)) return setProblem(C.endBeforeStart)
    setProblem('')
    const label = singleLine(f.label)
    const reason = singleLine(f.reason)
    const key = initial?.holidayKey
    const holiday = key && f.kind === 'whole' && f.first === key && f.last === key ? { holidayKey: key } : {}
    const body = { ...span(), ...(label ? { publicLabel: label } : {}), ...(reason ? { reason } : {}), ...holiday }
    try {
      const made = await create.mutateAsync({ body, idempotencyKey: intentKey(intent) })
      settleIntent(intent, null)
      done(made, C.added)
    } catch (e) {
      settleIntent(intent, e)
      setError({ e, body })
    }
  }

  const done = (made, first) => {
    const removed = made?.standbyRemoved ?? 0
    announce([first, removed ? C.standbyRemoved(removed) : null].filter(Boolean).join(' '))
    onClose()
  }

  // Follow-up D: the refused span again, with the appointments it named; its own key, as the body differs
  const confirmCancel = async () => {
    const body = { ...error.body, cancelAppointments: { appointmentIds: error.e.details?.appointmentIds ?? [], notifyClient: notify } }
    try {
      const made = await create.mutateAsync({ body, idempotencyKey: intentKey(cancelIntent) })
      settleIntent(cancelIntent, null)
      done(made, C.closedCancelled(made?.cancelledAppointmentIds?.length ?? body.cancelAppointments.appointmentIds.length))
    } catch (e) {
      settleIntent(cancelIntent, e)
      setError({ e, body: error.body, changed: e.code === 'CLOSURE_CONFLICTS_WITH_APPOINTMENTS' })
    }
  }

  const code = error?.e?.code
  return (
    <Dialog open onClose={onClose} labelledBy={titleId} variant="admin">
      <div className="cancel-dialog closure-dialog">
        <h2 id={titleId} className="adm-h2">
          {C.addTitle}
        </h2>
        <fieldset className="adm-field">
          <legend className="adm-label">{C.howLong}</legend>
          {['whole', 'part'].map((k) => (
            <label key={k} className="adm-choice">
              <input type="radio" name={`${titleId}-kind`} value={k} checked={f.kind === k} onChange={set('kind')} />
              {C.kind[k]}
            </label>
          ))}
        </fieldset>
        {f.kind === 'whole' ? (
          <div className="closure-row">
            <div className="adm-field">
              <label className="adm-label" htmlFor={ids.first}>
                {C.firstDay}
              </label>
              <input id={ids.first} className="adm-input" type="date" min={today} value={f.first} onChange={set('first')} />
            </div>
            <div className="adm-field">
              <label className="adm-label" htmlFor={ids.last}>
                {C.lastDay}
              </label>
              <input id={ids.last} className="adm-input" type="date" min={today} value={f.last} onChange={set('last')} />
            </div>
          </div>
        ) : (
          <div className="closure-row">
            <div className="adm-field">
              <label className="adm-label" htmlFor={ids.day}>
                {C.day}
              </label>
              <input id={ids.day} className="adm-input" type="date" min={today} value={f.day} onChange={set('day')} />
            </div>
            <TimeSelect label={C.from} value={f.from} onChange={setTo('from')} />
            <TimeSelect label={C.to} value={f.to} onChange={setTo('to')} />
          </div>
        )}
        <div className="adm-field">
          <label className="adm-label" htmlFor={ids.label}>
            {C.publicLabel}
          </label>
          <input id={ids.label} className="adm-input" value={f.label} onChange={set('label')} maxLength={60} autoComplete="off" aria-describedby={`${ids.label}-hint`} />
          <p id={`${ids.label}-hint`} className="adm-small adm-muted">
            {C.publicHint}
          </p>
        </div>
        <div className="adm-field">
          <label className="adm-label" htmlFor={ids.reason}>
            {C.reason}
          </label>
          <input id={ids.reason} className="adm-input" value={f.reason} onChange={set('reason')} maxLength={300} autoComplete="off" aria-describedby={`${ids.reason}-hint`} />
          <p id={`${ids.reason}-hint`} className="adm-small adm-muted">
            {C.reasonHint}
          </p>
        </div>
        {problem ? (
          <p className="adm-error" role="alert">
            {problem}
          </p>
        ) : null}
        {code === 'CLOSURE_CONFLICTS_WITH_APPOINTMENTS' ? (
          <Conflicts
            key={(error.e.details?.appointmentIds ?? []).join(',')}
            ids={error.e.details?.appointmentIds ?? []}
            startedIds={error.e.details?.startedIds ?? []}
            startAt={error.body.startAt}
            endAt={error.body.endAt}
            tz={tz}
            changed={Boolean(error.changed)}
            notify={notify}
            onNotify={setNotify}
            onConfirm={confirmCancel}
            pending={create.isPending}
          />
        ) : error ? (
          <p className="adm-error" role="alert">
            {code === 'SLOT_UNAVAILABLE' ? (error.e.details?.holdIds?.length ? C.holdInTheWay : C.closedOrTaken) : messageFor(error.e, 'admin')}
          </p>
        ) : null}
        <div className="adm-row-acts">
          {/* While the conflict panel offers Cancel and close, that is the main action; Add closure steps back */}
          <button type="button" className={code === 'CLOSURE_CONFLICTS_WITH_APPOINTMENTS' ? 'adm-btn' : 'adm-btn adm-btn--primary'} disabled={create.isPending} aria-busy={create.isPending} onClick={submit}>
            {C.add}
          </button>
          <button type="button" className="adm-btn" onClick={onClose}>
            {C.cancel}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
