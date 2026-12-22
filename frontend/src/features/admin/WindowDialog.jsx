import { useId, useState } from 'react'
import { useCreateWindow, useUpdateWindow, useWindows } from '../../api/endpoints/admin.js'
import { messageFor } from '../../api/errors.js'
import { fieldErrorsFrom } from '../../api/fieldErrors.js'
import { salonDateOf } from '../../lib/salonTime.js'
import { singleLine } from '../../lib/singleLine.js'
import Dialog from '../../ui/Dialog.jsx'
import { useAnnounce } from './Announcer.jsx'
import { addDays } from './adminTime.js'
import { SCHEDULE_COPY as SC, WINDOWS_COPY as C } from './scheduleCopy.js'
import { salonIso, salonTodayOf } from './scheduleTime.js'

// Add or edit a new-client window (F7C1-I). Dates are salon days: opens 00:00 on the first, closes 00:00 after
// the last. An edit sends only what changed, with the version, so a window made with other times (Postman) keeps
// them unless its date is changed here.
export default function WindowDialog({ window: w, tz, onClose }) {
  const titleId = useId()
  const ids = { opens: useId(), closes: useId(), places: useId(), note: useId() }
  const create = useCreateWindow()
  const update = useUpdateWindow()
  const windows = useWindows()
  const announce = useAnnounce()
  const today = salonTodayOf(tz)
  const start = w
    ? { opens: salonDateOf(w.opensAt, tz), closes: salonDateOf(new Date(Date.parse(w.closesAt) - 1).toISOString(), tz), places: String(w.maxClients), active: w.active, note: w.note ?? '' }
    : { opens: today, closes: addDays(today, 13), places: '20', active: true, note: '' }
  const [f, setF] = useState(start)
  const [problem, setProblem] = useState('')
  const [error, setError] = useState(null)
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }))
  const pending = create.isPending || update.isPending

  const submit = async () => {
    setError(null)
    const places = Number(f.places)
    if (!f.opens || !f.closes) return setProblem(C.pickDays)
    if (f.closes < f.opens) return setProblem(C.lastBeforeFirst)
    if (!Number.isInteger(places) || places < 1 || places > 500) return setProblem(C.placesRange)
    setProblem('')
    const note = singleLine(f.note)
    const fields = {
      opensAt: salonIso(f.opens, '00:00', tz),
      closesAt: salonIso(addDays(f.closes, 1), '00:00', tz),
      maxClients: places,
      active: f.active,
    }
    try {
      if (w) {
        const changed = {}
        if (f.opens !== start.opens) changed.opensAt = fields.opensAt
        if (f.closes !== start.closes) changed.closesAt = fields.closesAt
        if (places !== w.maxClients) changed.maxClients = places
        if (f.active !== w.active) changed.active = f.active
        if (note !== (w.note ?? '')) changed.note = note
        if (Object.keys(changed).length) await update.mutateAsync({ id: w.id, fields: changed, version: w.version })
      } else {
        await create.mutateAsync({ ...fields, ...(note ? { note } : {}) })
      }
      announce(w ? C.saved : C.added)
      onClose()
    } catch (e) {
      setError(e)
    }
  }
  const reload = async () => {
    await windows.refetch()
    onClose()
  }

  const fields = fieldErrorsFrom(error)
  const overlap = /overlap/i.test(fields.opensAt ?? '')
  return (
    <Dialog open onClose={onClose} labelledBy={titleId} variant="admin">
      <div className="cancel-dialog closure-dialog">
        <h2 id={titleId} className="adm-h2">
          {w ? C.editTitle : C.addTitle}
        </h2>
        <div className="closure-row">
          <div className="adm-field">
            <label className="adm-label" htmlFor={ids.opens}>
              {C.opensOn}
            </label>
            <input id={ids.opens} className="adm-input" type="date" value={f.opens} onChange={set('opens')} />
          </div>
          <div className="adm-field">
            <label className="adm-label" htmlFor={ids.closes}>
              {C.closesAfter}
            </label>
            <input id={ids.closes} className="adm-input" type="date" value={f.closes} onChange={set('closes')} />
          </div>
        </div>
        <div className="closure-row">
          <div className="adm-field">
            <label className="adm-label" htmlFor={ids.places}>
              {C.places}
            </label>
            <input id={ids.places} className="adm-input" type="number" inputMode="numeric" min={1} max={500} value={f.places} onChange={set('places')} />
          </div>
          <label className="adm-switch window-on">
            <input type="checkbox" role="switch" checked={f.active} onChange={(e) => setF((s) => ({ ...s, active: e.target.checked }))} />
            {C.on}
          </label>
        </div>
        <div className="adm-field">
          <label className="adm-label" htmlFor={ids.note}>
            {C.note}
          </label>
          <input id={ids.note} className="adm-input" value={f.note} onChange={set('note')} maxLength={200} autoComplete="off" />
        </div>
        {problem || error ? (
          <p className="adm-error" role="alert">
            {problem ||
              (overlap
                ? C.overlap
                : error.code === 'VERSION_CONFLICT'
                  ? SC.changedElsewhere
                  : error.code === 'VALIDATION_FAILED'
                    ? C.refused
                    : messageFor(error, 'admin'))}{' '}
            {error?.code === 'VERSION_CONFLICT' ? (
              <button type="button" className="adm-btn adm-btn--text" onClick={reload}>
                {SC.reload}
              </button>
            ) : null}
          </p>
        ) : null}
        <div className="adm-row-acts">
          <button type="button" className="adm-btn adm-btn--primary" disabled={pending} aria-busy={pending} onClick={submit}>
            {w ? C.save : C.add}
          </button>
          <button type="button" className="adm-btn" onClick={onClose}>
            {C.cancel}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
