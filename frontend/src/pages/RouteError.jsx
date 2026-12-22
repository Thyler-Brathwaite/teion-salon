import { Link, isRouteErrorResponse, useRouteError } from 'react-router-dom'
import { GENERIC_ERROR } from '../api/errors.js'
import Seo from '../seo/Seo.jsx'
import PageTitle from '../layout/PageTitle.jsx'
import { SITE } from '../seo/site.js'
import NotFound from './NotFound.jsx'

// The last one is Safari's: the host answers a file that is gone with the home page, which isn't a script
const STALE_MODULE = /dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|not a valid JavaScript MIME type/i

export default function RouteError() {
  const error = useRouteError()
  let body
  let seo = <Seo noindex />
  if (isRouteErrorResponse(error) && error.status === 404) {
    seo = null // NotFound marks itself noindex
    body = <NotFound />
  } else if (error instanceof Error && STALE_MODULE.test(error.message)) {
    body = (
      <section className="app-page" data-field="bone">
        <PageTitle>This page needs a refresh</PageTitle>
        <p className="app-text">The site was updated while you had it open.</p>
        <button type="button" className="app-button" onClick={() => location.reload()}>
          Reload page
        </button>
      </section>
    )
  } else {
    body = (
      <section className="app-page" data-field="bone">
        <PageTitle>Something went wrong</PageTitle>
        <p className="app-text">{GENERIC_ERROR}</p>
        <p className="app-text">
          If you were booking, call <a href={SITE.phoneHref}>{SITE.phoneDisplay}</a>.
        </p>
        <Link className="app-link" to="/">
          Back to home
        </Link>
      </section>
    )
  }
  return (
    <main id="main">
      {seo}
      {body}
    </main>
  )
}
