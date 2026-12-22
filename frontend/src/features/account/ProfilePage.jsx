import { useEffect, useRef, useState } from 'react'
import { toast } from 'react-toastify'
import { useMe, useUpdateProfile } from '../../api/endpoints/me.js'
import { messageFor } from '../../api/errors.js'
import { fieldErrorsFrom } from '../../api/fieldErrors.js'
import { useSession } from '../../auth/session.jsx'
import { formatPhone } from '../../lib/phone.js'
import ErrorSummary from '../../ui/ErrorSummary.jsx'
import Field from '../../ui/Field.jsx'
import { checkApplication, serverFieldMessages, SUMMARY_TITLE } from './applicationForm.js'
import AccountScreen from './AccountScreen.jsx'
import { useJustDone } from '../../lib/useJustDone.js'

const FIELDS = [
  ['firstName', 'profile-first-name'],
  ['lastName', 'profile-last-name'],
  ['phone', 'profile-phone'],
]

const valuesOf = (client) => ({ firstName: client.firstName, lastName: client.lastName, phone: formatPhone(client.phone) })

function DetailsForm({ client }) {
  const update = useUpdateProfile()
  // Saved ✓ for 1.2 s after a save (owner's pick R, 2026-12-08); the toast still says it in full
  const saved = useJustDone(update)
  const [values, setValues] = useState(() => valuesOf(client))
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
    try {
      const saved = await update.mutateAsync({
        firstName: values.firstName.trim(),
        lastName: values.lastName.trim(),
        phone: values.phone.trim(),
      })
      setValues(valuesOf(saved))
      toast.success('Your details are saved.')
    } catch (error) {
      const serverFields = fieldErrorsFrom(error)
      if (Object.keys(serverFields).length) return showErrors(serverFieldMessages(serverFields, values))
      setNotice(messageFor(error))
    }
  }

  const summary = FIELDS.filter(([name]) => errors[name]).map(([name, id]) => ({ id, message: errors[name] }))

  return (
    <form className="app-form" noValidate onSubmit={onSubmit}>
      <ErrorSummary errors={summary} title={SUMMARY_TITLE} ref={summaryRef} />
      <div className="field-row">
        <Field id="profile-first-name" label="First name" error={errors.firstName}>
          <input className="input" type="text" autoComplete="given-name" value={values.firstName} onChange={set('firstName')} />
        </Field>
        <Field id="profile-last-name" label="Last name" error={errors.lastName}>
          <input className="input" type="text" autoComplete="family-name" value={values.lastName} onChange={set('lastName')} />
        </Field>
      </div>
      <Field id="profile-phone" label="Phone number" hint="For example 868-752-3174." error={errors.phone}>
        <input className="input" type="tel" inputMode="tel" autoComplete="tel" value={values.phone} onChange={set('phone')} />
      </Field>
      {notice ? (
        <p className="app-notice" role="alert">
          {notice}
        </p>
      ) : null}
      <button type="submit" className="app-button app-actions" disabled={update.isPending} aria-busy={update.isPending || undefined}>
        {update.isPending ? 'Saving…' : saved ? 'Saved ✓' : 'Save changes'}
      </button>
    </form>
  )
}

function AccountSettings() {
  const { openAccountSettings } = useSession()
  return (
    <>
      <h2 className="app-section">Email, password and account</h2>
      <p className="app-body">Your email address and password are managed in your account settings.</p>
      <p className="app-meta">Deleting your account removes your details and cancels any upcoming appointments.</p>
      <button type="button" className="app-button app-button-outline app-actions" onClick={openAccountSettings}>
        Open account settings
      </button>
    </>
  )
}

// My details (09 §10.4): name and phone here; email, password and deletion in Clerk's screen (F3-L).
export default function ProfilePage() {
  const me = useMe()
  return (
    <AccountScreen title="My details">
      {me.data?.client ? <DetailsForm key={me.data.client.id} client={me.data.client} /> : null}
      {me.data && !me.data.client ? (
        // The banner above already links to the form (F3 ruling: one "Send my details" link per page)
        <p className="app-body">Tell us about you first, then your details will show here.</p>
      ) : null}
      {me.data ? <AccountSettings /> : null}
    </AccountScreen>
  )
}
