import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { formatPhone } from '../../lib/phone.js'
import { formatShortDateTime } from '../../lib/salonTime.js'
import { SITE } from '../../seo/site.js'
import Dialog from '../../ui/Dialog.jsx'
import Field from '../../ui/Field.jsx'
import InlineError from '../../ui/InlineError.jsx'
import { COPY } from './accountCopy.js'

// The salon's number from the refusal's details when given, else the site's (F5-K)
function CallText({ phone }) {
  const e164 = phone || SITE.phoneHref.replace('tel:', '')
  const display = `tel:${e164}` === SITE.phoneHref ? SITE.phoneDisplay : formatPhone(e164)
  const [before, after] = COPY.cannotCancel.split('{phone}')
  return (
    <p className="app-body">
      {before}
      <a href={`tel:${e164}`}>{display}</a>
      {after}
    </p>
  )
}

// Cancel this appointment? (mockup #cancel, F5-I): a bottom sheet on phones, focus on Keep first.
// After a refusal the dialog stays open and says what happened (F5-K).
export default function CancelDialog({ open, onClose, appointment, cancelling }) {
  const titleId = useId()
  const [reason, setReason] = useState('')
  const { cancel, pending, outcome, error } = cancelling
  const a = appointment

  let body
  if (outcome?.kind === 'window-closed') {
    body = <CallText phone={outcome.phone} />
  } else if (outcome?.kind === 'already') {
    const word = COPY.alreadyWords[a.status]
    body = <p className="app-body">{word ? COPY.already(word) : COPY.notFound}</p>
  } else if (outcome?.kind === 'not-found') {
    body = (
      <>
        <p className="app-body">{COPY.notFound}</p>
        <Link className="app-link" to="/account/appointments">
          {COPY.backToList}
        </Link>
      </>
    )
  }

  return (
    <Dialog open={open} onClose={onClose} labelledBy={titleId} focusKey={outcome?.kind ?? 'form'} className="cancel-dialog">
      <h2 id={titleId} className="app-section dialog-title">
        {COPY.dialogTitle}
      </h2>
      <p className="app-meta">{COPY.dialogSummary(a.service.name, formatShortDateTime(a.startAt, a.timezone))}</p>
      {body ? (
        <div className="dialog-outcome">
          {body}
          <button type="button" className="app-button dialog-action" onClick={onClose} data-autofocus>
            {COPY.close}
          </button>
        </div>
      ) : (
        <form
          className="dialog-form"
          onSubmit={(event) => {
            event.preventDefault()
            cancel(reason)
          }}
        >
          <Field id={`${titleId}-reason`} label={COPY.reason}>
            <input className="input" type="text" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <p className="app-meta">{COPY.freesTime}</p>
          {error ? (
            <InlineError message={error.message} requestId={error.requestId} onRetry={error.retryable ? () => cancel(reason) : undefined} busy={pending} />
          ) : null}
          <button type="button" className="app-button dialog-action" onClick={onClose} data-autofocus>
            {COPY.keep}
          </button>
          {/* aria-disabled, not disabled: a disabled button would drop the focus (useCancel guards repeats) */}
          <button type="submit" className="app-button app-button-danger dialog-action" aria-disabled={pending || undefined} aria-busy={pending || undefined}>
            {pending ? COPY.cancelling : COPY.cancelButton}
          </button>
        </form>
      )}
    </Dialog>
  )
}
