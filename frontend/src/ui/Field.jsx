import { Children, cloneElement } from 'react'
import '../css/ui/Field.css'

// A labelled input with its hint and error tied by aria-describedby (10 §10). Knows nothing about the API.
export default function Field({ id, label, hint, error, after, className = '', children }) {
  const hintId = hint ? `${id}-hint` : null
  const errorId = error ? `${id}-error` : null
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined
  const input = cloneElement(Children.only(children), {
    id,
    'aria-describedby': describedBy,
    'aria-invalid': error ? 'true' : undefined,
  })
  return (
    <div className={`field ${className}`.trim()}>
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      {error ? (
        <p className="field-error" id={errorId}>
          {error}
        </p>
      ) : null}
      {input}
      {hint ? (
        <p className="field-hint" id={hintId}>
          {hint}
        </p>
      ) : null}
      {after}
    </div>
  )
}
