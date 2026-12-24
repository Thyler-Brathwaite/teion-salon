import { Link } from 'react-router-dom'
import '../css/ServiceCard.css'

// One service group (pricing part 1), in today's card shape: the photo band (a hover layer on fine
// pointers), the name, its line, the price line, and Book to the group in the list.
// `index` places the card in the section's stagger (ServiceCard.css).
export default function ServiceCard({ group, priceLine, index }) {
  return (
    <article className="service-card" data-field="gold" style={{ '--i': index }}>
      {group.photo && (
        <div className="service-card-photo" style={{ backgroundImage: `url(${group.photo.src})`, '--photo-pos': group.photo.focal }} role="presentation" />
      )}
      <div className="service-card-body">
        <h3 className="cond service-card-title">{group.name}</h3>
        <p className="service-card-line">{group.line}</p>
        <p className="service-card-price">{priceLine}</p>
      </div>
      <div className="service-card-foot">
        <Link className="service-card-book" to={`/book?group=${encodeURIComponent(group.key)}`} aria-label={`Book ${group.name}`}>
          Book
        </Link>
      </div>
    </article>
  )
}
