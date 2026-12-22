import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'react-toastify'
import { useAdminServices, useOwnerBook, useReschedule } from '../../api/endpoints/admin.js'
import { hashText, intentKey, keepsKey, settleIntent } from '../../lib/idempotency.js'
import { servicesName } from '../../lib/appointmentText.js'
import { formatServicePrice, formatTotal } from '../../lib/price.js'
import { formatDuration, formatDurationRange, salonToday } from '../../lib/salonTime.js'
import { serviceSections } from './serviceList.js'
import { singleLine } from '../../lib/singleLine.js'
import { submitWithRetries } from '../../lib/submitWithRetries.js'
import Dialog from '../../ui/Dialog.jsx'
import { useAnnounce } from './Announcer.jsx'
import ClientPicker from './ClientPicker.jsx'
import WhenStep from './WhenStep.jsx'
import { BOOK_COPY as C, STANDBY_COPY } from './adminCopy.js'
import { TZ_FALLBACK, clock, dayAndTime, fullName, shortName } from './adminTime.js'
import { fromKeyboard, useBookSheet } from './bookSheetState.jsx'
import { OVERRIDABLE, RULE_SENTENCE, TIME_CODES, refusalText } from './overrideCopy.js'
import '../../css/admin/BookSheet.css'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const serviceLine = (s) => `${s.name} · ${formatDurationRange(s.shortestMinutes, s.durationMinutes)} · ${formatServicePrice(s)}`
const MAX_SERVICES = 4
const MAX_LENGTH = 720
// Several services are one block: their summed (longest) times and the largest gap, grown until the
// block ends on the 15-minute grid (P1-I; shown as the server holds it, which decides)
const GRID = 15
const summedLength = (list) => list.reduce((sum, s) => sum + s.durationMinutes, 0)
const gapOf = (list, length) => {
  const gap = Math.max(...list.map((s) => s.bufferAfterMinutes ?? 15))
  return Math.ceil((length + gap) / GRID) * GRID - length
}
// The steps land on quarter hours, so a sum off the grid (a consultation's 20 minutes) snaps to one
const shorterThan = (length) => Math.max(GRID, Math.ceil(length / GRID) * GRID - GRID)
const longerThan = (length) => Math.min(MAX_LENGTH, Math.floor(length / GRID) * GRID + GRID)
const servicesLine = (list, length) =>
  list.length === 1 && length === list[0].durationMinutes ? serviceLine(list[0]) : `${list.map((s) => s.name).join(' + ')} · ${formatDuration(length)} · ${formatTotal(list)}`

function Summary({ label, value, change, onChange }) {
  return (
    <div className="book-summary">
      <span className="book-summary-label">{label}</span>
      <span className="book-summary-value">{value}</span>
      {change ? (
        <button type="button" className="adm-btn adm-btn--text" aria-label={change} onClick={onChange}>
          {C.changeWord}
        </button>
      ) : null}
    </div>
  )
}

// 1–4 services (P1-J), grouped as on the Services screen (P2-K): every group, then the consultation; each row
// its name, then its time and price; the total and the time it holds in one line right above Continue
function ServiceStep({ initial = [], onChoose }) {
  const services = useAdminServices()
  const [picked, setPicked] = useState(() => initial.map((s) => s.id))
  const list = (services.data?.data ?? []).filter((s) => s.active && !s.archivedAt)
  const { sections } = serviceSections(list)
  const chosen = picked.map((id) => list.find((s) => s.id === id)).filter(Boolean)
  const full = chosen.length >= MAX_SERVICES
  const toggle = (id, on) => setPicked((p) => (on ? [...p, id] : p.filter((x) => x !== id)))
  const firstId = sections[0]?.services[0]?.id
  return (
    <div className="book-step book-services">
      <fieldset className="book-services-list">
        <legend className="book-step-title">{C.services}</legend>
        {sections.map((g) => (
          <div key={g.key} className="book-service-group">
            {sections.length > 1 ? <p className="adm-label book-service-group-name">{g.name}</p> : null}
            {g.services.map((s) => {
              const on = picked.includes(s.id)
              const autofocus = s.id === firstId
              return (
                <label key={s.id} className="adm-choice book-service">
                  <input type="checkbox" checked={on} disabled={full && !on} data-autofocus={autofocus ? '' : undefined} onChange={(e) => toggle(s.id, e.target.checked)} />
                  <span className="book-service-text">
                    <span className="book-service-name">{s.name}</span>
                    {/* Read as "name · time · price"; seen as two lines */}
                    {' '}
                    <span className="visually-hidden">·</span>{' '}
                    <span className="book-service-meta">{`${formatDurationRange(s.shortestMinutes, s.durationMinutes)} · ${formatServicePrice(s)}`}</span>
                  </span>
                </label>
              )
            })}
          </div>
        ))}
      </fieldset>
      {full ? <p className="adm-small adm-muted">{C.upTo4}</p> : null}
      {chosen.length ? (
        <p className="adm-text book-total-line">
          <b>{formatTotal(chosen)}</b>
          <span className="adm-muted">{C.holds(formatDuration(summedLength(chosen)), gapOf(chosen, summedLength(chosen)))}</span>
        </p>
      ) : null}
      <button type="button" className="adm-btn adm-btn--primary" disabled={!chosen.length} onClick={() => onChoose(chosen)}>
        {C.continue}
      </button>
    </div>
  )
}

// The length the block holds (P1-J): from the sum, in steps that land on quarter hours; the gap after it is shown, not set
function LengthControl({ length, gap, onChange }) {
  const id = useId()
  return (
    <div className="book-length" role="group" aria-labelledby={id}>
      <span id={id} className="adm-label">
        {C.length}
      </span>
      <div className="book-length-row">
        <button type="button" className="adm-btn book-length-step" aria-label={C.shorter} disabled={length <= GRID} onClick={() => onChange(shorterThan(length))}>
          <span className="book-length-mark" aria-hidden="true" />
        </button>
        <span className="adm-num book-length-value">{formatDuration(length)}</span>
        <button type="button" className="adm-btn book-length-step" aria-label={C.longer} disabled={length >= MAX_LENGTH} onClick={() => onChange(longerThan(length))}>
          <span className="book-length-mark book-length-mark--plus" aria-hidden="true" />
        </button>
      </div>
      <p className="adm-small adm-muted">{C.holds(formatDuration(length), gap)}</p>
    </div>
  )
}

function OverrideBox({ rule, moving, onSend }) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState(null)
  const id = useId()
  const send = () => {
    const text = singleLine(reason)
    if (!text || text.length > 300) return setError(C.reasonNeeded)
    setError(null)
    return onSend(text)
  }
  return (
    <div className="book-override" role="group" aria-labelledby={`${id}-s`}>
      <p id={`${id}-s`} className="adm-text book-override-rule">
        {RULE_SENTENCE[rule]}
      </p>
      <div className="adm-field">
        <label className="adm-label" htmlFor={id}>
          {C.reason}
        </label>
        <textarea id={id} className="adm-textarea" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} data-autofocus />
      </div>
      {error ? <p className="adm-error">{error}</p> : null}
      <button type="button" className="adm-btn adm-btn--primary" onClick={send}>
        {moving ? C.moveAnyway : C.bookAnyway}
      </button>
    </div>
  )
}

function SheetBody({ titleId, onCloseClick }) {
  const sheet = useBookSheet()
  const queryClient = useQueryClient()
  const announce = useAnnounce()
  const book = useOwnerBook()
  const move = useReschedule()
  const timezone = TZ_FALLBACK
  const today = salonToday(new Date(), timezone).date
  const moving = sheet.reschedule
  const [local, setLocal] = useState({})
  const d = moving ? local : sheet.draft
  const patch = moving ? (p) => setLocal((x) => ({ ...x, ...p })) : sheet.updateDraft
  const client = moving ? moving.client : d.client
  // Teion's 1–4 services (P1-I); a draft from standby or a hold names one
  const services = moving ? (moving.services?.length ? moving.services : [moving.service]) : (d.services ?? (d.service ? [d.service] : []))
  const service = services[0] ?? null
  const sum = summedLength(services)
  // null: the sum (nothing sent). A reschedule keeps the block it holds, so whenever that differs from the
  // services' times today (several services, Teion's length, or a service edited since), the times follow it.
  // "Today" is the live list: the appointment's own services are snapshots of how they were when booked.
  const live = useAdminServices().data?.data
  const todaySum = services.reduce((total, s) => total + (live?.find((x) => x.id === s.id)?.durationMinutes ?? s.durationMinutes), 0)
  const held = moving ? (moving.lengthMinutes ?? (Date.parse(moving.endAt) - Date.parse(moving.startAt)) / 60_000) : null
  // Until the live list is in, the held length is the safe answer (the server keeps it either way)
  const setLength = moving ? (!live || held !== todaySum ? held : null) : (d.lengthMinutes ?? null)
  const length = setLength ?? sum
  const serviceIds = services.map((s) => s.id)
  const [phaseState, setPhaseState] = useState({ key: '', value: {} })
  const [notice, setNotice] = useState(null)
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  // The overrides of a request whose outcome is unknown (network, 5xx): Book sends them again, so the same body
  // and key go again and the server can replay it (final review, Important 2)
  const unsettled = useRef({ key: '', overrides: [] })
  // The body unmounts when the sheet closes; a request still running then reports by toast (Important 4)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const notesId = useId()
  const notifyId = useId()
  const noEmailId = useId()

  const bookingKey = `${client?.id ?? ''}|${serviceIds.join(',')}|${setLength ?? ''}`
  const phase = phaseState.key === bookingKey ? phaseState.value : {}
  const setPhase = (value) => setPhaseState({ key: bookingKey, value })

  const steps = moving ? ['when', 'check'] : ['who', 'service', 'when', 'check']
  const answered = { who: Boolean(client), service: services.length > 0, when: Boolean(d.startAt) }
  const current = steps.find((s) => s === 'check' || !answered[s])
  const hasEmail = Boolean(client?.email)
  const notify = hasEmail && (d.notify ?? true)

  const handle = (e, overrides) => {
    const code = e?.code
    if (OVERRIDABLE.has(code) && !overrides.some((o) => o.rule === code)) {
      setPhase({ override: { rule: code, prior: overrides } })
    } else if (TIME_CODES.has(code)) {
      queryClient.invalidateQueries({ queryKey: ['admin'] })
      patch({ startAt: null, holdId: null })
      setNotice(moving && code === 'SLOT_UNAVAILABLE' ? `${C.notMoved} ${refusalText(e)}` : refusalText(e))
      setPhase({})
    } else if (code === 'INVALID_STATE_TRANSITION' && !moving && d.standbyEntryId && e?.details?.standbyEntryId) {
      // The entry was booked, removed or expired meanwhile: drop the link, so the next Book books without it
      patch({ standbyEntryId: null })
      setPhase({ error: STANDBY_COPY.notOnList(fullName(client)) })
    } else if (e?.status === 422 && code === 'SERVICE_UNAVAILABLE' && !moving) {
      queryClient.invalidateQueries({ queryKey: ['admin'] })
      patch({ service: null, services: null, lengthMinutes: null })
      setPhase({ error: refusalText(e) })
    } else {
      setPhase({ error: moving && e?.status === 409 ? `${C.notMoved} ${refusalText(e)}` : refusalText(e) })
    }
  }

  const submit = async (overrides = []) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    const notes = singleLine(d.notes)
    let body
    let intent
    let send
    if (moving) {
      body = { startAt: d.startAt, notifyClient: notify, ...(overrides.length ? { overrides } : {}) }
      intent = `admin-move:${moving.id}:${hashText(JSON.stringify(body))}`
      send = (idempotencyKey) => move.mutateAsync({ id: moving.id, body, idempotencyKey })
    } else {
      body = {
        clientId: client.id,
        // One service as before; several as serviceIds, in order; a length only when Teion changed it
        ...(services.length > 1 ? { serviceIds } : { serviceId: service.id }),
        ...(setLength != null ? { lengthMinutes: setLength } : {}),
        startAt: d.startAt,
        notifyClient: notify,
        ...(overrides.length ? { overrides } : {}),
        ...(notes ? { ownerNotes: notes } : {}),
        ...(d.standbyEntryId ? { standbyEntryId: d.standbyEntryId } : {}),
        ...(d.holdId ? { holdId: d.holdId } : {}),
      }
      intent = `admin-book:${client.id}:${serviceIds.join('+')}:${d.startAt}:${hashText(JSON.stringify(body))}`
      send = (idempotencyKey) => book.mutateAsync({ body, idempotencyKey })
    }
    const key = intentKey(intent)
    try {
      const appt = await submitWithRetries(() => send(key), { wait: sleep })
      settleIntent(intent, null)
      const name = shortName(appt.client ?? client)
      const when = dayAndTime(appt.startAt, timezone)
      toast(
        <div className="adm-toast">
          <span>{(moving ? C.moved : C.booked)(name, when)}</span>{' '}
          <Link to={`/admin/appointments/${appt.id}`}>{C.view}</Link>
        </div>,
      )
      announce((moving ? C.movedSaid : C.bookedSaid)(name, clock(appt.startAt, timezone)))
      unsettled.current = { key: '', overrides: [] }
      // Closed meanwhile (and perhaps opened again for the next caller): only mark the landing
      if (mounted.current) sheet.finish(appt.id)
      else sheet.finishLate(appt.id, { keepDraft: Boolean(moving) })
    } catch (e) {
      settleIntent(intent, e)
      unsettled.current = { key: bookingKey, overrides: keepsKey(e) ? overrides : [] }
      if (mounted.current) handle(e, overrides)
      else toast((moving ? C.notMoved2 : C.notBooked)(refusalText(e)))
    } finally {
      running.current = false
      if (mounted.current) setBusy(false)
    }
  }

  useEffect(() => {
    if (moving && d.startAt) document.getElementById(`${titleId}-check`)?.focus()
  }, [moving, d.startAt, titleId])

  const chooseTime = (t) => {
    unsettled.current = { key: '', overrides: [] }
    setNotice(null)
    setPhase({})
    patch(t.startAt !== d.startAt ? { ...t, holdId: null } : t)
  }

  if (sheet.ask) {
    return (
      <div className="book">
        <div className="book-head">
          <h2 id={titleId} className="adm-h2">
            {C.title}
          </h2>
        </div>
        <p className="adm-text">{C.continueFor(shortName(sheet.draft.client))}</p>
        <p className="adm-small adm-muted">{`${(sheet.draft.services ?? (sheet.draft.service ? [sheet.draft.service] : [])).map((s) => s.name).join(' + ')} · ${dayAndTime(sheet.draft.startAt, timezone)}`}</p>
        <div className="adm-row-acts">
          <button type="button" className="adm-btn adm-btn--primary" onClick={() => sheet.answerAsk('continue')} data-autofocus>
            {C.continueDraft}
          </button>
          <button type="button" className="adm-btn" onClick={() => sheet.answerAsk('restart')}>
            {C.startOver}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="book">
      <div className="book-head">
        <h2 id={titleId} className="adm-h2">
          {moving ? C.moveTitle : C.title}
        </h2>
        <div className="adm-row-acts">
          {!moving && Object.values(sheet.draft).some(Boolean) ? (
            <button type="button" className="adm-btn adm-btn--text" onClick={sheet.clearDraft}>
              {C.clear}
            </button>
          ) : null}
          <button type="button" className="adm-btn" onClick={onCloseClick}>
            {C.close}
          </button>
        </div>
      </div>

      {moving ? (
        <>
          <Summary label={C.who} value={fullName(client)} />
          <Summary label={C.service} value={servicesName(moving)} />
        </>
      ) : null}
      {!moving && (d.standbyEntryId || d.holdId) ? (
        <p className="adm-small adm-muted book-from">
          {d.standbyEntryId ? <span>{STANDBY_COPY.fromStandby}</span> : null}
          {d.standbyEntryId && d.holdId ? <span aria-hidden="true"> · </span> : null}
          {d.holdId ? <span>{STANDBY_COPY.usesHold}</span> : null}
        </p>
      ) : null}

      {steps.map((step) => {
        if (step === current) {
          if (step === 'who') return <ClientPicker key="who" onChoose={(c, extra = {}) => patch({ client: c, emailDropped: Boolean(extra.emailDropped), standbyEntryId: null, holdId: null, suggested: null })} />
          if (step === 'service') {
            return (
              <ServiceStep
                key="service"
                // "Book their visit" (P2-L) suggests the service the consultation was for, without choosing it
                initial={services.length ? services : (d.suggested ?? [])}
                // A changed choice drops the standby link and hold, as before, unless it is the same one service
                onChoose={(list) =>
                  patch({
                    services: list,
                    service: list[0],
                    suggested: null,
                    lengthMinutes: null,
                    ...(list.length === 1 && list[0].id === d.service?.id ? {} : { standbyEntryId: null, holdId: null }),
                  })
                }
              />
            )
          }
          if (step === 'when') {
            return (
              <section key="when" className="book-step" aria-labelledby={`${titleId}-when`}>
                <h3 id={`${titleId}-when`} className="book-step-title" tabIndex={-1} data-autofocus>
                  {C.when}
                </h3>
                {!moving ? (
                  <LengthControl length={length} gap={gapOf(services, length)} onChange={(next) => patch({ lengthMinutes: next === sum ? null : next, startAt: null })} />
                ) : null}
                <WhenStep serviceIds={serviceIds} lengthMinutes={setLength} today={today} day={d.date} timezone={timezone} notice={notice} moving={moving} onChoose={chooseTime} />
              </section>
            )
          }
          return (
            <section key="check" className="book-step book-check" aria-labelledby={`${titleId}-check`}>
              <h3 id={`${titleId}-check`} className="book-step-title" tabIndex={-1} data-autofocus>
                {C.check}
              </h3>
              <p className="adm-text">{C.at(dayAndTime(d.startAt, timezone))}</p>
              {!moving ? (
                <div className="adm-field">
                  <label className="adm-label" htmlFor={notesId}>
                    {C.notes}
                  </label>
                  <textarea id={notesId} className="adm-textarea" maxLength={1000} value={d.notes ?? ''} onChange={(e) => patch({ notes: e.target.value })} />
                </div>
              ) : null}
              <label className="adm-choice">
                <input
                  id={notifyId}
                  type="checkbox"
                  checked={notify}
                  disabled={!hasEmail}
                  aria-describedby={hasEmail ? undefined : noEmailId}
                  onChange={(e) => patch({ notify: e.target.checked })}
                />
                {C.notify}
              </label>
              {!hasEmail ? (
                <p id={noEmailId} className="adm-small adm-muted">
                  {C.noEmail}
                </p>
              ) : null}
              {phase.error ? (
                <p className="adm-error" role="alert">
                  {phase.error}
                </p>
              ) : null}
              {phase.override ? (
                <OverrideBox
                  key={phase.override.rule}
                  rule={phase.override.rule}
                  moving={Boolean(moving)}
                  onSend={(reason) => submit([...phase.override.prior, { rule: phase.override.rule, reason }])}
                />
              ) : (
                <button type="button" className="adm-btn adm-btn--primary book-submit" disabled={busy} aria-busy={busy} onClick={() => submit(unsettled.current.key === bookingKey ? unsettled.current.overrides : [])}>
                  {moving ? C.move : C.book}
                </button>
              )}
            </section>
          )
        }
        if (step === 'who' && answered.who) {
          return (
            <div key="who">
              <Summary label={C.who} value={fullName(client)} change={C.change.who} onChange={() => patch({ client: null, emailDropped: false })} />
              {!moving && d.emailDropped ? <p className="adm-small adm-error book-email-dropped">{C.emailDropped}</p> : null}
            </div>
          )
        }
        if (step === 'service' && answered.service) {
          return (
            <Summary key="service" label={C.service} value={servicesLine(services, length)} change={C.change.service} onChange={() => patch({ service: null, services: null, startAt: null })} />
          )
        }
        if (step === 'when' && answered.when) {
          return <Summary key="when" label={C.when} value={dayAndTime(d.startAt, timezone)} change={C.change.when} onChange={() => patch({ startAt: null })} />
        }
        return null
      })}
    </div>
  )
}

// The one Book sheet (spec §4, F7A-H): a bottom sheet on phones, a side panel from 768 px, over whatever
// Teion is looking at. Steps in phone-call order fold into one-line summaries with Change.
export default function BookSheet() {
  const sheet = useBookSheet()
  const titleId = useId()
  const escaped = useRef(false)
  const current = sheet.ask ? 'ask' : sheet.reschedule ? 'move' : sheet.draft.client ? (sheet.draft.service ? (sheet.draft.startAt ? 'check' : 'when') : 'service') : 'who'
  return (
    <Dialog
      open={sheet.open}
      variant="panel"
      instant={sheet.instant}
      labelledBy={titleId}
      focusKey={current}
      className="book-sheet"
      onEscape={() => {
        escaped.current = true
      }}
      onClose={() => {
        sheet.closeBook({ instant: escaped.current })
        escaped.current = false
      }}
    >
      <SheetBody titleId={titleId} onCloseClick={(e) => sheet.closeBook({ instant: fromKeyboard(e) })} />
    </Dialog>
  )
}
