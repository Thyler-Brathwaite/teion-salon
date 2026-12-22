import PageTitle from '../../layout/PageTitle.jsx'
import ProgressBlocks from '../../ui/ProgressBlocks.jsx'
import StepBar from '../../layout/StepBar.jsx'
import '../../css/pages/AppPage.css'
import '../../css/booking/Booking.css'
import '../../css/booking/Summary.css'

// One booking screen: the step bar, the gold band (title and progress) and the bone area.
// `wide` widens the working area for the day, times and summary card.
export default function BookingScreen({ title, step, of, backTo, sub, wide = false, bar, animate = false, progress = true, children }) {
  return (
    <section className={`app-page app-screen booking${wide ? ' booking-wide' : ''}`}>
      {backTo ? <StepBar backTo={backTo} step={step} of={of} /> : null}
      <div className="app-band" data-field="gold">
        <div className="app-band-inner booking-inner">
          <PageTitle>{title}</PageTitle>
          {sub ? <div className="booking-sub">{sub}</div> : null}
          {progress ? <ProgressBlocks total={4} done={of === 2 ? step * 2 : step} animate={animate} /> : null}
        </div>
      </div>
      <div className="app-area booking-area" data-field="bone">
        <div className="app-area-inner booking-inner booking-enter">{children}</div>
      </div>
      {bar}
    </section>
  )
}
