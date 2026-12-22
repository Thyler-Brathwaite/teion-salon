import { useRef, useState } from 'react'
import { messageFor } from '../../api/errors.js'
import { Link, useLocation } from 'react-router-dom'
import { useServices } from '../../api/endpoints/services.js'
import { formatServicePrice } from '../../lib/price.js'
import { formatClock, formatDayShort, formatDurationRange, formatShortDateTime, formatTimeRange, localTimeOf, salonDateOf } from '../../lib/salonTime.js'
import { SITE } from '../../seo/site.js'
import InlineError from '../../ui/InlineError.jsx'
import ActionBar from './ActionBar.jsx'
import BookingScreen from './BookingScreen.jsx'
import { COPY, TITLES } from './bookingCopy.js'
import { answersBody, answersIntent, emptyAnswers, missingAnswers } from './answers.js'
import CheckContent from './CheckContent.jsx'
import CheckQuestions from './CheckQuestions.jsx'
import { CHECK_COPY } from './checkCopy.js'
import DayStep from './DayStep.jsx'
import ConsultFirst from './ConsultFirst.jsx'
import { consultScreen } from './serviceCopy.js'
import { accessOf, groupServices } from './serviceAccess.js'
import ServiceStep from './ServiceStep.jsx'
import SummaryCard from './SummaryCard.jsx'
import TimeStep from './TimeStep.jsx'
import { SUBMIT_COPY } from './submitCopy.js'
import { TIME_COPY } from './timeCopy.js'
import { useSubmitBooking } from './useSubmitBooking.js'
import { useBookingSelection } from './useBookingSelection.js'

const PHONE_STEP = { service: 1, day: 2, time: 3, check: 4 }
const tz = SITE.timezone

// "Keratin, medium length · 3–4 hours · From TTD 1,500 · Change", under the title of every step
// after the first, with the description under it (P1-Q). Change goes back to the service's group.
function ServiceLine({ service }) {
  const back = service.group ? `/book?group=${encodeURIComponent(service.group)}` : '/book'
  return (
    <>
      <p className="app-body">
        {service.name} · {formatDurationRange(service.shortestMinutes, service.durationMinutes)} · {formatServicePrice(service)} ·{' '}
        <Link to={back} aria-label="Change service">
          {COPY.change}
        </Link>
      </p>
      {service.description ? <p className="app-body booking-sub-description">{service.description}</p> : null}
    </>
  )
}

// "Thu 12 Nov · 11:00 AM", for the phone bar on Check.
const shortWhen = (startAt) =>
  `${formatDayShort(salonDateOf(startAt, tz))} · ${formatClock(localTimeOf(startAt, tz), { minutes: true })}`

// Picks the screen for the layout and the step; every screen reads the same URL (F4-B).
// The note lives here, so it survives a tablet turning across 768 px.
export default function BookingFlow({ me }) {
  const selection = useBookingSelection()
  const { sel, wide, urlFor, today, lastDay, chooseDay, chooseTime, continueToCheck } = selection
  // The note and the answers belong to the service they were given for: changing service drops
  // them (final review, FE-HAIR-03). Every service sends its note (pricing part 1).
  const [note, setNote] = useState({ serviceId: null, text: '' })
  const [given, setGiven] = useState(null)
  const [answerErrors, setAnswerErrors] = useState({})
  const questionRefs = useRef({})
  const services = useServices()
  const list = services.data?.data
  const service = list?.find((s) => s.id === sel.serviceId) ?? null
  // A service the server doesn't list (archived, mistyped, old link) sends the client back to the list
  const unknown = Boolean(sel.serviceId && list && !service)
  const step = unknown ? 'service' : selection.step
  const of = wide ? 2 : 4
  const n = wide ? (step === 'service' ? 1 : 2) : PHONE_STEP[step]
  const client = me?.client ?? null
  const notes = note.serviceId === sel.serviceId ? note.text : ''
  const setNotes = (text) => setNote({ serviceId: sel.serviceId, text })
  const sentNotes = notes
  const answers = given && given.serviceId === sel.serviceId ? given : emptyAnswers(service, { about: sel.about, forId: sel.forId, forGroup: sel.forId ? (list?.find((s) => s.id === sel.forId)?.group ?? null) : undefined })
  const onAnswers = (next, key) => {
    setGiven(next)
    if (answerErrors[key]) setAnswerErrors((e) => ({ ...e, [key]: undefined }))
  }
  const location = useLocation()
  const submit = useSubmitBooking({ service, date: sel.date, startAt: sel.time })

  // Services Teion books after a consultation get their consultation screen instead (P1-P): a
  // consultation-only group from the list (?group=colour), or a service from a row, a typed link
  // or the server's refusal (FE-CNS-07..09)
  const consultation = list?.find((s) => s.kind === 'consultation') ?? null
  const consultGroup = step === 'service' && sel.group && list ? groupServices(list).find((g) => g.key === sel.group && g.consultOnly) : null
  if (consultGroup) {
    return <ConsultFirst screen={consultScreen({ list, groupKey: consultGroup.key })} consultation={consultation} />
  }
  if (service && (accessOf(service) === 'consult' || location.state?.consultRequired)) {
    return (
      <ConsultFirst
        screen={consultScreen({ list, service })}
        consultation={consultation}
        forId={service.id}
        error={location.state?.consultRequired ?? null}
      />
    )
  }

  if (step === 'service') {
    return (
      <BookingScreen key="service" title={TITLES.service} step={n} of={of} backTo="/">
        <ServiceStep services={services} group={sel.group} notice={unknown ? COPY.unknownService : (location.state?.notice ?? null)} />
      </BookingScreen>
    )
  }

  // Missing answers stop Book here, with focus on the first one (FE-HAIR-01); the server checks again
  function bookNow() {
    const missing = Object.fromEntries(Object.entries(missingAnswers(service, answers, CHECK_COPY)).filter(([, m]) => m))
    setAnswerErrors(missing)
    const first = Object.keys(missing)[0]
    if (first) {
      questionRefs.current[first]?.querySelector('input')?.focus()
      return
    }
    const extra = answersBody(service, answers)
    submit.book(sentNotes, { body: extra, intent: answersIntent(extra) })
  }
  const questions = service
    ? { answers, onAnswers, errors: answerErrors, refs: questionRefs, notes, onNotes: setNotes, noteError: submit.noteError }
    : null

  const book = {
    label: submit.pending ? CHECK_COPY.booking : CHECK_COPY.book,
    onClick: () => bookNow(),
    disabled: submit.pending || Boolean(submit.retryIn),
    busy: submit.pending,
  }
  // What the submit says beside the button: retries, the 429 countdown, errors with Try again
  const outcome = (
    <>
      {submit.status === 'busy' ? <p className="app-meta" role="status">{SUBMIT_COPY.busy}</p> : null}
      {submit.status === 'confirming' ? <p className="app-meta" role="status">{SUBMIT_COPY.confirming}</p> : null}
      {submit.retryIn ? (
        <p className="app-notice" role="status">
          {SUBMIT_COPY.wait(submit.retryIn)}
        </p>
      ) : null}
      {submit.alreadyBooked ? (
        // Its own bone field, so the ink stays black inside the black summary card too
        <div className="app-callout" data-field="bone" role="alert">
          <p className="app-body">{SUBMIT_COPY.wentThrough(formatShortDateTime(submit.alreadyBooked.startAt, submit.alreadyBooked.timezone))}</p>
          <Link className="app-link" to={`/account/appointments/${encodeURIComponent(submit.alreadyBooked.id)}`}>
            {SUBMIT_COPY.seeBooking}
          </Link>
        </div>
      ) : null}
      {submit.error ? (
        <InlineError
          message={submit.error.message}
          requestId={submit.error.requestId}
          onRetry={submit.error.retryable ? () => bookNow() : undefined}
          busy={submit.pending}
        />
      ) : null}
    </>
  )
  const conflict = location.state?.conflict ?? null
  const backTo = wide || step === 'day' ? '/book' : urlFor(step === 'check' ? 'time' : 'day')
  const title = wide ? TITLES.dayWide : TITLES[step]
  const day =
    service && (wide || step === 'day') ? (
      <DayStep service={service} selected={sel.date} today={today} lastDay={lastDay} onSelect={chooseDay} />
    ) : null
  const times =
    service && sel.date && (wide || step === 'time') ? (
      <TimeStep service={service} date={sel.date} selected={sel.time} onSelect={chooseTime} conflict={conflict} />
    ) : null
  // A deep link while the services load or fail: a skeleton, or the error with Try again, never a blank area
  const waiting = service ? null : services.isError ? (
    <InlineError
      message={messageFor(services.error)}
      requestId={services.error?.requestId}
      onRetry={() => services.refetch()}
      busy={services.isFetching}
    />
  ) : (
    <div className="service-row service-row-skeleton" aria-hidden="true" />
  )
  const checkContent =
    service && !wide && step === 'check' ? (
      <CheckContent service={service} startAt={sel.time} client={client} answers={answers} questions={questions}>
        {outcome}
      </CheckContent>
    ) : null

  let bar = null
  if (service && !wide && step === 'time' && sel.time) {
    bar = (
      <ActionBar
        summary={formatTimeRange(sel.time, service.durationMinutes, tz)}
        sub={`${service.name} · ${formatServicePrice(service)}`}
        action={{ label: TIME_COPY.continue, onClick: continueToCheck }}
      />
    )
  } else if (checkContent) {
    bar = <ActionBar summary={shortWhen(sel.time)} sub={`${service.name} · ${formatServicePrice(service)}`} action={book} />
  }

  return (
    <BookingScreen
      key={wide ? 'wide' : step}
      title={title}
      step={n}
      of={of}
      backTo={backTo}
      wide={wide}
      // Check names the service in its Service row, so its band has only the title (P1-Q)
      sub={service && step !== 'check' ? <ServiceLine service={service} /> : null}
      bar={bar}
    >
      {wide ? (
        <div className="booking-cols">
          {waiting}
          {day}
          {times || (service && sel.date && sel.time) ? (
            <div className="booking-times-col">
              {times}
              {/* The questions sit under the times once a time is chosen (round 3 figure 8) */}
              {service && sel.date && sel.time ? (
                <section className="check-about" aria-label={CHECK_COPY.aboutLabel}>
                  <CheckQuestions service={service} {...questions} />
                </section>
              ) : null}
            </div>
          ) : null}
          {service ? (
            <SummaryCard service={service} startAt={sel.date ? sel.time : null} client={client} answers={answers} book={book}>
              {outcome}
            </SummaryCard>
          ) : null}
        </div>
      ) : (
        (waiting ?? day ?? times ?? checkContent)
      )}
    </BookingScreen>
  )
}
