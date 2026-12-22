import { Link, Navigate, useParams } from 'react-router-dom'
import { useMe } from '../../api/endpoints/me.js'
import { useMyAppointment } from '../../api/endpoints/appointments.js'
import { messageFor } from '../../api/errors.js'
import AppScreen from '../../layout/AppScreen.jsx'
import LayoutSkeleton from '../../layout/LayoutSkeleton.jsx'
import { appointmentPrice, forText, hairText, heldMinutes, isCombined, servicesName } from '../../lib/appointmentText.js'
import { formatClock, formatDayLong, formatDayShort, formatDuration, formatShortDateTime } from '../../lib/salonTime.js'
import { useMediaQuery } from '../../lib/useMediaQuery.js'
import { SITE } from '../../seo/site.js'
import InlineError from '../../ui/InlineError.jsx'
import WithPhone from '../eligibility/WithPhone.jsx'
import BookingScreen from './BookingScreen.jsx'
import { BOOKED_COPY } from './bookedCopy.js'

// 'Thu 12 November' (mockup #booked)
const dayMedium = (date) => `${formatDayShort(date).split(' ')[0]} ${formatDayLong(date).split(' ').slice(1).join(' ')}`

// /book/booked/:id. Built from the 201 (seeded in the cache), or from GET /me/appointments/:id on a reload
// (Review Focus 5). The cancel line is the server's cancellableUntil, never worked out here.
export default function BookedPage() {
  const { id } = useParams()
  const appointment = useMyAppointment(id)
  const me = useMe()
  // The four blocks fill in turn once: the one moment of delight (09 §14); never with reduced motion
  const motion = useMediaQuery('(prefers-reduced-motion: no-preference)')

  if (appointment.isPending) return <LayoutSkeleton />
  if (!appointment.data) {
    // A malformed id (400) reads like one that isn't there (F5-R)
    const missing = appointment.error?.status === 404 || appointment.error?.status === 400
    return (
      <AppScreen title={BOOKED_COPY.missingTitle}>
        {missing ? (
          <p className="app-body">{BOOKED_COPY.missing}</p>
        ) : (
          <InlineError
            message={messageFor(appointment.error)}
            requestId={appointment.error?.requestId}
            onRetry={() => appointment.refetch()}
            busy={appointment.isFetching}
          />
        )}
        <Link className="app-link" to="/account/appointments">
          {BOOKED_COPY.seeAppointments}
        </Link>
      </AppScreen>
    )
  }

  const a = appointment.data
  // An old link to a booking that has since changed opens its appointment page (F5-R)
  if (a.status !== 'confirmed') return <Navigate to={`/account/appointments/${encodeURIComponent(a.id)}`} replace />
  const s = a.service
  const firstName = me.data?.client?.firstName
  const price = appointmentPrice(a)
  return (
    <BookingScreen title={BOOKED_COPY.title} step={4} of={4} animate={motion}>
      <div className="booked">
        <h2 className="app-section booked-greeting">{BOOKED_COPY.greeting(formatDayLong(a.salonDate), firstName)}</h2>
        <dl className="booking-details">
          <div>
            <dt>{isCombined(a) ? BOOKED_COPY.services : BOOKED_COPY.service}</dt>
            <dd>
              <span>{servicesName(a)}</span>
              <small>{`${formatDuration(heldMinutes(a))} · ${price}${s.priceCents ? BOOKED_COPY.paidAtSalon : ''}`}</small>
            </dd>
          </div>
          {forText(a.consultFor) ? (
            <div>
              <dt>{BOOKED_COPY.for}</dt>
              <dd>
                <span>{forText(a.consultFor)}</span>
                <small>{BOOKED_COPY.forLine}</small>
              </dd>
            </div>
          ) : null}
          {hairText(a.hair) ? (
            <div>
              <dt>{BOOKED_COPY.hair}</dt>
              <dd>
                <span>{hairText(a.hair)}</span>
              </dd>
            </div>
          ) : null}
          <div>
            <dt>{BOOKED_COPY.when}</dt>
            <dd>
              <span>{`${dayMedium(a.salonDate)}, ${formatClock(a.localTime, { minutes: true })}`}</span>
              <small>{BOOKED_COPY.trinidad}</small>
            </dd>
          </div>
          <div>
            <dt>{BOOKED_COPY.where}</dt>
            <dd>
              <span>{BOOKED_COPY.address}</span>
              <small>
                <a href={SITE.mapUrl} target="_blank" rel="noopener noreferrer">
                  {BOOKED_COPY.map}
                  <span className="visually-hidden"> (opens in a new tab)</span>
                </a>
              </small>
            </dd>
          </div>
          {a.notes ? (
            <div>
              <dt>{BOOKED_COPY.note}</dt>
              <dd>
                <span className="booked-note">{a.notes}</span>
              </dd>
            </div>
          ) : null}
        </dl>
        <p className="app-body">
          <WithPhone
            text={a.canCancel && a.cancellableUntil ? BOOKED_COPY.cancelUntil(formatShortDateTime(a.cancellableUntil, SITE.timezone)) : BOOKED_COPY.cannotCancel}
          />
        </p>
        <div className="booked-actions">
          <Link className="app-button" to="/account/appointments">
            {BOOKED_COPY.viewAppointments}
          </Link>
          <Link className="app-link" to="/">
            {BOOKED_COPY.home}
          </Link>
        </div>
      </div>
    </BookingScreen>
  )
}
