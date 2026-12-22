import { Link } from 'react-router-dom'
import { formatServicePrice } from '../../lib/price.js'
import { formatDuration } from '../../lib/salonTime.js'
import WithPhone from '../eligibility/WithPhone.jsx'
import BookingScreen from './BookingScreen.jsx'
import { consultUrl } from './selection.js'
import { CONSULT_COPY } from './serviceCopy.js'

// A group or service Teion books after a consultation (P1-P, round 3): what happens, the
// consultation tile, and the button to its day and time with the group (and service) carried.
// `error` is the server's refusal, shown above (FE-CNS-09).
export default function ConsultFirst({ screen, consultation, forId = null, error = null }) {
  const href = consultation ? consultUrl(consultation.id, { about: screen.about, forId }) : null
  return (
    <BookingScreen key={`consult-${screen.title}`} title={screen.title} backTo={screen.backTo} progress={false} sub={screen.line ? <p className="app-body">{screen.line}</p> : null}>
      {error ? (
        <p className="app-notice" role="alert">
          {error}
        </p>
      ) : null}
      <p className="consult-lead">{screen.lead}</p>
      <p className="app-body consult-words">{screen.body}</p>
      {consultation ? (
        <>
          <div className="service-row service-row-alt consult-tile">
            <span className="service-name">{consultation.name}</span> <span className="service-price">{formatServicePrice(consultation)}</span>{' '}
            <span className="service-duration">{CONSULT_COPY.tileLine(formatDuration(consultation.durationMinutes))}</span>
          </div>
          <Link className="app-button consult-button" to={href}>
            {screen.button}
          </Link>
        </>
      ) : (
        <p className="app-body consult-words">
          <WithPhone text={CONSULT_COPY.noConsultation} />
        </p>
      )}
    </BookingScreen>
  )
}
