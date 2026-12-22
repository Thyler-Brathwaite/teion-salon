import Hero from '../components/Hero.jsx'
import AboutUs from '../components/AboutUs.jsx'
import Services from '../components/Services.jsx'
import MeetTheOwner from '../components/MeetTheOwner.jsx'
import WhyChooseUs from '../components/WhyChooseUs.jsx'
import Gallery from '../components/Gallery.jsx'
import HowBookingWorks from '../components/HowBookingWorks.jsx'
import OpeningHours from '../components/OpeningHours.jsx'
import FinalBooking from '../components/FinalBooking.jsx'
import Seo from '../seo/Seo.jsx'
import { SITE } from '../seo/site.js'
import useHashScroll from '../lib/useHashScroll.js'
import '../css/motion.css'

export default function HomePage() {
  useHashScroll()
  return (
    <>
      <Seo title={SITE.title} description={SITE.description} path="/" />
      <Hero />
      <AboutUs />
      <Services />
      <MeetTheOwner />
      <WhyChooseUs />
      <Gallery />
      <HowBookingWorks />
      <OpeningHours />
      <FinalBooking />
    </>
  )
}
