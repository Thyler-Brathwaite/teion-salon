import { useId, useState } from 'react'
import { useAddStandby, useAdminServices } from '../../api/endpoints/admin.js'
import { messageFor } from '../../api/errors.js'
import { hashText, intentKey, settleIntent } from '../../lib/idempotency.js'
import { singleLine } from '../../lib/singleLine.js'
import Dialog from '../../ui/Dialog.jsx'
import { useAnnounce } from './Announcer.jsx'
import ClientPicker from './ClientPicker.jsx'
import { STANDBY_COPY as C } from './adminCopy.js'
import { fullName } from './adminTime.js'

const PARTS = ['any', 'morning', 'afternoon']

function refusal(e, name) {
  if (e?.code === 'STANDBY_EXISTS') return C.exists(name)
  if (e?.code === 'LIMIT_REACHED') return C.cap(name)
  if (e?.code === 'STANDBY_TOO_LATE') return C.tooLate
  return messageFor(e, 'admin')
}

// Add someone to the standby list on their behalf (F7B-O, FE-ADM-38): who (fixed from a client page, or found
// with the Book sheet's search), the service, the day they want, the part of the day and a note. Keyed, so a
// retry after a dropped connection adds no second entry.
export default function StandbyAddDialog({ open, onClose, client: fixed = null }) {
  const titleId = useId()
  const ids = { service: useId(), day: useId(), note: useId() }
  const add = useAddStandby()
  const services = useAdminServices()
  const announce = useAnnounce()
  const [client, setClient] = useState(fixed)
  const [f, setF] = useState({ serviceId: '', preferredDate: '', partOfDay: 'any', note: '' })
  const [error, setError] = useState('')
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }))
  const choices = (services.data?.data ?? []).filter((s) => s.active && !s.archivedAt).sort((a, b) => a.displayOrder - b.displayOrder)
  const who = fixed ?? client

  const submit = async () => {
    if (!who) return setError(C.pickClient)
    if (!f.serviceId) return setError(C.pickService)
    if (!f.preferredDate) return setError(C.pickDay)
    const note = singleLine(f.note)
    const body = { clientId: who.id, serviceId: f.serviceId, preferredDate: f.preferredDate, partOfDay: f.partOfDay, ...(note ? { note } : {}) }
    const intent = `admin-standby:${hashText(JSON.stringify(body))}`
    setError('')
    try {
      await add.mutateAsync({ body, idempotencyKey: intentKey(intent) })
      settleIntent(intent, null)
      announce(C.addedSaid(fullName(who)))
      onClose()
    } catch (e) {
      settleIntent(intent, e)
      setError(refusal(e, fullName(who)))
    }
    return undefined
  }

  return (
    <Dialog open={open} onClose={onClose} labelledBy={titleId} variant="admin">
      <div className="cancel-dialog standby-add">
        <h2 id={titleId} className="adm-h2">
          {fixed ? C.addTitleFor(fullName(fixed)) : C.addTitle}
        </h2>
        {fixed ? null : who ? (
          <p className="adm-text">
            {fullName(who)}{' '}
            <button type="button" className="adm-btn adm-btn--text" onClick={() => setClient(null)}>
              {C.change}
            </button>
          </p>
        ) : (
          <ClientPicker onChoose={setClient} />
        )}
        <div className="adm-field">
          <label className="adm-label" htmlFor={ids.service}>
            {C.service}
          </label>
          <select id={ids.service} className="adm-select" value={f.serviceId} onChange={set('serviceId')}>
            <option value="">{C.pickService}</option>
            {choices.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="adm-field">
          <label className="adm-label" htmlFor={ids.day}>
            {C.dayWanted}
          </label>
          <input id={ids.day} className="adm-input" type="date" value={f.preferredDate} onChange={set('preferredDate')} />
        </div>
        <fieldset className="adm-field standby-parts">
          <legend className="adm-label">{C.partOfDay}</legend>
          {PARTS.map((p) => (
            <label key={p} className="adm-choice">
              <input type="radio" name={`${titleId}-part`} value={p} checked={f.partOfDay === p} onChange={set('partOfDay')} />
              {C.part[p]}
            </label>
          ))}
        </fieldset>
        <div className="adm-field">
          <label className="adm-label" htmlFor={ids.note}>
            {C.note}
          </label>
          <input id={ids.note} className="adm-input" value={f.note} onChange={set('note')} maxLength={200} autoComplete="off" />
        </div>
        {error ? (
          <p className="adm-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="adm-row-acts">
          <button type="button" className="adm-btn adm-btn--primary" disabled={add.isPending} aria-busy={add.isPending} onClick={submit}>
            {C.add}
          </button>
          <button type="button" className="adm-btn" onClick={onClose}>
            {C.keep}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
