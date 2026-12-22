import '../css/WhyChooseUs.css'

const REASONS = [
  ['01', 'Professional service', 'Personalized attention and professional beauty services tailored to you.'],
  ['02', 'Your style, your way', 'We work with you to create a look that fits your personality and preferences.'],
  ['03', 'Hair & beauty', "From hair care and styling to wigs, colour, and makeup, we've got you covered."],
  ['04', 'A trusted experience', 'Our goal is for every client to leave feeling confident, refreshed, and ready for their next look.'],
]

export default function WhyChooseUs() {
  return (
    <section id="why" data-field="bone" className="why">
      <div className="why-inner">
        <p className="why-kicker">Why choose us</p>
        <h2 className="cond why-title">{"Why Teion's?"}</h2>
        <div className="why-cols">
          {REASONS.map(([number, title, line], index) => (
            <div className="why-col" key={number} style={{ '--i': index }}>
              <div className="cond why-num" aria-hidden="true">{number}</div>
              <div className="why-bar" />
              <h3 className="cond why-h3">{title}</h3>
              <p className="why-line">{line}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
