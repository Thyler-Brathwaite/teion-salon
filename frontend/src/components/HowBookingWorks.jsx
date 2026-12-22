import { Link } from 'react-router-dom'
import '../css/HowBookingWorks.css'
import { SITE } from '../seo/site.js'

const STEPS = [
  ['1. Create your account', 'Sign up with your email and tell us a little about you.'],
  ['2. Teion approves new clients', "You'll see your status in your account. Returning clients can book any time."],
  ['3. Choose your service, day and time', 'See open times for the next three months. Your booking is confirmed straight away.'],
]

export default function HowBookingWorks() {
  return (
    <section id="how-booking-works" data-field="gold" className="how">
      <div className="how-inner">
        <h2 className="cond how-title">How booking works</h2>
        <ol className="how-steps">
          {STEPS.map(([title, line], index) => (
            <li className="how-step" key={title} style={{ '--i': index }}>
              <h3 className="cond how-h3">{title}</h3>
              <p className="how-text">{line}</p>
            </li>
          ))}
        </ol>
        <div className="how-rules">
          <div>
            <h3 className="cond how-h3">Changed your mind?</h3>
            <p className="how-text">
              Cancel online within 48 hours of booking, as long as your appointment is more than 2 days away. After
              that, call <a className="how-tel" href={SITE.phoneHref}>
                {SITE.phoneDisplay}
              </a> and we'll cancel it for you.
            </p>
          </div>
          <div>
            <h3 className="cond how-h3">Fully booked?</h3>
            <p className="how-text">Join the standby list for the day you want. If a time opens up, Teion will call you.</p>
          </div>
          <div>
            <h3 className="cond how-h3">Payment</h3>
            <p className="how-text">Payment is taken at the salon at your appointment. There's nothing to pay online.</p>
          </div>
        </div>
        <div className="how-actions">
          <Link className="btn btn-primary" to="/book">Book an appointment</Link>
          <Link className="btn btn-outline" to="/consultation">Book a consultation</Link>
        </div>
      </div>
    </section>
  )
}
