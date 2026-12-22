// The phone's black sticky bar: the choice so far and the next action (09 §9.2, mockup #book3/#book4).
// It pads for the home indicator (FE-RSP-04). The summary (a day and time, or a time range) breaks only between its
// parts, so "11:30" / "AM" never splits (FE-BAR-01).
const SEPARATOR = /( · | – )/
const NO_BREAK_SPACE = ' '

// Non-breaking spaces inside each part; the separators keep their ordinary spaces, the only places a line may break
export const keepPartsWhole = (text) =>
  text
    .split(SEPARATOR)
    .map((piece, i) => (i % 2 ? piece : piece.replaceAll(' ', NO_BREAK_SPACE)))
    .join('')

export default function ActionBar({ summary, sub, action }) {
  return (
    <div className="action-bar" data-field="black" role="region" aria-label="Your choice">
      <div className="action-bar-inner">
        <p className="action-bar-summary">
          <span className="action-bar-when">{keepPartsWhole(summary)}</span>
          <span className="action-bar-sub">{sub}</span>
        </p>
        <button type="button" className="app-button action-bar-button" onClick={action.onClick} disabled={action.disabled} aria-busy={action.busy || undefined}>
          {action.label}
        </button>
      </div>
    </div>
  )
}
