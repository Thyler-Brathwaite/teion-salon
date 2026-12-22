import { Link } from 'react-router-dom'
import AppScreen from '../layout/AppScreen.jsx'
import Seo from '../seo/Seo.jsx'
import { SITE } from '../seo/site.js'

const Phone = () => <a href={SITE.phoneHref}>{SITE.phoneDisplay}</a>

// The privacy notice, 12 §4.2 word for word (F3-N). Public and indexable; not in the sitemap.
export default function PrivacyPage() {
  return (
    <>
      <Seo description={SITE.privacyDescription} path="/privacy" />
      <AppScreen title="Privacy">
        <div className="app-prose">
          <h2 className="app-section">Who we are</h2>
          <p className="app-body">
            Teion&apos;s Salon, Goodwill Road, Enterprise, Trinidad &amp; Tobago. Phone <Phone />.
          </p>

          <h2 className="app-section">What we keep</h2>
          <ul className="app-list">
            <li>your name, email address and phone number;</li>
            <li>anything you choose to tell us in notes;</li>
            <li>your appointments, cancellations and standby requests.</li>
          </ul>

          <h2 className="app-section">Why</h2>
          <ul className="app-list">
            <li>to approve new clients;</li>
            <li>to book, change and remind you of appointments;</li>
            <li>to call you about openings if you join the standby list.</li>
          </ul>
          <p className="app-body">We don&apos;t sell your details or use them for advertising.</p>

          <h2 className="app-section">Who helps us run the site</h2>
          <ul className="app-list">
            <li>Clerk (sign-in);</li>
            <li>MongoDB Atlas (our database);</li>
            <li>Resend (booking emails);</li>
            <li>Render (hosting);</li>
            <li>Upstash (protection against abuse).</li>
          </ul>
          <p className="app-body">They process data only to provide these services.</p>

          <h2 className="app-section">How long</h2>
          <ul className="app-list">
            <li>Appointment records are kept as business records.</li>
            <li>
              If you delete your account, your name and contact details are removed from them, and any upcoming
              appointments are cancelled.
            </li>
          </ul>

          <h2 className="app-section">Your choices</h2>
          <ul className="app-list">
            <li>
              update your name and phone in <Link to="/account/profile">My details</Link>;
            </li>
            <li>change your email or delete your account in your account settings;</li>
            <li>or call us.</li>
          </ul>

          <h2 className="app-section">Questions</h2>
          <p className="app-body">
            Call <Phone />.
          </p>
        </div>
      </AppScreen>
    </>
  )
}
