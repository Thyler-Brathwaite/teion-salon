import { useState } from 'react'
import { statusWord } from './appointmentStatus.js'

// An appointment's status (F5-D). Once it changes in place (a cancel), the pill is marked data-changed, and
// its CSS settles the new word in from a soft blur (step D, idea 16). The first status it shows is never marked.
export default function StatusPill({ status }) {
  const [first] = useState(status)
  const changed = status !== first
  return (
    <span className={`pill pill-${status}`} data-changed={changed || undefined}>
      {statusWord(status)}
    </span>
  )
}
