import { Link } from 'react-router-dom'
import Seo from '../seo/Seo.jsx'
import PageTitle from '../layout/PageTitle.jsx'

export default function NotFound() {
  return (
    <section className="app-page" data-field="bone">
      <Seo noindex />
      <PageTitle>Page not found</PageTitle>
      <p className="app-text">We couldn't find that page.</p>
      <Link className="app-link" to="/">
        Back to home
      </Link>
    </section>
  )
}
