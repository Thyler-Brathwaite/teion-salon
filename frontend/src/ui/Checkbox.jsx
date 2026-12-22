import '../css/ui/Field.css'

// A native checkbox (24 px) on a 44 px label row, with its error tied by aria-describedby.
export default function Checkbox({ id, checked, onChange, error, children }) {
  const errorId = error ? `${id}-error` : undefined
  return (
    <div className="field">
      {error ? (
        <p className="field-error" id={errorId}>
          {error}
        </p>
      ) : null}
      <div className="check">
        <input
          type="checkbox"
          id={id}
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          aria-describedby={errorId}
          aria-invalid={error ? 'true' : undefined}
        />
        <label htmlFor={id}>{children}</label>
      </div>
    </div>
  )
}
