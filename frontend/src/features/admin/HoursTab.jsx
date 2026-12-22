import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useOpeningHours, useSaveOpeningHours } from '../../api/endpoints/admin.js'
import { messageFor } from '../../api/errors.js'
import { WEEKDAYS, formatClock } from '../../lib/salonTime.js'
import { TZ_FALLBACK, dayAndTime, shortName } from './adminTime.js'
import { HOURS_COPY as H, SCHEDULE_COPY as C } from './scheduleCopy.js'
import SaveBar from './SaveBar.jsx'
import { TIMES, hhmmOf, minutesOf } from './scheduleTime.js'
import { servicesName } from '../../lib/appointmentText.js'
import { useJustDone } from '../../lib/useJustDone.js'

// Monday first; the API numbers Sunday 0
const WEEK = [1, 2, 3, 4, 5, 6, 0]
const minutes = minutesOf
const hhmm = hhmmOf
const DAY = [{ start: '09:00', end: '17:00' }]

const fromServer = (data) => Object.fromEntries(WEEK.map((w) => [w, data.days.find((d) => d.weekday === w)?.intervals ?? []]))
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// A lunch hour when it fits, otherwise the day split near its middle with a 15-minute gap
function withBreak([{ start, end }]) {
  if (minutes(start) < 12 * 60 && minutes(end) > 13 * 60) return [{ start, end: '12:00' }, { start: '13:00', end }]
  const mid = Math.round((minutes(start) + minutes(end)) / 2 / 15) * 15
  return [{ start, end: hhmm(mid - 15) }, { start: hhmm(mid), end }]
}

// The editor's own check, said in words beside the day; the server still decides (ADM-13)
function problemOf(intervals) {
  for (const [i, p] of intervals.entries()) {
    if (minutes(p.end) <= minutes(p.start)) return i === 0 ? H.endBeforeStart : H.breakEndBeforeStart
    if (i > 0 && minutes(p.start) <= minutes(intervals[i - 1].end)) return H.breakGap
  }
  return null
}

// The day the server named in a VALIDATION_FAILED path such as `days.0.intervals.1.start`: we send the days in
// weekday order, so the index is the weekday
function refusedDays(error) {
  if (error?.code !== 'VALIDATION_FAILED') return new Set()
  return new Set((error.details?.fields ?? []).map((f) => /^days\.(\d)\./.exec(f.path ?? '')?.[1]).filter(Boolean).map(Number))
}

function TimeSelect({ label, value, onChange }) {
  const options = TIMES.includes(value) ? TIMES : [...TIMES, value].sort()
  return (
    <label className="adm-field oh-time">
      <span className="adm-label">{label}</span>
      <select className="adm-select" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((t) => (
          <option key={t} value={t}>
            {formatClock(t, { minutes: true })}
          </option>
        ))}
      </select>
    </label>
  )
}

function DayRow({ weekday, intervals, onChange, refused }) {
  const name = WEEKDAYS[weekday]
  const open = intervals.length > 0
  const problem = problemOf(intervals)
  const set = (i, key, value) => onChange(intervals.map((p, j) => (j === i ? { ...p, [key]: value } : p)))
  // Opens … Break starts / Back at … Closes, however many periods the day has (the server allows four)
  const labels = intervals.map((_, i) => [i === 0 ? H.opens : H.backAt, i === intervals.length - 1 ? H.closes : H.breakStarts])
  return (
    <fieldset className="oh-day" data-invalid={problem || refused ? '' : undefined}>
      <legend className="oh-day-name">{name}</legend>
      <label className="adm-switch">
        <input type="checkbox" role="switch" aria-label={H.openOn(name)} checked={open} onChange={(e) => onChange(e.target.checked ? DAY : [])} />
        <span aria-hidden="true">{open ? H.open : H.closed}</span>
      </label>
      {open ? (
        <div className="oh-periods">
          {intervals.map((p, i) => (
            <div key={i} className="oh-period">
              <TimeSelect label={labels[i][0]} value={p.start} onChange={(v) => set(i, 'start', v)} />
              <TimeSelect label={labels[i][1]} value={p.end} onChange={(v) => set(i, 'end', v)} />
            </div>
          ))}
          {intervals.length === 1 ? (
            <button type="button" className="adm-btn adm-btn--text" onClick={() => onChange(withBreak(intervals))}>
              {H.addBreak}
            </button>
          ) : (
            <button type="button" className="adm-btn adm-btn--text" onClick={() => onChange([{ start: intervals[0].start, end: intervals.at(-1).end }])}>
              {H.removeBreak}
            </button>
          )}
        </div>
      ) : null}
      {problem || refused ? (
        <p className="adm-error oh-problem" role="alert">
          {problem ?? H.refused}
        </p>
      ) : null}
    </fieldset>
  )
}

// Opening hours (F7C1-D, FE-ADM-20): seven days, each closed or with one or two periods; Save sends the whole
// week with the version, then lists any appointments the new hours leave outside (they stay booked).
export default function HoursTab({ draft, setDraft }) {
  const tz = TZ_FALLBACK
  const query = useOpeningHours()
  const save = useSaveOpeningHours()
  const saveDone = useJustDone(save)
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  if (!query.data) return query.isError ? <p className="adm-error">{messageFor(query.error, 'admin')}</p> : null

  const saved = fromServer(query.data)
  const week = draft?.week ?? saved
  const dirty = !same(week, saved)
  const invalid = WEEK.some((w) => problemOf(week[w]))
  const refused = refusedDays(error)
  const change = (weekday, intervals) => {
    setResult(null)
    if (error?.code === 'VALIDATION_FAILED') setError(null)
    // The draft keeps the version it was edited from, so a refetch meanwhile can't move it (final review)
    setDraft({ week: { ...week, [weekday]: intervals }, version: draft?.version ?? query.data.version })
  }
  const discard = () => {
    setDraft(undefined)
    setError(null)
  }
  const reload = async () => {
    await query.refetch()
    discard()
  }
  const submit = () => {
    setError(null)
    const days = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, intervals: week[weekday] }))
    save.mutateAsync({ days, version: draft?.version ?? query.data.version }).then(
      (body) => {
        setResult(body)
        setDraft(undefined)
      },
      setError,
    )
  }

  return (
    <div className="oh">
      <section className="adm-panel oh-week" aria-label={C.tabNames.hours}>
        {WEEK.map((w) => (
          <DayRow key={w} weekday={w} intervals={week[w]} refused={refused.has(w)} onChange={(intervals) => change(w, intervals)} />
        ))}
      </section>
      <p className="adm-notice oh-note">{H.note}</p>
      <SaveBar dirty={dirty} saving={save.isPending} done={saveDone} disabled={invalid} saveLabel={H.save} onSave={submit} onDiscard={discard} />
      {error && error.code !== 'VALIDATION_FAILED' ? (
        <p className="adm-error" role="alert">
          {error.code === 'VERSION_CONFLICT' ? C.changedElsewhere : messageFor(error, 'admin')}{' '}
          {error.code === 'VERSION_CONFLICT' ? (
            <button type="button" className="adm-btn adm-btn--text" onClick={reload}>
              {C.reload}
            </button>
          ) : null}
        </p>
      ) : null}
      {result ? (
        <div role="status" className="oh-result">
          {result.appointmentsOutsideNewHours?.length ? (
            <>
              <p className="adm-text">{H.outside}</p>
              <ul aria-label={H.outsideList} className="oh-outside">
                {result.appointmentsOutsideNewHours.map((a) => (
                  <li key={a.id}>
                    <Link to={`/admin/appointments/${a.id}`}>{[shortName(a.client), dayAndTime(a.startAt, tz), servicesName(a)].join(' · ')}</Link>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="adm-text">{C.saved}</p>
          )}
        </div>
      ) : null}
    </div>
  )
}
