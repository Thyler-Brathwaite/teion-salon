import { useQueryClient } from '@tanstack/react-query'
import { useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'react-toastify'
import { useJoinStandby } from '../../api/endpoints/standby.js'
import { messageFor } from '../../api/errors.js'
import { fieldErrorsFrom } from '../../api/fieldErrors.js'
import { queryKeys } from '../../api/queryKeys.js'
import { intentKey, settleIntent } from '../../lib/idempotency.js'
import { formatDayShort, isRealDate } from '../../lib/salonTime.js'
import { submitWithRetries } from '../../lib/submitWithRetries.js'
import Field from '../../ui/Field.jsx'
import InlineError from '../../ui/InlineError.jsx'
import WithPhone from '../eligibility/WithPhone.jsx'
import { COPY } from './accountCopy.js'

export const STANDBY_MAX = 3
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const retryable = (e) => e?.status === 0 || e?.status >= 500 || e?.code === 'REQUEST_IN_PROGRESS'
const inRange = (date, { min, max }) => isRealDate(date) && date >= min && date <= max

// Join the list (mockup #standby, F5-N, F5-O): a service, a day, Join. The day's bounds are a hint;
// the server's refusal always wins and is shown next to the form.
export default function JoinStandbyForm({ services, entries, bounds, prefill, onShowEntry }) {
  const titleId = useId()
  const join = useJoinStandby()
  const queryClient = useQueryClient()
  const running = useRef(false)
  const [service, setService] = useState(prefill.service ?? '')
  const [date, setDate] = useState(inRange(prefill.date, bounds) ? prefill.date : '')
  const [part, setPart] = useState('any')
  const [errors, setErrors] = useState({})
  const [refusal, setRefusal] = useState(null)
  const [pending, setPending] = useState(false)

  const full = entries.length >= STANDBY_MAX
  // A prefilled service that isn't offered is dropped (Review Focus 2)
  const serviceValue = services.some((s) => s.id === service) ? service : ''
  const dayHint = COPY.chooseDay(formatDayShort(bounds.min), formatDayShort(bounds.max))

  const submit = async (event) => {
    event.preventDefault()
    if (running.current || full) return
    const found = {}
    if (!serviceValue) found.serviceId = COPY.chooseService
    if (!inRange(date, bounds)) found.preferredDate = dayHint
    setErrors(found)
    setRefusal(null)
    if (Object.keys(found).length) return

    running.current = true
    setPending(true)
    const body = { serviceId: serviceValue, preferredDate: date, partOfDay: part }
    const intent = `standby:${serviceValue}:${date}`
    try {
      await submitWithRetries(() => join.mutateAsync({ body, idempotencyKey: intentKey(intent) }), { wait: sleep })
      settleIntent(intent, null)
      toast(COPY.joinedToast(formatDayShort(date)))
      setService('')
      setDate('')
      setPart('any')
    } catch (e) {
      settleIntent(intent, e)
      const fields = fieldErrorsFrom(e)
      if (e?.code === 'STANDBY_TOO_LATE') setRefusal({ kind: 'too-late', serviceId: serviceValue })
      else if (e?.code === 'STANDBY_EXISTS') {
        const existing = entries.find((x) => x.serviceId === serviceValue && x.preferredDate === date)
        setRefusal({ kind: 'exists', entryId: existing?.id ?? null })
        queryClient.invalidateQueries({ queryKey: queryKeys.myStandby })
      } else if (e?.code === 'LIMIT_REACHED') {
        setRefusal({ kind: 'limit' })
        queryClient.invalidateQueries({ queryKey: queryKeys.myStandby })
      } else if (Object.keys(fields).length) setErrors(fields)
      else {
        if (e?.status === 403) queryClient.invalidateQueries({ queryKey: queryKeys.me, exact: true })
        setRefusal({ kind: 'error', message: messageFor(e), requestId: e?.requestId, retryable: retryable(e) })
      }
    } finally {
      running.current = false
      setPending(false)
    }
  }

  let refusalView = null
  if (refusal?.kind === 'too-late') {
    refusalView = (
      <div className="app-callout" role="alert">
        <p className="app-body">
          <WithPhone text={COPY.tooLate} />
        </p>
        <Link className="app-link" to={`/book?service=${encodeURIComponent(refusal.serviceId)}`}>
          {COPY.seeTimes}
        </Link>
      </div>
    )
  } else if (refusal?.kind === 'exists') {
    refusalView = (
      <div className="app-callout" role="alert">
        <p className="app-body">{COPY.exists}</p>
        {refusal.entryId ? (
          <button type="button" className="app-button app-button-outline" onClick={() => onShowEntry(refusal.entryId)}>
            {COPY.showIt}
          </button>
        ) : null}
      </div>
    )
  } else if (refusal?.kind === 'limit') {
    refusalView = (
      <p className="app-callout app-body" role="alert">
        {COPY.limit}
      </p>
    )
  } else if (refusal?.kind === 'error') {
    refusalView = <InlineError message={refusal.message} requestId={refusal.requestId} />
  }

  return (
    <section className="standby-join" aria-labelledby={titleId}>
      <h2 id={titleId} className="app-section">
        {COPY.joinTitle}
      </h2>
      <p className="app-meta">{full ? COPY.joinFull : COPY.joinUsed(entries.length, STANDBY_MAX)}</p>
      <form className="app-form standby-form" aria-labelledby={titleId} onSubmit={submit} noValidate>
        <Field id={`${titleId}-service`} label={COPY.joinService} error={errors.serviceId}>
          <select className="input" value={serviceValue} disabled={full} onChange={(e) => setService(e.target.value)}>
            <option value="">{COPY.chooseService}</option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        <Field id={`${titleId}-day`} label={COPY.joinDay} error={errors.preferredDate}>
          <input className="input" type="date" min={bounds.min} max={bounds.max} value={date} disabled={full} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <div className="field">
          <p className="field-label" id={`${titleId}-part`}>
            {COPY.joinPart}
          </p>
          <div className="standby-parts" role="radiogroup" aria-labelledby={`${titleId}-part`}>
            {COPY.parts.map(([value, label]) => (
              <label key={value} className="standby-part">
                <input type="radio" name={`${titleId}-part`} value={value} checked={part === value} disabled={full} onChange={() => setPart(value)} />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </div>
        {refusalView}
        {/* aria-disabled while pending, so focus stays on the button; the running ref guards repeats */}
        <button type="submit" className="app-button standby-submit" disabled={full} aria-disabled={pending || undefined} aria-busy={pending || undefined}>
          {pending ? COPY.joining : COPY.joinButton}
        </button>
      </form>
    </section>
  )
}
