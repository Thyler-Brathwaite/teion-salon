import { Link } from 'react-router-dom'
import PageTitle from '../layout/PageTitle.jsx'

export default function Forbidden() {
  return (
    <section className="app-page" data-field="bone">
      <PageTitle>No access</PageTitle>
      <p className="app-text">You don't have access to this page.</p>
      <Link className="app-link" to="/">
        Back to home
      </Link>
    </section>
  )
}
