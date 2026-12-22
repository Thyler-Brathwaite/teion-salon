import { useEffect, useRef, useState } from 'react'
import { useApply } from '../../api/endpoints/me.js'
import { messageFor } from '../../api/errors.js'
import { fieldErrorsFrom } from '../../api/fieldErrors.js'
import { useSession } from '../../auth/session.jsx'
import { useIdempotencyKey } from '../../lib/idempotency.js'
import { singleLine } from '../../lib/singleLine.js'
import Checkbox from '../../ui/Checkbox.jsx'
import ErrorSummary from '../../ui/ErrorSummary.jsx'
import Field from '../../ui/Field.jsx'
import { checkApplication, NOTES_MAX, retryMessage, serverFieldMessages, SUMMARY_TITLE } from './applicationForm.js'

// Field order, for the summary; the ids are what its links point at.
const FIELDS = [
  ['firstName', 'apply-first-name'],
  ['lastName', 'apply-last-name'],
  ['phone', 'apply-phone'],
  ['notes', 'apply-notes'],
  ['consent', 'apply-consent'],
]

// Line breaks never enter the notes (OD-19): Enter adds nothing, pasted breaks become spaces.
const oneLine = (text) => text.replace(/[\r\n\t]+/g, ' ')

// The application. With a joinCode (Teion's link for regulars, 01 §3.58) the server approves it at once; if the link
// has stopped, onLinkOff tells the page, which renders the form again without the code and keeps what was typed.
export default function ApplicationForm({ joinCode, onLinkOff }) {
  const { profile } = useSession()
  const apply = useApply()
  const { key, settle } = useIdempotencyKey('apply')
  const [values, setValues] = useState(() => ({
    firstName: profile?.firstName ?? '',
    lastName: profile?.lastName ?? '',
    phone: '',
    notes: '',
    consent: false,
  }))
  const [errors, setErrors] = useState({})
  const [notice, setNotice] = useState(null)
  const [focusTick, setFocusTick] = useState(0)
  const summaryRef = useRef(null)

  useEffect(() => {
    if (focusTick) summaryRef.current?.focus()
  }, [focusTick])

  const set = (name) => (e) => setValues((v) => ({ ...v, [name]: e.target.value }))
  const showErrors = (found) => {
    setErrors(found)
    setFocusTick((t) => t + 1)
  }

  async function onSubmit(e) {
    e.preventDefault()
    setNotice(null)
    const found = checkApplication(values)
    if (Object.keys(found).length) return showErrors(found)
    setErrors({})

    const body = {
      firstName: values.firstName.trim(),
      lastName: values.lastName.trim(),
      phone: values.phone.trim(),
      consent: true,
    }
    const notes = singleLine(values.notes)
    if (notes) body.notes = notes
    if (joinCode) body.joinCode = joinCode

    try {
      await apply.mutateAsync({ body, idempotencyKey: key })
      settle(null)
    } catch (error) {
      settle(error)
      const serverFields = fieldErrorsFrom(error)
      if (Object.keys(serverFields).length) return showErrors(serverFieldMessages(serverFields, values))
      // Already applied: /me has been asked again and the status screen takes over (FE-FORM-04)
      if (error?.code === 'APPLICATION_EXISTS') return
      if (error?.code === 'JOIN_LINK_OFF') onLinkOff?.()
      setNotice(error?.status === 429 ? retryMessage(error.retryAfter ?? 60) : messageFor(error))
    }
  }

  const summary = FIELDS.filter(([name]) => errors[name]).map(([name, id]) => ({ id, message: errors[name] }))
  const left = NOTES_MAX - values.notes.length

  return (
    <form className="app-form" noValidate onSubmit={onSubmit}>
      <ErrorSummary errors={summary} title={SUMMARY_TITLE} ref={summaryRef} />
      <div className="field-row">
        <Field id="apply-first-name" label="First name" error={errors.firstName}>
          <input className="input" type="text" autoComplete="given-name" value={values.firstName} onChange={set('firstName')} />
        </Field>
        <Field id="apply-last-name" label="Last name" error={errors.lastName}>
          <input className="input" type="text" autoComplete="family-name" value={values.lastName} onChange={set('lastName')} />
        </Field>
      </div>
      <Field
        id="apply-phone"
        label="Phone number"
        hint="So Teion can reach you about your appointments. For example 868-752-3174."
        error={errors.phone}
      >
        <input className="input" type="tel" inputMode="tel" autoComplete="tel" value={values.phone} onChange={set('phone')} />
      </Field>
      <Field
        id="apply-notes"
        label="Anything Teion should know? (optional)"
        hint="Hair type, allergies to products, or what you're hoping for. One short paragraph."
        error={errors.notes}
        after={<p className="field-count">{left} characters left</p>}
      >
        <textarea
          className="input input-area"
          rows={3}
          maxLength={NOTES_MAX}
          value={values.notes}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.preventDefault()
          }}
          onChange={(e) => setValues((v) => ({ ...v, notes: oneLine(e.target.value) }))}
        />
      </Field>
      <Checkbox
        id="apply-consent"
        checked={values.consent}
        onChange={(consent) => setValues((v) => ({ ...v, consent }))}
        error={errors.consent}
      >
        I agree that Teion&apos;s Salon may keep my name, phone number, email address and booking details to manage my
        appointments and to contact me about them, as described in the{' '}
        <a href="/privacy" target="_blank" rel="noopener">
          privacy notice<span className="visually-hidden"> (opens in a new tab)</span>
        </a>
        .
      </Checkbox>
      {notice ? (
        <p className="app-notice" role="alert">
          {notice}
        </p>
      ) : null}
      <button type="submit" className="app-button app-actions" disabled={apply.isPending} aria-busy={apply.isPending || undefined}>
        {apply.isPending ? 'Sending…' : 'Send my details'}
      </button>
    </form>
  )
}
