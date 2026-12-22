import { Link } from 'react-router-dom'
import { useServices } from '../api/endpoints/services.js'
import PageTitle from '../layout/PageTitle.jsx'
import { formatServicePrice } from '../lib/price.js'
import { formatDuration } from '../lib/salonTime.js'
import Seo from '../seo/Seo.jsx'
import { SITE } from '../seo/site.js'
import '../css/pages/ConsultationPage.css'

export default function ConsultationPage() {
  const { data, isPending } = useServices({ kind: 'consultation' })
  const consultation = data?.data?.[0]
  const unavailable = !isPending && !consultation

  return (
    <>
      <Seo description={SITE.consultationDescription} path="/consultation" />
      <section className="consult-band" data-field="gold">
        <div className="consult-inner">
          <PageTitle title="Book a hair consultation">Book a consultation</PageTitle>
          <p className="consult-lede">
            Not sure what you need? Sit down with Teion for 20 minutes to talk through a new look, colour, extensions or a
            style for a big day.
          </p>
        </div>
      </section>
      <section className="consult-body" data-field="bone">
        <div className="consult-inner">
          <h2 className="consult-h2">What happens</h2>
          <ul className="consult-list">
            <li>Teion looks at your hair and listens to what you want.</li>
            <li>You talk through options, timing and how to care for it.</li>
            <li>You leave with a plan, and you can book the service whenever you're ready.</li>
          </ul>
          <p className="consult-text">
            <strong>Bring:</strong> photos of styles you like, and any wig or products you already use.
          </p>
          {unavailable ? (
            <p className="consult-notice">
              Consultations aren't available online right now. Please call{' '}
              <a href={SITE.phoneHref}>{SITE.phoneDisplay}</a>.
            </p>
          ) : (
            <>
              {consultation ? (
                <p className="consult-facts">
                  {formatDuration(consultation.durationMinutes)} · {formatServicePrice(consultation)}
                </p>
              ) : (
                <p className="consult-facts consult-skeleton" aria-hidden="true" />
              )}
              {consultation ? (
                <p className="consult-text">
                  {`Needed before colour, a first relaxer, full-head keratin, a pixie cut with colour, and weddings. ${formatServicePrice(consultation)}, separate from any service.`}
                </p>
              ) : null}
              <p className="consult-text">
                In person at the salon: Goodwill Road, Enterprise (plus code GJF6+9HQ).
              </p>
              <p className="consult-text">Payment for any service is taken at the salon at your appointment.</p>
              {consultation && (
                <Link className="btn btn-primary consult-cta" to={`/book?service=${encodeURIComponent(consultation.id)}`}>
                  Choose a time
                </Link>
              )}
            </>
          )}
        </div>
      </section>
    </>
  )
}
