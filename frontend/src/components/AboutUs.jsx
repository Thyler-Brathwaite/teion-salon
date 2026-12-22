import { Fragment } from 'react'
import '../css/AboutUs.css'
import { IMAGES } from '../content/images.js'

const LEADS = [
  "At Teion's Salon, we believe your hair is more than just a style: it's an expression of who you are. Our salon provides professional hair and beauty services designed to help you look and feel your best.",
  'From fresh new looks and hair transformations to everyday maintenance, we take pride in creating styles that make you feel confident and beautiful.',
]

// Each word is its own box so it can fill with ink as it passes up the screen (direction B, OD-32; AboutUs.css).
// The text, with its spaces, reads exactly as the copy.
function inkWords(text) {
  return text.split(' ').map((word, i) => (
    <Fragment key={i}>
      {i > 0 ? ' ' : null}
      <span className="ink-word">{word}</span>
    </Fragment>
  ))
}

export default function AboutUs() {
  return (
    <section id="about" data-field="gold" className="about">
      <div className="about-grid">
        <div>
          <h2 className="cond about-word">
            Confidence &amp;{' '}
            <span className="visually-hidden">Style.</span>
          </h2>
          {LEADS.map((text) => (
            <p key={text} className="about-lead">{inkWords(text)}</p>
          ))}
          <p className="cond about-word about-end" aria-hidden="true">
            <span className="about-mask"><span>Style.</span></span>
          </p>
        </div>
        <img className="about-img" src={IMAGES.about.src} alt={IMAGES.about.alt} width={IMAGES.about.width} height={IMAGES.about.height} loading="lazy" />
      </div>
    </section>
  )
}
