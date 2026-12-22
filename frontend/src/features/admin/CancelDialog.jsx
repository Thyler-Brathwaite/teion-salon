import { useId, useRef, useState } from 'react'
import { useOwnerCancel } from '../../api/endpoints/admin.js'
import { messageFor } from '../../api/errors.js'
import { hashText, intentKey, settleIntent } from '../../lib/idempotency.js'
import { singleLine } from '../../lib/singleLine.js'
import { submitWithRetries } from '../../lib/submitWithRetries.js'
import Dialog from '../../ui/Dialog.jsx'
import { useAnnounce } from './Announcer.jsx'
import { DETAIL_COPY as C } from './adminCopy.js'
import { dayAndTime, fullName } from './adminTime.js'
import { servicesName } from '../../lib/appointmentText.js'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Cancel (F7A-L, FE-ADM-14): a required reason (1–300), Email the client (on when there is an email), and the
// one destructive button. The owner may always cancel a confirmed appointment; the key is per intent.
export default function CancelDialog({ appointment, open, onClose, timezone }) {
  const titleId = useId()
  const reasonId = useId()
  const cancel = useOwnerCancel()
  const announce = useAnnounce()
  const hasEmail = Boolean(appointment.client?.email)
  const [reason, setReason] = useState('')
  const [notify, setNotify] = useState(hasEmail)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const running = useRef(false)

  const submit = async () => {
    const text = singleLine(reason)
    if (!text || text.length > 300) return setError(C.reasonNeeded)
    if (running.current) return undefined
    running.current = true
    setBusy(true)
    setError(null)
    const body = { reason: text, notifyClient: hasEmail && notify }
    const intent = `admin-cancel:${appointment.id}:${hashText(JSON.stringify(body))}`
    try {
      await submitWithRetries(() => cancel.mutateAsync({ id: appointment.id, body, idempotencyKey: intentKey(intent) }), { wait: sleep })
      settleIntent(intent, null)
      announce(C.cancelledSaid)
      onClose()
    } catch (e) {
      settleIntent(intent, e)
      setError(messageFor(e, 'admin'))
    } finally {
      running.current = false
      setBusy(false)
    }
    return undefined
  }

  return (
    <Dialog open={open} onClose={onClose} labelledBy={titleId} variant="admin">
      <div className="cancel-dialog">
        <h2 id={titleId} className="adm-h2">
          {C.cancelTitle}
        </h2>
        <p className="adm-text">{`${fullName(appointment.client)} · ${servicesName(appointment)} · ${dayAndTime(appointment.startAt, timezone)}`}</p>
        <div className="adm-field">
          <label className="adm-label" htmlFor={reasonId}>
            {C.reason}
          </label>
          <textarea id={reasonId} className="adm-textarea" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} data-autofocus />
        </div>
        <label className="adm-choice">
          <input type="checkbox" checked={hasEmail && notify} disabled={!hasEmail} onChange={(e) => setNotify(e.target.checked)} />
          {C.notify}
        </label>
        {!hasEmail ? <p className="adm-small adm-muted">{C.noEmail}</p> : null}
        {error ? (
          <p className="adm-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="adm-row-acts">
          <button type="button" className="adm-btn adm-btn--danger" disabled={busy} aria-busy={busy} onClick={submit}>
            {C.cancel}
          </button>
          <button type="button" className="adm-btn" onClick={onClose}>
            {C.keep}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
