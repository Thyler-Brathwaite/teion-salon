import { Link } from 'react-router-dom'
import { formatPhone } from '../../lib/phone.js'
import { formatServicePrice } from '../../lib/price.js'
import { formatDayLong, formatDuration, formatDurationRange, formatTimeRange, salonDateOf } from '../../lib/salonTime.js'
import { SITE } from '../../seo/site.js'
import { CHECK_COPY } from './checkCopy.js'

// Service / When / Price / For, as on Check, the summary card (mockup #book4, #desk). The end time is
// start plus the service's length: a hint until the server has answered (Global Constraints).
// Pricing part 1: the Service row has the time, the bundles and Change (Check no longer repeats the
// service in its band); a range says how long is set aside.
export default function BookingDetails({ service, startAt, client, answers = null }) {
  const tz = SITE.timezone
  const range = service.shortestMinutes && service.shortestMinutes < service.durationMinutes
  const bundles = service.questions?.includes('bundles')
    ? answers?.hair?.bundles
      ? CHECK_COPY.bundles(answers.hair.bundles)
      : CHECK_COPY.bundlesIncluded
    : null
  const back = service.group ? `/book?group=${encodeURIComponent(service.group)}` : '/book'
  return (
    <dl className="booking-details">
      <div>
        <dt>{CHECK_COPY.service}</dt>
        <dd>
          <span>{service.name}</span>
          <small>
            {[formatDurationRange(service.shortestMinutes, service.durationMinutes), bundles].filter(Boolean).join(' · ')} ·{' '}
            <Link to={back} aria-label="Change service">
              {CHECK_COPY.change}
            </Link>
          </small>
          {range ? <small>{CHECK_COPY.setAside(formatDuration(service.durationMinutes))}</small> : null}
        </dd>
      </div>
      <div>
        <dt>{CHECK_COPY.when}</dt>
        <dd>
          <span>{formatDayLong(salonDateOf(startAt, tz))}</span>
          <small>{`${formatTimeRange(startAt, service.durationMinutes, tz)}, Trinidad time`}</small>
        </dd>
      </div>
      <div>
        <dt>{CHECK_COPY.price}</dt>
        <dd>
          <span>{formatServicePrice(service)}</span>
          <small>{CHECK_COPY.youPay}</small>
        </dd>
      </div>
      {client ? (
        <div>
          <dt>{CHECK_COPY.for}</dt>
          <dd>
            <span>{`${client.firstName} ${client.lastName}`}</span>
            <small>
              {formatPhone(client.phone)} ·{' '}
              <Link to="/account/profile" aria-label={CHECK_COPY.editLabel}>
                {CHECK_COPY.edit}
              </Link>
            </small>
          </dd>
        </div>
      ) : null}
    </dl>
  )
}
