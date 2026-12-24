import { useSearchParams } from 'react-router-dom'
import { SignInForm } from '../auth/session.jsx'
import Seo from '../seo/Seo.jsx'
import PageTitle from '../layout/PageTitle.jsx'
import { redirectFrom } from '../lib/joinCode.js'
import { safeRedirect } from '../lib/safeRedirect.js'

export default function SignInPage() {
  const [params] = useSearchParams()
  return (
    <section className="app-page auth-page" data-field="bone">
      <Seo noindex />
      <PageTitle>Sign in</PageTitle>
      <p className="app-text">Sign in to book and manage your appointments.</p>
      {params.get('reason') === 'expired' && (
        <p className="app-notice" role="alert">
          Please sign in again to continue.
        </p>
      )}
      <SignInForm redirectUrl={safeRedirect(redirectFrom(params))} />
    </section>
  )
}
