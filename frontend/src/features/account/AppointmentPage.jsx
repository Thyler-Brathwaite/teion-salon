import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { useMyAppointment } from '../../api/endpoints/appointments.js'
import { messageFor } from '../../api/errors.js'
import AppScreen from '../../layout/AppScreen.jsx'
import LayoutSkeleton from '../../layout/LayoutSkeleton.jsx'
import StepBar from '../../layout/StepBar.jsx'
import { appointmentPrice, forText, hairText, heldMinutes, isCombined, servicesName } from '../../lib/appointmentText.js'
import { formatClock, formatDayLong, formatDuration, formatShortDateTime, localTimeOf } from '../../lib/salonTime.js'
import InlineError from '../../ui/InlineError.jsx'
import WithPhone from '../eligibility/WithPhone.jsx'
import CancelDialog from './CancelDialog.jsx'
import StatusPill from './StatusPill.jsx'
import { COPY } from './accountCopy.js'
import { useCancel } from './useCancel.js'
// The details list shares the booking flow's look (Check, Booked)
import '../../css/booking/Summary.css'
import '../../css/account/Account.css'

const LIST = '/account/appointments'

function Screen({ children }) {
  // Back to the tab and dates the row was opened from (the row passes them); only ever the list itself
  const from = useLocation().state?.list
  const backTo = typeof from === 'string' && (from === LIST || from.startsWith(`${LIST}?`)) ? from : LIST
  return (
    <>
      <StepBar backTo={backTo} backLabel={COPY.back} label="Appointment" />
      <AppScreen title={COPY.detailTitle}>{children}</AppScreen>
    </>
  )
}

// One appointment (09 §10.2, F5-H): what, when, the status, and the cancel line from the server alone
// (canCancel, cancellableUntil). Seeded by the list's rows; a reload asks GET /me/appointments/:id.
export default function AppointmentPage() {
  const { id } = useParams()
  const query = useMyAppointment(id)
  const cancelling = useCancel(id)
  const [open, setOpen] = useState(false)
  const focusStatus = useRef(false)
  const statusRef = useRef(null)

  // After a cancel the opener is gone, so focus goes to the status once the dialog has closed (FE-CAN-05)
  useEffect(() => {
    if (!open && focusStatus.current) {
      focusStatus.current = false
      statusRef.current?.focus()
    }
  }, [open])

  if (query.isPending) return <LayoutSkeleton />
  if (!query.data) {
    const missing = query.error?.status === 404 || query.error?.status === 400
    return (
      <Screen>
        {missing ? (
          <p className="app-body">{COPY.notFound}</p>
        ) : (
          <InlineError message={messageFor(query.error)} requestId={query.error?.requestId} onRetry={() => query.refetch()} busy={query.isFetching} />
        )}
        <Link className="app-link" to="/account/appointments">
          {COPY.backToList}
        </Link>
      </Screen>
    )
  }

  const a = query.data
  const s = a.service
  const tz = a.timezone
  const clock = (iso) => formatClock(localTimeOf(iso, tz), { minutes: true })

  let cancelLine = null
  if (a.status === 'confirmed' && a.canCancel && a.cancellableUntil) {
    cancelLine = <p className="app-body">{COPY.canCancelUntil(formatShortDateTime(a.cancellableUntil, tz))}</p>
  } else if (a.status === 'confirmed') {
    cancelLine = (
      <p className="app-body">
        <WithPhone text={COPY.cannotCancel} />
      </p>
    )
  } else if (a.status === 'cancelled' && a.cancellation?.at) {
    cancelLine = <p className="app-body">{COPY.cancelledOn(formatShortDateTime(a.cancellation.at, tz))}</p>
  }

  const onConfirmed = async (reason) => {
    const done = await cancelling.cancel(reason)
    if (done) {
      focusStatus.current = true
      setOpen(false)
    }
    return done
  }

  return (
    <Screen>
      <dl className="booking-details appt-details">
        <div>
          <dt>{s.kind === 'consultation' ? COPY.consultation : isCombined(a) ? COPY.services : COPY.service}</dt>
          <dd>
            <span>{servicesName(a)}</span>
            <small>{COPY.serviceMeta(formatDuration(heldMinutes(a)), appointmentPrice(a), Boolean(s.priceCents))}</small>
          </dd>
        </div>
        {forText(a.consultFor) ? (
          <div>
            <dt>{COPY.for}</dt>
            <dd>
              <span>{forText(a.consultFor)}</span>
              <small>{COPY.forLine}</small>
            </dd>
          </div>
        ) : null}
        {hairText(a.hair) ? (
          <div>
            <dt>{COPY.hair}</dt>
            <dd>
              <span>{hairText(a.hair)}</span>
            </dd>
          </div>
        ) : null}
        <div>
          <dt>{COPY.when}</dt>
          <dd>
            <span>{`${formatDayLong(a.salonDate)}, ${clock(a.startAt)} – ${clock(a.endAt)}`}</span>
            <small>{COPY.trinidad}</small>
          </dd>
        </div>
        {a.notes ? (
          <div>
            <dt>{COPY.note}</dt>
            <dd>
              <span className="booked-note">{a.notes}</span>
            </dd>
          </div>
        ) : null}
      </dl>

      <section className="appt-status" aria-labelledby="appt-status-title">
        <h2 id="appt-status-title" className="app-section" ref={statusRef} tabIndex={-1}>
          {COPY.status}
        </h2>
        <StatusPill status={a.status} />
        {cancelLine}
        {a.status === 'confirmed' && a.canCancel ? (
          <button
            type="button"
            className="app-button app-button-danger appt-cancel-button"
            onClick={() => {
              cancelling.reset()
              setOpen(true)
            }}
          >
            {COPY.cancelButton}
          </button>
        ) : null}
      </section>

      <CancelDialog
        open={open}
        onClose={() => setOpen(false)}
        appointment={a}
        cancelling={{ ...cancelling, cancel: onConfirmed }}
      />
    </Screen>
  )
}
