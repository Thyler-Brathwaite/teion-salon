import { Link } from 'react-router-dom'
import PageTitle from '../../layout/PageTitle.jsx'
import { SHELL } from './adminCopy.js'

export function AdminNotFound() {
  return (
    <section className="adm-page">
      <PageTitle>{SHELL.notFound}</PageTitle>
      <p className="adm-text">{SHELL.notFoundText}</p>
      <Link to="/admin" className="adm-btn">
        {SHELL.backToToday}
      </Link>
    </section>
  )
}
