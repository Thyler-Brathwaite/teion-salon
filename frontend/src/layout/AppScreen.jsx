import PageTitle from './PageTitle.jsx'
import '../css/pages/AppPage.css'

// A customer app screen (09 §7, F3-D): the one condensed title on a gold band, then the bone working area.
export default function AppScreen({ title, documentTitle, lede, children }) {
  return (
    <section className="app-page app-screen">
      <div className="app-band" data-field="gold">
        <div className="app-band-inner">
          <PageTitle title={documentTitle}>{title}</PageTitle>
          {lede ? <p className="app-lede">{lede}</p> : null}
        </div>
      </div>
      <div className="app-area" data-field="bone">
        <div className="app-area-inner">{children}</div>
      </div>
    </section>
  )
}
