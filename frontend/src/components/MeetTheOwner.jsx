import { useRef } from 'react'
import { Link } from 'react-router-dom'
import '../css/MeetTheOwner.css'
import { IMAGES } from '../content/images.js'
import useNearScreen from '../lib/useNearScreen.js'

export default function MeetTheOwner() {
  // the background photo waits until the section is near (F7.0, FE-PERF-03)
  const section = useRef(null)
  const near = useNearScreen(section)
  return (
    <section
      ref={section}
      id="owner"
      data-field="black"
      className="owner"
      style={near ? { '--owner-bg': `url(${IMAGES.ownerBackground.src})` } : undefined}
    >
      <div className="owner-inner">
        <div className="owner-pic">
          <img className="owner-img" src={IMAGES.owner.src} alt={IMAGES.owner.alt} width={IMAGES.owner.width} height={IMAGES.owner.height} loading="lazy" />
          <p className="owner-label">TEION SEALEY | BEAUTY CONSULTANT | HAIR STYLIST</p>
        </div>
        <div className="owner-text">
          <h2 className="cond owner-title gold-polish">Meet Teion</h2>
          <p className="owner-sub">The person behind Teion's Salon</p>
          <p className="owner-story">
            With a passion for hair, beauty, and helping clients feel confident, Teion has created a salon where every
            client can feel welcomed and leave feeling their best.
          </p>
          <Link className="btn btn-outline" to="/book">Book with Teion</Link>
        </div>
      </div>
    </section>
  )
}
