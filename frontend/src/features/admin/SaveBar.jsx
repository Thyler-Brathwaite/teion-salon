import { SCHEDULE_COPY as C } from './scheduleCopy.js'

// Follow-up E (BE-H): Save for a long form. While there are unsaved changes it is pinned to the bottom of the
// screen (above the phone's bottom nav) with Unsaved changes and Discard; otherwise it sits in the page.
// While saving, Save shows a turning ring; after a save it shows a ✓ for 1.2 s in the page (owner's pick R).
export default function SaveBar({ dirty, saving, done = false, disabled, saveLabel, onSave, onDiscard }) {
  return (
    <div className={`schedule-actions adm-savebar${dirty ? ' adm-savebar--pinned' : ''}`}>
      {dirty ? (
        <>
          <span className="adm-small">{C.unsaved}</span>
          <button type="button" className="adm-btn adm-btn--text" onClick={onDiscard}>
            {C.discard}
          </button>
        </>
      ) : null}
      <button
        type="button"
        className="adm-btn adm-btn--primary"
        disabled={!dirty || disabled || saving}
        aria-busy={saving || undefined}
        data-done={done && !dirty ? '' : undefined}
        onClick={onSave}
      >
        {saveLabel}
      </button>
    </div>
  )
}
