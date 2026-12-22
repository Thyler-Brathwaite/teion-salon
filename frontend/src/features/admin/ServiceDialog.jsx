import { useEffect, useId, useState } from 'react'
import { useAdminServices, useArchiveService, useCreateService, useDeleteService, useRestoreService, useUpdateService } from '../../api/endpoints/admin.js'
import { fieldErrorsFrom } from '../../api/fieldErrors.js'
import { GROUPS } from '../../content/serviceGroups.js'
import Dialog from '../../ui/Dialog.jsx'
import { refusalText } from './serviceList.js'
import { changedFields, formErrors, gapOptions, heldOptions, shortestOptions, toBody, toForm } from './serviceForm.js'
import { SERVICES_COPY as C } from './servicesCopy.js'

// The service form (pricing part 2, P2-J; mockup M2–M5): the admin panel, full screen on a phone, Save and
// Cancel pinned under the scrolling form. New services are always kind 'service' (P2-G).

// The order errors are met in, top to bottom: focus goes to the first
const FIELD_ORDER = ['name', 'group', 'priceCents', 'durationMinutes', 'shortestMinutes', 'bufferAfterMinutes', 'extrasNote']
// The server's field names to the form's controls, and the words shown under them
const SERVER_TEXT = {
  name: C.errors.name,
  group: C.errors.group,
  priceCents: C.errors.priceCents,
  durationMinutes: C.errors.fits,
  bufferAfterMinutes: C.errors.fits,
  shortestMinutes: C.errors.shortestMinutes,
  extrasNote: C.errors.extrasNote,
}

function serverErrors(error) {
  const out = {}
  for (const path of Object.keys(fieldErrorsFrom(error))) {
    const key = path.split('.')[0]
    if (SERVER_TEXT[key] && !out[key]) out[key] = key === 'priceCents' && /no amount/i.test(fieldErrorsFrom(error)[path]) ? C.errors.priceCentsAtConsultation : SERVER_TEXT[key]
  }
  return out
}

export default function ServiceDialog({ service, onClose, onDone }) {
  const uid = useId()
  const titleId = `${uid}-title`
  const services = useAdminServices()
  const [base, setBase] = useState(service)
  const [form, setForm] = useState(() => toForm(service))
  const [errors, setErrors] = useState({})
  const [conflict, setConflict] = useState(false)
  const [problem, setProblem] = useState('')
  const [confirm, setConfirm] = useState(null) // 'archive' | 'delete'
  const [attempt, setAttempt] = useState(0) // each failed Save moves focus to its first error
  const create = useCreateService()
  const update = useUpdateService()
  const archive = useArchiveService()
  const restore = useRestoreService()
  const remove = useDeleteService()
  const busy = [create, update, archive, restore, remove].some((m) => m.isPending)

  const isNew = !base
  const isConsultation = form.kind === 'consultation'
  const isArchived = Boolean(base?.archivedAt)
  const set = (patch) => setForm((f) => ({ ...f, ...patch }))
  const id = (key) => `${uid}-${key}`
  const describedBy = (key, hint) => [errors[key] ? id(`${key}-error`) : null, hint ? id(`${key}-hint`) : null].filter(Boolean).join(' ') || undefined
  const invalid = (key) => (errors[key] ? true : undefined)
  const errorLine = (key) => (errors[key] ? <p id={id(`${key}-error`)} className="adm-error">{errors[key]}</p> : null)

  const showErrors = (found) => {
    setErrors(found)
    setAttempt((n) => n + 1)
  }
  // Once the errors are on screen, focus the first (each control's id ends in the server's field name)
  useEffect(() => {
    if (!attempt) return
    const first = FIELD_ORDER.find((key) => errors[key])
    if (first) document.getElementById(`${uid}-${first}`)?.focus()
  }, [attempt]) // eslint-disable-line react-hooks/exhaustive-deps

  const refused = (error) => {
    if (error?.code === 'VALIDATION_FAILED') return showErrors(serverErrors(error))
    if (error?.code === 'VERSION_CONFLICT') return setConflict(true)
    setProblem(refusalText(error, { name: base?.name ?? form.name }))
  }

  const save = () => {
    setProblem('')
    setConflict(false)
    const found = formErrors(form)
    if (Object.keys(found).length) return showErrors(found)
    setErrors({})
    if (isNew) {
      create.mutate({ ...toBody(form), kind: 'service' }, { onSuccess: (made) => onDone(C.created(made?.name ?? form.name.trim())), onError: refused })
      return
    }
    const fields = changedFields(toForm(base), form)
    if (!Object.keys(fields).length) return onClose()
    update.mutate({ id: base.id, fields, version: base.version }, { onSuccess: (saved) => onDone(C.saved(saved?.name ?? form.name.trim())), onError: refused })
  }

  const reload = async () => {
    const result = await services.refetch()
    const fresh = result.data?.data?.find((s) => s.id === base.id)
    if (!fresh) return onClose()
    setBase(fresh)
    setForm(toForm(fresh))
    setErrors({})
    setConflict(false)
  }

  const act = (mutation, message) => {
    setProblem('')
    mutation.mutate(base.id, { onSuccess: () => onDone(message), onError: (error) => (setConfirm(null), refused(error)) })
  }

  return (
    <Dialog open onClose={onClose} labelledBy={titleId} variant="panel" className="svc-sheet">
      <div className="svc-dialog">
        <div className="svc-dialog-head">
          <h2 id={titleId}>{isNew ? C.newTitle : C.editTitle(base.name)}</h2>
          <button type="button" className="adm-btn adm-btn--text" onClick={onClose}>
            {C.close}
          </button>
        </div>
        <form
          className="svc-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
        >
          {conflict ? (
            <div className="svc-conflict" role="alert">
              <span>{C.conflict}</span>
              <button type="button" className="adm-btn" onClick={reload}>
                {C.reload}
              </button>
            </div>
          ) : null}
          {problem ? (
            <p className="adm-error svc-problem" role="alert">
              {problem}
            </p>
          ) : null}

          <fieldset className="svc-fs">
            <legend>{C.about}</legend>
            <div className="adm-field">
              <label className="adm-label" htmlFor={id('name')}>
                {C.name}
              </label>
              <input id={id('name')} className="adm-input" value={form.name} maxLength={60} aria-invalid={invalid('name')} aria-describedby={describedBy('name')} onChange={(e) => set({ name: e.target.value })} data-autofocus />
              {errorLine('name')}
            </div>
            {isConsultation ? null : (
              <div className="adm-field">
                <label className="adm-label" htmlFor={id('group')}>
                  {C.group}
                </label>
                <select id={id('group')} className="adm-select" value={form.group} aria-invalid={invalid('group')} aria-describedby={describedBy('group')} onChange={(e) => set({ group: e.target.value })}>
                  {form.group === '' ? <option value="">{C.chooseGroup}</option> : null}
                  {GROUPS.map((g) => (
                    <option key={g.key} value={g.key}>
                      {g.name}
                    </option>
                  ))}
                </select>
                {errorLine('group')}
              </div>
            )}
            <div className="adm-field">
              <label className="adm-label" htmlFor={id('description')}>
                {C.description}
              </label>
              <textarea id={id('description')} className="adm-textarea" value={form.description} maxLength={500} onChange={(e) => set({ description: e.target.value })} />
            </div>
          </fieldset>

          <fieldset className="svc-fs">
            <legend>{C.price}</legend>
            {(isConsultation ? ['from', 'fixed'] : ['from', 'fixed', 'consultation']).map((type) => (
              <label key={type} className="adm-choice">
                <input type="radio" name={id('priceType')} value={type} checked={form.priceType === type} onChange={() => set({ priceType: type })} />
                {C.priceTypes[type]}
              </label>
            ))}
            {form.priceType === 'consultation' ? null : (
              <div className="adm-field">
                <label className="adm-label" htmlFor={id('priceCents')}>
                  {C.amount}
                </label>
                <input id={id('priceCents')} className="adm-input svc-amount" inputMode="numeric" value={form.amount} aria-invalid={invalid('priceCents')} aria-describedby={describedBy('priceCents')} onChange={(e) => set({ amount: e.target.value })} />
                {errorLine('priceCents')}
              </div>
            )}
          </fieldset>

          <fieldset className="svc-fs">
            <legend>{C.time}</legend>
            <div className="svc-two">
              <div className="adm-field">
                <label className="adm-label" htmlFor={id('durationMinutes')}>
                  {C.held}
                </label>
                <select
                  id={id('durationMinutes')}
                  className="adm-select"
                  value={form.held}
                  aria-invalid={invalid('durationMinutes')}
                  aria-describedby={describedBy('durationMinutes')}
                  onChange={(e) => {
                    const held = Number(e.target.value)
                    set({ held, shortest: form.shortest !== '' && form.shortest > held ? '' : form.shortest })
                  }}
                >
                  {heldOptions(form.held).map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                {errorLine('durationMinutes')}
              </div>
              {isConsultation ? null : (
                <div className="adm-field">
                  <label className="adm-label" htmlFor={id('shortestMinutes')}>
                    {C.shortest}
                  </label>
                  <select id={id('shortestMinutes')} className="adm-select" value={form.shortest} aria-invalid={invalid('shortestMinutes')} aria-describedby={describedBy('shortestMinutes')} onChange={(e) => set({ shortest: e.target.value === '' ? '' : Number(e.target.value) })}>
                    {shortestOptions(form.held, form.shortest).map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  {errorLine('shortestMinutes')}
                </div>
              )}
              <div className="adm-field">
                <label className="adm-label" htmlFor={id('bufferAfterMinutes')}>
                  {C.gap}
                </label>
                <select id={id('bufferAfterMinutes')} className="adm-select" value={form.gap} aria-invalid={invalid('bufferAfterMinutes')} aria-describedby={describedBy('bufferAfterMinutes')} onChange={(e) => set({ gap: Number(e.target.value) })}>
                  {gapOptions(form.gap).map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                {errorLine('bufferAfterMinutes')}
              </div>
            </div>
          </fieldset>

          {isConsultation ? null : (
            <>
              <fieldset className="svc-fs">
                <legend>{C.booking}</legend>
                {['none', 'recommended', 'required'].map((level) => (
                  <label key={level} className="adm-choice">
                    <input type="radio" name={id('level')} value={level} checked={form.consultation === level} onChange={() => set({ consultation: level })} />
                    {C.levels[level]}
                  </label>
                ))}
              </fieldset>
              <fieldset className="svc-fs" aria-describedby={id('questions-hint')}>
                <legend>{C.questions}</legend>
                <p id={id('questions-hint')} className="svc-hint">
                  {C.questionsHint}
                </p>
                {['length', 'thickness', 'bundles'].map((q) => (
                  <label key={q} className="adm-choice">
                    <input
                      type="checkbox"
                      checked={form.questions.includes(q)}
                      onChange={(e) => set({ questions: e.target.checked ? [...form.questions, q] : form.questions.filter((x) => x !== q) })}
                    />
                    {C.questionNames[q]}
                  </label>
                ))}
              </fieldset>
            </>
          )}

          <div className="adm-field">
            <label className="adm-label" htmlFor={id('extrasNote')}>
              {C.extras}
            </label>
            <input id={id('extrasNote')} className="adm-input" value={form.extrasNote} maxLength={120} aria-invalid={invalid('extrasNote')} aria-describedby={describedBy('extrasNote', true)} onChange={(e) => set({ extrasNote: e.target.value })} />
            <p id={id('extrasNote-hint')} className="svc-hint">
              {C.extrasHint}
            </p>
            {errorLine('extrasNote')}
          </div>

          {isConsultation || isArchived ? null : (
            <label className="adm-switch">
              <input type="checkbox" checked={form.active} onChange={(e) => set({ active: e.target.checked })} />
              {C.shown}
            </label>
          )}

          {isNew || isConsultation ? null : confirm ? (
            <div className="svc-confirm" role="group" aria-labelledby={id('confirm')}>
              <p id={id('confirm')} className="adm-text">
                {confirm === 'archive' ? C.confirmArchive(base.name) : C.confirmDelete(base.name)}
              </p>
              <div className="adm-row-acts">
                <button
                  type="button"
                  className="adm-btn adm-btn--danger"
                  disabled={busy}
                  aria-busy={archive.isPending || remove.isPending || undefined}
                  onClick={() => (confirm === 'archive' ? act(archive, C.archivedMsg(base.name)) : act(remove, C.deleted(base.name)))}
                >
                  {confirm === 'archive' ? C.yesArchive : C.yesDelete}
                </button>
                <button type="button" className="adm-btn" onClick={() => setConfirm(null)}>
                  {C.keep}
                </button>
              </div>
            </div>
          ) : (
            <div className="adm-row-acts svc-danger-zone">
              {isArchived ? (
                <>
                  <button type="button" className="adm-btn" disabled={busy} aria-busy={restore.isPending || undefined} onClick={() => act(restore, C.restored(base.name))}>
                    {C.restore}
                  </button>
                  <button type="button" className="adm-btn" onClick={() => setConfirm('delete')}>
                    {C.delete}
                  </button>
                </>
              ) : (
                <button type="button" className="adm-btn" onClick={() => setConfirm('archive')}>
                  {C.archive}
                </button>
              )}
            </div>
          )}
          {/* Enter in a field submits; the visible Save sits in the pinned footer */}
          <button type="submit" hidden tabIndex={-1} aria-hidden="true" />
        </form>
        <div className="svc-dialog-foot">
          {isNew ? null : <p className="svc-hint">{C.keepsLine}</p>}
          <div className="svc-dialog-acts">
            <button type="button" className="adm-btn adm-btn--primary" disabled={busy} aria-busy={create.isPending || update.isPending || undefined} onClick={save}>
              {C.save}
            </button>
            <button type="button" className="adm-btn" onClick={onClose}>
              {C.cancel}
            </button>
          </div>
        </div>
      </div>
    </Dialog>
  )
}
