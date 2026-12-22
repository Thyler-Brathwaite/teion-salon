import { Link } from 'react-router-dom'
import '../css/FinalBooking.css'

export default function FinalBooking() {
  return (
    <section id="final" data-field="gold" className="final">
      <div className="final-box">
        <h2 className="cond final-title">Ready for your next look?</h2>
        <p className="final-sub">
          Whether you're refreshing your style or getting ready for something special, we're here to help you look and
          feel your best.
        </p>
        <Link className="btn btn-primary final-btn" to="/book">Book your appointment</Link>
      </div>
    </section>
  )
}
