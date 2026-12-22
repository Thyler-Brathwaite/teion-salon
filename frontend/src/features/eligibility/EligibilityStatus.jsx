import { Link } from 'react-router-dom'
import AppScreen from '../../layout/AppScreen.jsx'
import { BOOK_TITLE, COPY, statusFor } from './statusCopy.js'
import WithPhone from './WithPhone.jsx'

function Callout({ status }) {
  return (
    <div className="app-callout">
      {status.item ? <p className="app-item">{status.item}</p> : null}
      <p className={status.item ? 'app-meta' : 'app-body'}>
        <WithPhone text={status.text} />
      </p>
      {status.used ? <p className="app-meta app-used">{status.used}</p> : null}
    </div>
  )
}

// Why this person can't book, in words (12 §5). 'screen' is a whole app screen; 'banner' sits on account pages.
export default function EligibilityStatus({ me, variant = 'screen' }) {
  const status = statusFor(me)
  if (!status) return null

  if (variant === 'banner') {
    return (
      <div className="app-banner" role="status">
        <Callout status={status} />
        {status.link ? (
          <Link className="app-link" to={status.link.to}>
            {status.link.label}
          </Link>
        ) : null}
      </div>
    )
  }

  return (
    <AppScreen title={status.title} documentTitle={BOOK_TITLE}>
      <Callout status={status} />
      {status.pending ? (
        <>
          <h2 className="app-section">{COPY.waitTitle}</h2>
          <ul className="app-list">
            <li>{COPY.waitServices}</li>
            <li>
              <WithPhone text={COPY.waitCall} />
            </li>
          </ul>
          <Link className="app-button app-button-outline app-actions" to="/#services">
            See services
          </Link>
        </>
      ) : null}
      {status.link ? (
        <Link className="app-button app-button-outline app-actions" to={status.link.to}>
          {status.link.label}
        </Link>
      ) : null}
    </AppScreen>
  )
}
