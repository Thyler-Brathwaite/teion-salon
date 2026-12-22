import { useId, useState } from 'react'
import { useBookingSettings, useSaveBookingSettings } from '../../api/endpoints/admin.js'
import { messageFor } from '../../api/errors.js'
import { fieldErrorsFrom } from '../../api/fieldErrors.js'
import { formatDuration } from '../../lib/salonTime.js'
import { SCHEDULE_COPY as C, SETTINGS_COPY as S } from './scheduleCopy.js'
import SaveBar from './SaveBar.jsx'
import { useJustDone } from '../../lib/useJustDone.js'

const range = (from, to, step = 1) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step)
const minutesWords = (m) => (m === 0 ? S.none : formatDuration(m))
const hoursWords = (h) => minutesWords(h * 60)
const HOURS = [0, 6, 12, 24, 36, 48, 72, 96, 120, 168]

// The settings as one flat form, in the server's units (minutes, hours, months), F7C1-G's order. The limits
// are the server's (B6B-G); a stored value not on a list joins it, so nothing is ever shown wrongly.
const SELECTS = {
  minNoticeMinutes: { options: [0, 1, 2, 3, 4, 6, 8, 12, 18, 24, 36, 48, 72, 168].map((h) => h * 60), words: minutesWords },
  defaultBufferMinutes: { options: range(0, 120, 15), words: minutesWords },
  horizonMonths: { options: range(1, 12), words: (n) => S.months(n) },
  maxUpcomingPerClient: { options: range(1, 10), words: String },
  afterBookingHours: { options: HOURS, words: hoursWords },
  beforeAppointmentHours: { options: HOURS, words: hoursWords },
  standbyRemoveBeforeHours: { options: HOURS, words: hoursWords },
  maxActiveStandbyPerClient: { options: range(1, 10), words: String },
  ownerHoldMinutes: { options: range(5, 60, 5), words: minutesWords },
}
const STEPS = [15, 30, 60]

const formOf = (s) => ({
  startIncrementMinutes: s.startIncrementMinutes,
  minNoticeMinutes: s.minNoticeMinutes,
  defaultBufferMinutes: s.defaultBufferMinutes,
  horizonMonths: s.horizonMonths,
  maxUpcomingPerClient: s.maxUpcomingPerClient,
  afterBookingHours: s.cancellationPolicy.afterBookingHours,
  beforeAppointmentHours: s.cancellationPolicy.beforeAppointmentHours,
  standbyRemoveBeforeHours: s.standbyRemoveBeforeHours,
  maxActiveStandbyPerClient: s.maxActiveStandbyPerClient,
  ownerHoldMinutes: s.ownerHoldMinutes,
  salonPhone: s.salonPhone,
  // An older answer without the field means on
  remindersEnabled: s.remindersEnabled !== false,
})

// Every field the server takes (never timezone or slotGranularityMinutes, both migration-only), with the version
function bodyOf(f, version) {
  const { afterBookingHours, beforeAppointmentHours, ...rest } = f
  return { ...rest, cancellationPolicy: { afterBookingHours, beforeAppointmentHours, lateBehavior: 'block' }, version }
}

function Select({ name, value, onChange, note }) {
  const id = useId()
  const { options, words } = SELECTS[name]
  const list = options.includes(value) ? options : [...options, value].sort((a, b) => a - b)
  return (
    <div className="adm-field settings-field">
      <label className="adm-label" htmlFor={id}>
        {S.label[name]}
      </label>
      <select id={id} className="adm-select" value={value} aria-describedby={`${id}-says`} onChange={(e) => onChange(Number(e.target.value))}>
        {list.map((v) => (
          <option key={v} value={v}>
            {words(v)}
          </option>
        ))}
      </select>
      <p id={`${id}-says`} className="adm-small adm-muted">
        {S.says[name]}
      </p>
      {note ? <p className="adm-notice settings-note">{note}</p> : null}
    </div>
  )
}

// Booking settings (F7C1-G, FE-ADM-39): one form; each setting with a sentence; Save sends them all with the
// version. Under Book ahead and Online cancelling, the website's fixed wording is named (F7C1-H).
export default function SettingsTab({ draft, setDraft }) {
  const phoneId = useId()
  const remindersId = useId()
  const stepName = useId()
  const query = useBookingSettings()
  const save = useSaveBookingSettings()
  const saveDone = useJustDone(save)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState(null)
  if (!query.data) return query.isError ? <p className="adm-error">{messageFor(query.error, 'admin')}</p> : null

  const current = formOf(query.data)
  const f = draft?.form ?? current
  const dirty = JSON.stringify(f) !== JSON.stringify(current)
  const fields = fieldErrorsFrom(error)
  const set = (key) => (value) => {
    setSaved(false)
    // The draft keeps the version it was edited from, so a refetch meanwhile can't move it (final review)
    setDraft({ form: { ...f, [key]: value }, version: draft?.version ?? query.data.version })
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
    save.mutateAsync(bodyOf(f, draft?.version ?? query.data.version)).then(() => {
      setDraft(undefined)
      setSaved(true)
    }, setError)
  }
  const select = (name, note) => <Select name={name} value={f[name]} onChange={set(name)} note={note} />

  return (
    <div className="settings">
      <section className="adm-panel adm-panel-body settings-form" aria-label={C.tabNames.settings}>
        {select('minNoticeMinutes')}
        <fieldset className="adm-field settings-field" aria-describedby={`${stepName}-says`}>
          <legend className="adm-label">{S.label.startIncrementMinutes}</legend>
          <div className="settings-steps">
            {STEPS.map((m) => (
              <label key={m} className="adm-choice">
                <input type="radio" name={stepName} checked={f.startIncrementMinutes === m} onChange={() => set('startIncrementMinutes')(m)} />
                {S.step[m]}
              </label>
            ))}
          </div>
          <p id={`${stepName}-says`} className="adm-small adm-muted">
            {S.says.startIncrementMinutes}
          </p>
        </fieldset>
        {select('defaultBufferMinutes')}
        {select('horizonMonths', S.siteSaysHorizon)}
        {select('maxUpcomingPerClient')}
        <fieldset className="adm-field settings-group">
          <legend className="adm-label">{S.cancelling}</legend>
          {select('afterBookingHours')}
          {select('beforeAppointmentHours', S.siteSaysCancel)}
          <p className="adm-small adm-muted">{S.cancellingNewOnly}</p>
        </fieldset>
        <fieldset className="adm-field settings-group">
          <legend className="adm-label">{S.standby}</legend>
          {select('standbyRemoveBeforeHours', S.siteSaysStandby)}
          {select('maxActiveStandbyPerClient')}
        </fieldset>
        {select('ownerHoldMinutes')}
        <fieldset className="adm-field settings-group">
          <legend className="adm-label">{S.reminders}</legend>
          <label className="adm-switch">
            <input type="checkbox" role="switch" checked={f.remindersEnabled} aria-describedby={`${remindersId}-says`} onChange={(e) => set('remindersEnabled')(e.target.checked)} />
            {S.remindersSwitch}
          </label>
          <p id={`${remindersId}-says`} className="adm-small adm-muted">
            {S.remindersSays}
          </p>
        </fieldset>
        <div className="adm-field settings-field">
          <label className="adm-label" htmlFor={phoneId}>
            {S.label.salonPhone}
          </label>
          <input
            id={phoneId}
            className="adm-input"
            type="tel"
            inputMode="tel"
            autoComplete="off"
            maxLength={30}
            value={f.salonPhone}
            aria-invalid={fields.salonPhone ? 'true' : undefined}
            aria-describedby={`${phoneId}-says`}
            onChange={(e) => set('salonPhone')(e.target.value)}
          />
          <p id={`${phoneId}-says`} className={fields.salonPhone ? 'adm-error' : 'adm-small adm-muted'}>
            {fields.salonPhone ? S.badPhone : S.says.salonPhone}
          </p>
        </div>
      </section>
      <SaveBar dirty={dirty} saving={save.isPending} done={saveDone} disabled={false} saveLabel={S.save} onSave={submit} onDiscard={discard} />
      {error && !fields.salonPhone ? (
        <p className="adm-error" role="alert">
          {error.code === 'VERSION_CONFLICT' ? C.changedElsewhere : error.code === 'VALIDATION_FAILED' ? S.refused : messageFor(error, 'admin')}{' '}
          {error.code === 'VERSION_CONFLICT' ? (
            <button type="button" className="adm-btn adm-btn--text" onClick={reload}>
              {C.reload}
            </button>
          ) : null}
        </p>
      ) : null}
      {saved ? (
        <p className="adm-text" role="status">
          {C.saved}
        </p>
      ) : null}
    </div>
  )
}
