import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { formatDayShort, formatClock, formatDuration, formatShortDateTime } from '../../lib/salonTime.js'
import { appointmentPrice, heldMinutes, servicesName } from '../../lib/appointmentText.js'
import WithPhone from '../eligibility/WithPhone.jsx'
import { COPY } from './accountCopy.js'
import CancelDialog from './CancelDialog.jsx'
import StatusPill from './StatusPill.jsx'
import { useCancel } from './useCancel.js'

// One appointment in a list (mockup #appts, F5-E). The date is the row's link (stretched over the
// tile); the phone link and the row's own Cancel sit above it, never inside it. The cancel line comes from
// the server alone. Step D: an arrow says the row opens, rows arrive in a short cascade (--i, CSS), and a
// cancellable row has its own Cancel, which opens the same sheet as the appointment page (ideas 14, 15).
export default function AppointmentRow({ appointment: a, index = 0 }) {
  const tz = a.timezone
  // The appointment page's Back returns to this tab and these dates
  const location = useLocation()
  const link = useRef(null)
  const [open, setOpen] = useState(false)
  const cancelling = useCancel(a.id)
  // The server's answer to this row's own cancel, shown at once: the row is right even if the list's refetch
  // fails, and a dead Cancel is never left behind (final review)
  const [answer, setAnswer] = useState(null)
  const shown = answer ?? a
  const when = COPY.rowWhen(formatDayShort(a.salonDate), formatClock(a.localTime, { minutes: true }))
  const cancellable = shown.status === 'confirmed' && shown.canCancel
  let cancelLine = null
  if (shown.status === 'confirmed') {
    cancelLine = shown.canCancel ? (
      <p className="appt-cancel">{COPY.rowCancelUntil(formatShortDateTime(a.cancellableUntil, tz))}</p>
    ) : (
      <p className="appt-cancel appt-raised">
        <WithPhone text={COPY.rowCall} />
      </p>
    )
  }

  // The Cancel that opened the sheet goes once the list shows the new status: the focus then moves to the
  // row's own link, never to the page
  const refocus = useRef(false)
  useEffect(() => {
    if (refocus.current && shown.status !== 'confirmed') {
      refocus.current = false
      link.current?.focus()
    }
  }, [shown.status])

  const onConfirmed = async (reason) => {
    const done = await cancelling.cancel(reason)
    if (done) {
      refocus.current = true
      setAnswer(done)
      setOpen(false)
    }
    return done
  }

  return (
    <li className="appt" style={{ '--i': Math.min(index, 7) }}>
      <div className="appt-top">
        <Link ref={link} className="appt-link" to={`/account/appointments/${encodeURIComponent(a.id)}`} state={{ list: location.pathname + location.search }}>
          {when}
        </Link>
        <StatusPill status={shown.status} />
        <span className="appt-arrow" aria-hidden="true">
          ›
        </span>
      </div>
      <p className="appt-meta">{COPY.rowMeta(servicesName(a), formatDuration(heldMinutes(a)), appointmentPrice(a))}</p>
      {cancelLine}
      {cancellable ? (
        <button
          type="button"
          className="app-button app-button-outline appt-row-cancel appt-raised"
          aria-label={COPY.rowCancelLabel(when)}
          onClick={() => {
            cancelling.reset()
            setOpen(true)
          }}
        >
          {COPY.rowCancel}
        </button>
      ) : null}
      <CancelDialog open={open} onClose={() => setOpen(false)} appointment={a} cancelling={{ ...cancelling, cancel: onConfirmed }} />
    </li>
  )
}
