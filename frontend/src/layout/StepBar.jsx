import { Link } from 'react-router-dom'
import '../css/layout/StepBar.css'

// The black bar under the site header: Back on the left, the step count on the right when there is one
// (F4-A). The appointment page uses it with no step (F5-A).
export default function StepBar({ backTo, backLabel = 'Back', step, of, label = 'Booking steps' }) {
  return (
    <nav className="step-bar" data-field="black" aria-label={label}>
      <div className="step-bar-inner">
        <Link className="step-back" to={backTo}>
          <span aria-hidden="true">←</span> {backLabel}
        </Link>
        {step ? <span className="step-count">{`Step ${step} of ${of}`}</span> : null}
      </div>
    </nav>
  )
}
