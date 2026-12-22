import { useId, useLayoutEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useExtendHold, useReleaseHold } from '../../api/endpoints/admin.js'
import { messageFor } from '../../api/errors.js'
import { useAnnounce } from './Announcer.jsx'
import { TODAY_COPY as C } from './adminCopy.js'
import { clock, range, shortName } from './adminTime.js'
import { fromKeyboard, useBookSheet } from './bookSheetState.jsx'
import { useHoldAction } from './useHoldAction.js'
import { chairBlocks } from './chairBlocks.js'
import '../../css/admin/ChairStrip.css'
import { servicesName } from '../../lib/appointmentText.js'

const KINDS = ['appointment', 'buffer', 'free', 'hold', 'closure']
const H = 3_600_000

// Hold on a free gap that holds a freed time the server says can be held (F7B-K, FE-ADM-26)
function HoldGap({ freed, timezone }) {
  const holding = useHoldAction()
  const start = clock(freed.startAt, timezone)
  if (holding.made) return <span className="chair-text adm-num">{C.heldUntil(clock(holding.made.expiresAt, timezone))}</span>
  return (
    <>
      <button
        type="button"
        className="adm-btn chair-hold"
        aria-label={C.holdAt(start)}
        disabled={holding.busy}
        aria-busy={holding.busy || undefined}
        onClick={() => holding.hold({ serviceId: freed.service.id, startAt: freed.startAt })}
      >
        {C.holdWord}
      </button>
      {holding.error ? (
        <span className="adm-error chair-error" role="alert">
          {holding.error}
        </span>
      ) : null}
    </>
  )
}

function Body({ block, now, isToday, timezone, onBook, onRelease, onExtend, location, narrow, freedHere }) {
  const { kind, startAt, endAt, ref } = block
  const r = range(startAt, endAt, timezone)
  if (kind === 'appointment') {
    const started = Date.parse(startAt) <= now
    const state = started ? (Date.parse(endAt) <= now ? C.ended : C.inProgress) : null
    return (
      <Link to={`/admin/appointments/${ref.id}`} className="chair-link" state={{ background: location }}>
        <span className="chair-name">{shortName(ref.client)}</span>
        <span className="chair-what">{servicesName(ref)}</span>
        <span className="chair-when adm-num">{r}</span>
        {state ? <span className="chair-state">{state}</span> : null}
      </Link>
    )
  }
  if (kind === 'buffer') {
    return (
      <span className="chair-text">
        {C.buffer}
        <span className="visually-hidden">{` ${r}`}</span>
      </span>
    )
  }
  if (kind === 'free') {
    const start = clock(startAt, timezone)
    return (
      <>
        <span className="chair-text adm-num">{C.free(r)}</span>
        <button type="button" className="adm-btn chair-book" aria-label={C.bookAt(start)} onClick={(e) => onBook(block, e)}>
          {narrow ? '+' : C.book}
        </button>
        {freedHere ? <HoldGap freed={freedHere} timezone={timezone} /> : null}
      </>
    )
  }
  if (kind === 'hold') {
    const start = clock(startAt, timezone)
    return (
      <>
        <span className="chair-text adm-num">{C.heldUntil(clock(ref.expiresAt, timezone))}</span>
        {ref.extendedOnce ? null : (
          <button type="button" className="adm-btn chair-extend" aria-label={C.extendAt(start)} onClick={() => onExtend(ref)}>
            {C.extendWord}
          </button>
        )}
        <button type="button" className="adm-btn chair-release" aria-label={C.releaseAt(start)} onClick={() => onRelease(ref, start)}>
          {C.release}
        </button>
      </>
    )
  }
  return <span className="chair-text">{ref.closedDay ? (isToday ? C.closedDayToday : C.closedDay) : C.closure(r, ref.publicLabel)}</span>
}

// "The chair today" (09 §11.1, F7A-E): one row across from 1024 px (widths in proportion, hour labels), a time
// list below. Each kind has its own mark and its own words, so none relies on colour (FE-ADM-26).
export default function ChairStrip({ date, isToday, hours, appointments, holds, closures, now, timezone, row, landedId, error, freed = [] }) {
  const titleId = useId()
  const { openBook, clearLanded } = useBookSheet()
  const announce = useAnnounce()
  const release = useReleaseHold()
  const extend = useExtendHold()
  const location = useLocation()
  const { span, closedDay, blocks } = chairBlocks({ date, hours, appointments, holds, closures, now: new Date(now), timezone })
  const s0 = Date.parse(span.startAt)
  const total = Date.parse(span.endAt) - s0
  const at = (iso) => (Date.parse(iso) - s0) / total
  const kinds = KINDS.filter((k) => blocks.some((b) => b.kind === k))
  const booked = blocks.some((b) => b.kind === 'appointment')

  const onBook = (block, e) => openBook({ date, startAt: block.startAt }, { instant: fromKeyboard(e) })
  const onRelease = (hold, start) =>
    release.mutateAsync(hold.id).then(
      () => announce(C.released(start)),
      (e) => announce(messageFor(e, 'admin')),
    )

  const onExtend = (hold) =>
    extend.mutateAsync(hold.id).then(
      (res) => announce(C.heldUntil(clock(res.hold.expiresAt, timezone))),
      (e) => announce(messageFor(e, 'admin')),
    )
  // Freed times on this day that may be held (the server's canHold, F7B-K)
  const holdable = freed.filter((f) => f.salonDate === date && f.canHold)
  const freedIn = (b) => (b.kind === 'free' ? holdable.find((f) => Date.parse(f.startAt) >= Date.parse(b.startAt) && Date.parse(f.startAt) < Date.parse(b.endAt)) : null)

  // A slot freeing up (spec §6, F7B-R): when an appointment drawn last time is gone and free time now covers
  // its start, that free block cross-fades in once (Strip CSS; reduced motion: a plain fade). Marked on the DOM
  // and cleared when it has played, so nothing re-renders for it.
  const laneRef = useRef(null)
  const drawn = useRef(null)
  useLayoutEffect(() => {
    const appts = blocks.filter((b) => b.kind === 'appointment').map((b) => ({ id: b.ref.id, start: Date.parse(b.startAt) }))
    const before = drawn.current
    drawn.current = { date, appts }
    if (!before || before.date !== date || !laneRef.current) return
    const gone = before.appts.filter((a) => !appts.some((x) => x.id === a.id))
    for (const a of gone) {
      const li = [...laneRef.current.querySelectorAll(':scope > li[data-kind="free"]')].find((el) => Number(el.dataset.start) <= a.start && a.start < Number(el.dataset.end))
      if (li) li.setAttribute('data-freed', '')
    }
  })

  const ticks = []
  if (row) for (let t = Math.ceil(s0 / H) * H; t < s0 + total; t += H) ticks.push(t)
  const nowAt = now > s0 && now < s0 + total ? (now - s0) / total : null

  return (
    <section className="adm-panel chair-panel" aria-labelledby={titleId}>
      <div className="adm-panel-head">
        <h2 id={titleId}>{isToday ? C.chairToday : C.chair}</h2>
      </div>
      {!booked && !closedDay ? <p className="adm-panel-body adm-text adm-muted chair-empty">{isToday ? C.noAppointmentsToday : C.noAppointments}</p> : null}
      {error ? (
        <p className="adm-panel-body adm-error" role="alert">
          {messageFor(error, 'admin')}
        </p>
      ) : null}
      <div className={`chair ${row ? 'chair--row' : 'chair--column'}`}>
        {row ? (
          <div className="chair-axis adm-num" aria-hidden="true">
            {ticks.map((t) => (
              <span key={t} style={{ '--at': (t - s0) / total }}>
                {clock(new Date(t).toISOString(), timezone).replace(':00', '')}
              </span>
            ))}
          </div>
        ) : null}
        <ol className="chair-lane" aria-label={C.chairList} ref={laneRef}>
          {blocks.map((b) => (
            <li
              key={`${b.kind}-${b.startAt}-${b.ref?.id ?? ''}`}
              className={`chair-block chair-mark--${b.kind}`}
              data-kind={b.kind}
              data-narrow={row && at(b.endAt) - at(b.startAt) < 0.07 ? '' : undefined}
              data-past={Date.parse(b.startAt) <= now && b.kind !== 'closure' ? '' : undefined}
              data-landed={b.kind === 'appointment' && b.ref.id === landedId ? '' : undefined}
              data-start={Date.parse(b.startAt)}
              data-end={Date.parse(b.endAt)}
              style={row ? { '--at': at(b.startAt), '--len': at(b.endAt) - at(b.startAt) } : undefined}
              // The landing plays once: when its ring has faded, the mark is cleared
              onAnimationEnd={(e) => {
                if (e.animationName === 'chair-ring') clearLanded()
                if (e.animationName === 'chair-freed' || e.animationName === 'chair-fade') e.currentTarget.removeAttribute('data-freed')
              }}
            >
              {!row ? <span className="chair-time adm-num">{clock(b.startAt, timezone)}</span> : null}
              <div className="chair-body">
                <Body block={b} now={now} isToday={isToday} timezone={timezone} onBook={onBook} onRelease={onRelease} onExtend={onExtend} location={location} narrow={row && at(b.endAt) - at(b.startAt) < 0.07} freedHere={freedIn(b)} />
              </div>
            </li>
          ))}
        </ol>
        {row && nowAt !== null ? <div className="chair-now" style={{ '--at': nowAt }} aria-hidden="true" /> : null}
      </div>
      <ul className="chair-legend" aria-label={C.key}>
        {kinds.map((k) => (
          <li key={k}>
            <i className={`chair-swatch chair-mark--${k}`} aria-hidden="true" />
            {C.legend[k]}
          </li>
        ))}
      </ul>
    </section>
  )
}
