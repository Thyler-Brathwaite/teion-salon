import { useState } from 'react'
import Field from '../../ui/Field.jsx'
import { COPY } from './accountCopy.js'

// The Past tab's date filter (F5-F): a disclosure at every width, two native date inputs and Show.
// A start after the end is stopped here; the server's own refusals arrive as `serverErrors`.
export default function PastFilter({ from, to, serverErrors = {}, onApply }) {
  const [draft, setDraft] = useState({ from: from ?? '', to: to ?? '' })
  const [error, setError] = useState(null)

  const submit = (event) => {
    event.preventDefault()
    if (draft.from && draft.to && draft.from > draft.to) {
      setError(COPY.fromAfterTo)
      return
    }
    setError(null)
    onApply({ from: draft.from || null, to: draft.to || null })
  }

  const clear = () => {
    setDraft({ from: '', to: '' })
    setError(null)
    onApply({ from: null, to: null })
  }

  return (
    <details className="past-filter" open={Boolean(from || to) || undefined}>
      <summary className="past-filter-summary">{COPY.filter}</summary>
      <form className="past-filter-form" onSubmit={submit} noValidate>
        <div className="past-filter-fields">
          <Field id="past-from" label={COPY.from} error={serverErrors.from}>
            <input className="input" type="date" value={draft.from} onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))} />
          </Field>
          <Field id="past-to" label={COPY.to} error={error ?? serverErrors.to}>
            <input className="input" type="date" value={draft.to} onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))} />
          </Field>
        </div>
        <div className="past-filter-actions">
          <button type="submit" className="app-button">
            {COPY.show}
          </button>
          {from || to ? (
            <button type="button" className="app-button app-button-outline" onClick={clear}>
              {COPY.clear}
            </button>
          ) : null}
        </div>
      </form>
    </details>
  )
}
