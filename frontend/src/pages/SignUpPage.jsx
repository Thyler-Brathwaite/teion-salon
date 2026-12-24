import { useSearchParams } from 'react-router-dom'
import { SignUpForm } from '../auth/session.jsx'
import Seo from '../seo/Seo.jsx'
import PageTitle from '../layout/PageTitle.jsx'
import { redirectFrom } from '../lib/joinCode.js'
import { safeRedirect } from '../lib/safeRedirect.js'

export default function SignUpPage() {
  const [params] = useSearchParams()
  const redirectUrl = safeRedirect(redirectFrom(params))
  return (
    <section className="app-page auth-page" data-field="bone">
      <Seo noindex />
      <PageTitle>Create your account</PageTitle>
      <p className="app-text">
        {redirectUrl.startsWith('/join/')
          ? 'After you sign up, tell us your name and number, then you can book.'
          : "New here? After you sign up, you'll tell us a little about you so Teion can approve your first booking."}
      </p>
      <SignUpForm redirectUrl={redirectUrl} />
    </section>
  )
}
