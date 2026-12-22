import { useState } from 'react'
import WithPhone from '../eligibility/WithPhone.jsx'
import BookingDetails from './BookingDetails.jsx'
import CheckQuestions from './CheckQuestions.jsx'
import { CHECK_COPY } from './checkCopy.js'

const TWO_DAYS = 48 * 3_600_000

// What Check (phone) and the summary card (wide) both show above their Book button. On wide
// screens the questions sit under the times instead (`questions` is null; round 3 figure 8).
export default function CheckContent({ service, startAt, client, answers, questions = null, children }) {
  // A display hint only: the server's cancellableUntil decides after booking (FE-SUM-06).
  // The clock is read once, when the step opens.
  const [openedAt] = useState(() => Date.now())
  const shortNotice = Date.parse(startAt) - openedAt < TWO_DAYS
  return (
    <div className="check-content">
      <BookingDetails service={service} startAt={startAt} client={client} answers={answers} />
      {questions ? <CheckQuestions service={service} {...questions} /> : null}
      {shortNotice ? <p className="app-callout check-warning">{CHECK_COPY.shortNotice}</p> : null}
      <p className="app-meta">
        <WithPhone text={CHECK_COPY.policy} />
      </p>
      {children}
    </div>
  )
}
