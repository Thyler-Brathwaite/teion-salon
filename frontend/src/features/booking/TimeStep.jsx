import { useEffect, useId, useRef } from 'react'
import { Radio, RadioGroup } from 'react-aria-components'
import { chooseWithGlide } from '../../lib/choiceTransition.js'
import { Link } from 'react-router-dom'
import { useDayAvailability } from '../../api/endpoints/availability.js'
import { messageFor } from '../../api/errors.js'
import { formatClock, formatDayLong, formatUpdated, localTimeOf } from '../../lib/salonTime.js'
import { SITE } from '../../seo/site.js'
import InlineError from '../../ui/InlineError.jsx'
import WithPhone from '../eligibility/WithPhone.jsx'
import { standbyUrl, stepUrl } from './selection.js'
import { SUBMIT_COPY } from './submitCopy.js'
import { TIME_COPY } from './timeCopy.js'
import '../../css/booking/Times.css'

function Half({ label, emptyText, times, taken }) {
  const id = useId()
  return (
    <div role="group" aria-labelledby={id} className="time-half">
      <h3 id={id} className="time-half-title">
        {label}
      </h3>
      {times.length ? (
        <div className="time-chips">
          {times.map((t) =>
            t.startAt === taken?.startAt ? (
              // The time just lost to someone else stays in place until another is picked (09 §9.4)
              <Radio
                key={t.startAt}
                value={t.startAt}
                isDisabled
                aria-label={`${formatClock(t.localTime, { minutes: true })}, ${SUBMIT_COPY.justTaken.toLowerCase()}`}
                className="time-chip time-chip-taken"
              >
                {formatClock(t.localTime, { minutes: true })}
                <span className="time-chip-note">{SUBMIT_COPY.justTaken}</span>
              </Radio>
            ) : (
              <Radio key={t.startAt} value={t.startAt} className="time-chip">
                {formatClock(t.localTime, { minutes: true })}
              </Radio>
            ),
          )}
        </div>
      ) : (
        <p className="app-meta">{emptyText}</p>
      )}
    </div>
  )
}

// The notice after a refused booking (09 §9.4): polite, and it takes focus so the reader starts there.
function ConflictNotice({ conflict }) {
  const ref = useRef(null)
  useEffect(() => {
    ref.current?.focus()
  }, [conflict])
  return (
    <div ref={ref} tabIndex={-1} className="app-callout time-notice" role="status">
      {conflict.taken ? <p className="app-item">{SUBMIT_COPY.takenTitle}</p> : null}
      <p className="app-body">
        {conflict.message}
        {conflict.call ? (
          <>
            {' '}
            <WithPhone text={SUBMIT_COPY.callSooner} />
          </>
        ) : null}
      </p>
    </div>
  )
}

// Step 3: the day's start times as one radio group (10 §11). Choosing a time never navigates;
// the phone bar or the summary card carries the next action. `conflict` comes from a refused booking.
export default function TimeStep({ service, date, selected, onSelect, conflict = null }) {
  // whether the last choice came from a pointer (it glides) or the keyboard (it doesn't; 09 §14)
  const viaPointer = useRef(false)
  const day = useDayAvailability({ serviceId: service.id, date })
  const fresh = day.data?.startTimes ?? []
  // The taken time is shown, disabled, among the fresh times until another is picked
  const taken =
    conflict?.taken && !fresh.some((t) => t.startAt === conflict.taken)
      ? { startAt: conflict.taken, localTime: localTimeOf(conflict.taken, SITE.timezone) }
      : null
  const times = taken ? [...fresh, taken].sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt)) : fresh
  const isMorning = (t) => t.localTime < '12:00'
  const dayLabel = formatDayLong(date)
  const sel = { serviceId: service.id, date }

  return (
    <div className="time-step">
      {conflict ? <ConflictNotice conflict={conflict} /> : null}
      <h2 className="app-section time-day">{dayLabel}</h2>
      <p className="app-meta">
        {TIME_COPY.trinidad}
        {day.data ? ` · ${TIME_COPY.updated(formatUpdated(day.dataUpdatedAt, SITE.timezone))}` : ''} ·{' '}
        <button type="button" className="link-button" onClick={() => day.refetch()} disabled={day.isFetching}>
          {TIME_COPY.refresh}
        </button>
      </p>
      {day.isPending ? (
        <div className="time-chips" aria-hidden="true">
          {Array.from({ length: 8 }, (_, i) => (
            <span key={i} className="time-chip time-chip-skeleton" />
          ))}
        </div>
      ) : null}
      {day.isError && !day.data ? (
        <InlineError
          message={messageFor(day.error)}
          requestId={day.error?.requestId}
          onRetry={() => day.refetch()}
          busy={day.isFetching}
        />
      ) : null}
      {day.data && fresh.length === 0 ? (
        <div className="app-callout time-empty">
          <p className="app-body">{conflict ? SUBMIT_COPY.noneLeftThatDay : TIME_COPY.noneLeft}</p>
          <Link className="app-link" to={stepUrl(sel, 'day')}>
            {conflict ? SUBMIT_COPY.chooseAnotherDay : TIME_COPY.pickAnotherDay}
          </Link>
          <Link className="app-link" to={standbyUrl(service.id, date)}>
            {TIME_COPY.standbyDay}
          </Link>
        </div>
      ) : null}
      {fresh.length ? (
        <>
          {/* React Aria passes no DOM handlers through, so a wrapper notes how the choice was made */}
          <div
            className="time-choice"
            onPointerDownCapture={() => {
              viaPointer.current = true
            }}
            onKeyDownCapture={() => {
              viaPointer.current = false
            }}
          >
            <RadioGroup
              className="time-group"
              aria-label={TIME_COPY.groupLabel(dayLabel)}
              value={selected ?? null}
              onChange={(time) => {
                const pointer = viaPointer.current
                viaPointer.current = false
                chooseWithGlide(pointer, (opts) => onSelect(time, opts))
              }}
            >
              <Half label={TIME_COPY.morning} emptyText={TIME_COPY.noMorning} times={times.filter(isMorning)} taken={taken} />
              <Half
                label={TIME_COPY.afternoon}
                emptyText={TIME_COPY.noAfternoon}
                times={times.filter((t) => !isMorning(t))}
                taken={taken}
              />
            </RadioGroup>
          </div>
          <p className="app-meta">
            {TIME_COPY.noneSuit} <Link to={standbyUrl(service.id, date)}>{TIME_COPY.standbyDay}</Link>
          </p>
        </>
      ) : null}
      <p className="visually-hidden" aria-live="polite">
        {day.data ? TIME_COPY.count(fresh.length) : ''}
      </p>
    </div>
  )
}
