import logo from '../assets/logo.webp'
import { useSalon } from '../api/endpoints/salon.js'
import { summarizeHours } from '../lib/salonTime.js'
import { SITE } from '../seo/site.js'
import '../css/layout/SiteFooter.css'

export default function SiteFooter() {
  // The live hours once the page has them (small fixes, FE-HRS-FOOT-02); the footer never asks for them itself,
  // so pages without them (privacy, sign-in) keep the fixed text and make no call
  const { data: salon } = useSalon({ enabled: false })
  const hours = salon?.hours ? summarizeHours(salon.hours) : SITE.hoursSummary
  return (
    <footer className="site-footer" data-field="black">
      <div className="site-footer-inner">
        <div className="site-footer-grid">
          <div>
            <img className="site-footer-logo" src={logo} alt="Teion's Salon" width="135" height="60" loading="lazy" />
            <p className="cond site-footer-name">{SITE.name}</p>
            <p>{SITE.addressLine}</p>
            <p>Plus code <span className="site-footer-nowrap">{SITE.plusCode}</span></p>
          </div>
          <div>
            <p className="site-footer-head">Hours</p>
            {hours.map((line) => <p key={line}>{line}</p>)}
          </div>
          <div>
            <p className="site-footer-head">Contact</p>
            <p><a className="site-footer-link" href={SITE.phoneHref}>{SITE.phoneDisplay}</a></p>
            <p className="site-footer-links">
              <a className="site-footer-link" href={SITE.facebookUrl} target="_blank" rel="noopener">Facebook</a>
              <a className="site-footer-link" href="/privacy">Privacy</a>
            </p>
          </div>
        </div>
        <p className="site-footer-legal">© 2026 Teion's Salon</p>
      </div>
    </footer>
  )
}
