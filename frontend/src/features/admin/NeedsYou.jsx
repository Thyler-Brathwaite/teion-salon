import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApproveClient, useKeepHolidayOpen, useMarkOutcome } from '../../api/endpoints/admin.js'
import { messageFor } from '../../api/errors.js'
import { formatDayShort, salonDateOf } from '../../lib/salonTime.js'
import { useAnnounce } from './Announcer.jsx'
import ClosureDialog from './ClosureDialog.jsx'
import { HoldStatus } from './HoldControls.jsx'
import { useHoldAction } from './useHoldAction.js'
import { HOLD_COPY, TODAY_COPY as C } from './adminCopy.js'
import { dayAndTime, fullName } from './adminTime.js'
import { servicesName } from '../../lib/appointmentText.js'

const LEAVE_MS = 150
const SETTLE = { duration: 200, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }

// A row's own write: its pending state, its inline refusal, and whether it is done. A resolved row fades out
// (150 ms, Today.css) and then leaves the list.
function useRowAction() {
  const [state, setState] = useState({})
  const begin = (id, which) => setState((s) => ({ ...s, [id]: { busy: true, which } }))
  const fail = (id, error) => setState((s) => ({ ...s, [id]: { error: messageFor(error, 'admin') } }))
  const done = (id) => {
    setState((s) => ({ ...s, [id]: { leaving: true } }))
    setTimeout(() => setState((s) => ({ ...s, [id]: { done: true } })), LEAVE_MS)
  }
  return { state, begin, fail, done }
}

// The rows below a removed one move up by transform in 200 ms (spec §6, F7A-M): each row's last position is
// kept, and a row that moved plays from there to its new place (FLIP, Web Animations, transform only). Done by
// hand rather than with Motion's layout animation, which pulled Motion's layout code into the entry's shared
// chunk and over its budget.
function useSettle(listRef) {
  const tops = useRef(new Map())
  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const next = new Map()
    for (const li of list.querySelectorAll(':scope > li[data-key]')) {
      const top = li.getBoundingClientRect().top
      next.set(li.dataset.key, top)
      const before = tops.current.get(li.dataset.key)
      if (!still && before !== undefined && before !== top && typeof li.animate === 'function') {
        li.animate([{ transform: `translateY(${before - top}px)` }, { transform: 'none' }], SETTLE)
      }
    }
    tops.current = next
  })
}

function Group({ title, children }) {
  const id = useId()
  const listRef = useRef(null)
  useSettle(listRef)
  return (
    <section className="adm-panel needs-group" aria-labelledby={id}>
      <div className="adm-panel-head">
        <h3 id={id} className="adm-h2">
          {title}
        </h3>
      </div>
      <ul className="needs-list" ref={listRef}>
        {children}
      </ul>
    </section>
  )
}

function Row({ id, name, meta, error, leaving, children }) {
  return (
    <li data-key={id} data-leaving={leaving ? '' : undefined} className="adm-row needs-row">
      <div>
        <p className="adm-row-name">{name}</p>
        <p className="adm-row-meta">{meta}</p>
      </div>
      <div className="adm-row-acts">{children}</div>
      {error ? (
        <p className="adm-error needs-error" role="alert">
          {error}
        </p>
      ) : null}
    </li>
  )
}

// A freed time with people waiting (F7B-H): Hold while I call when the server says it can be held, its end
// time once held, and the call list (the cancelled appointment's detail with its standby candidates).
function FreedRow({ f, timezone }) {
  const holding = useHoldAction()
  const hold = f.hold ?? holding.made
  return (
    <Row
      id={f.appointmentId}
      name={C.freedWhat(dayAndTime(f.startAt, timezone), f.service.name)}
      meta={C.onStandby(f.candidates)}
      error={holding.error}
    >
      {hold ? <HoldStatus hold={hold} timezone={timezone} compact /> : null}
      {!hold && f.canHold ? (
        <button
          type="button"
          className="adm-btn"
          disabled={holding.busy}
          aria-busy={holding.busy || undefined}
          onClick={() => holding.hold({ serviceId: f.service.id, startAt: f.startAt })}
        >
          {HOLD_COPY.holdWhileCalling}
        </button>
      ) : null}
      <Link to={`/admin/appointments/${f.appointmentId}`} className="adm-btn adm-btn--text">
        {C.callList}
      </Link>
    </Row>
  )
}

// "Needs you" (F7A-G, F7B-G), most urgent first, each group only when it has rows: Needs an outcome
// (Completed / No-show once the start has passed), Waiting for approval (Approve, Review), Freed today with
// standby clients. Failed emails live on the Problems page now (owner 2026-11-08). Public holidays with bookings
// come first (01 §3.50): Close the day opens Add closure for that day; Keep open tells the server to leave it.
export default function NeedsYou({ outcome, pending, freed = [], holidays = [], timezone }) {
  const titleId = useId()
  const announce = useAnnounce()
  const mark = useMarkOutcome()
  const approve = useApproveClient()
  const keep = useKeepHolidayOpen()
  const [closing, setClosing] = useState(null)
  const rows = useRowAction()
  const live = (list) => list.filter((x) => !rows.state[x.id]?.done)
  const busy = (id) => Boolean(rows.state[id]?.busy || rows.state[id]?.leaving)
  // The pressed button shows a turning ring while it sends (owner's pick R); the row then leaves, so no ✓
  const sending = (id, which) => (rows.state[id]?.busy && rows.state[id]?.which === which) || undefined

  const act = (id, mutation, vars, said, which) => {
    rows.begin(id, which)
    // mutateAsync, not mutate's callbacks: those fire only for the latest call, so a second row's click would
    // swallow the first row's answer (final review, Important 5)
    mutation.mutateAsync(vars).then(
      () => {
        rows.done(id)
        announce(said)
      },
      (e) => rows.fail(id, e),
    )
  }

  const outcomeRows = live(outcome)
  const pendingRows = live(pending)
  // Only times still free with someone to call
  const freedRows = freed.filter((f) => f.stillFree && f.candidates > 0)
  const holidayRows = holidays.filter((h) => !rows.state[h.date]?.done)
  const none = holidayRows.length + outcomeRows.length + pendingRows.length + freedRows.length === 0

  return (
    <section className="needs-you" aria-labelledby={titleId}>
      <h2 id={titleId} className="adm-h2">
        {C.needsYou}
      </h2>
      {none ? <p className="adm-text adm-muted">{C.allCaughtUp}</p> : null}
      {holidayRows.length ? (
        <Group title={C.holidaysGroup}>
          {holidayRows.map((h) => (
            <Row
              key={h.date}
              id={h.date}
              leaving={rows.state[h.date]?.leaving}
              name={C.holidayWhat(h.name, formatDayShort(h.date), h.appointmentCount)}
              meta={C.holidayStillBookable}
              error={rows.state[h.date]?.error}
            >
              <button type="button" className="adm-btn" disabled={busy(h.date)} onClick={() => setClosing(h)}>
                {C.closeTheDay}
              </button>
              <button type="button" className="adm-btn" disabled={busy(h.date)} aria-busy={sending(h.date, 'keep')} onClick={() => act(h.date, keep, h.date, C.keptOpen(h.name), 'keep')}>
                {C.keepOpen}
              </button>
            </Row>
          ))}
        </Group>
      ) : null}
      {outcomeRows.length ? (
        <Group title={C.needsOutcome(outcomeRows.length)}>
          {outcomeRows.map((a) => (
            <Row
              key={a.id}
              id={a.id}
              leaving={rows.state[a.id]?.leaving}
              name={`${fullName(a.client)} · ${servicesName(a)}`}
              meta={dayAndTime(a.startAt, timezone)}
              error={rows.state[a.id]?.error}
            >
              <button type="button" className="adm-btn" disabled={busy(a.id)} aria-busy={sending(a.id, 'complete')} onClick={() => act(a.id, mark, { id: a.id, outcome: 'complete' }, C.markedCompleted, 'complete')}>
                {C.completed}
              </button>
              <button type="button" className="adm-btn" disabled={busy(a.id)} aria-busy={sending(a.id, 'no-show')} onClick={() => act(a.id, mark, { id: a.id, outcome: 'no-show' }, C.markedNoShow, 'no-show')}>
                {C.noShow}
              </button>
            </Row>
          ))}
        </Group>
      ) : null}
      {pendingRows.length ? (
        <Group title={C.waiting(pendingRows.length)}>
          {pendingRows.map((c) => (
            <Row
              key={c.id}
              id={c.id}
              leaving={rows.state[c.id]?.leaving}
              name={fullName(c)}
              meta={c.application?.submittedAt ? C.applied(formatDayShort(salonDateOf(c.application.submittedAt, timezone))) : ''}
              error={rows.state[c.id]?.error}
            >
              <button type="button" className="adm-btn" disabled={busy(c.id)} aria-busy={sending(c.id, 'approve')} onClick={() => act(c.id, approve, c.id, C.approved(fullName(c)), 'approve')}>
                {C.approve}
              </button>
              <Link to="/admin/clients" className="adm-btn adm-btn--text">
                {C.review}
              </Link>
            </Row>
          ))}
        </Group>
      ) : null}
      {freedRows.length ? (
        <Group title={C.freedGroup(freedRows.length)}>
          {freedRows.map((f) => (
            <FreedRow key={f.appointmentId} f={f} timezone={timezone} />
          ))}
        </Group>
      ) : null}
      {closing ? (
        <ClosureDialog
          tz={timezone}
          initial={{ first: closing.date, last: closing.date, label: closing.name, holidayKey: closing.date }}
          onClose={() => setClosing(null)}
        />
      ) : null}
    </section>
  )
}
