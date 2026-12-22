import '../css/ui/Field.css'

// The list of what to fix after a failed submit. Its parent focuses it (via ref); each item focuses its field.
export default function ErrorSummary({ errors, title, ref }) {
  if (!errors.length) return null
  return (
    <div className="error-summary" role="alert" tabIndex={-1} ref={ref}>
      <p className="error-summary-title">{title}</p>
      <ul>
        {errors.map(({ id, message }) => (
          <li key={id}>
            <a
              href={`#${id}`}
              onClick={(e) => {
                e.preventDefault()
                document.getElementById(id)?.focus()
              }}
            >
              {message}
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}
