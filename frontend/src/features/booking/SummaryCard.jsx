import { useId } from 'react'
import CheckContent from './CheckContent.jsx'
import { CHECK_COPY } from './checkCopy.js'

// From 768 px the card is the Check-and-book step: its button books (F4-B, FE-RSP-05).
export default function SummaryCard({ service, startAt, client, answers, book, children }) {
  const id = useId()
  return (
    <section className="summary-card" data-field="black" aria-labelledby={id}>
      <h2 id={id} className="summary-title">
        {CHECK_COPY.cardTitle}
      </h2>
      {startAt ? (
        <CheckContent service={service} startAt={startAt} client={client} answers={answers}>
          {children}
          <button type="button" className="app-button summary-book" onClick={book.onClick} disabled={book.disabled} aria-busy={book.busy || undefined}>
            {book.label}
          </button>
        </CheckContent>
      ) : (
        <p className="app-body">{CHECK_COPY.cardEmpty}</p>
      )}
    </section>
  )
}
