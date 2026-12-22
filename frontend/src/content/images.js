// Every image slot reads from here (OD-21: placeholders until the owner supplies the final set).
import hero from '../assets/hero-1.webp'
import heroPhone from '../assets/hero-2.webp'
import about from '../assets/salon-room.webp'
import owner from '../assets/the-owner.webp'
import hoursBackground from '../assets/salon-bg.webp'
import hairStyle from '../assets/hair-style-potrait.webp'
import wig from '../assets/wig-portrait.webp'
import hairDye from '../assets/hair-dye-potrait.webp'
import hairCare from '../assets/hair-care-potrait.webp'
import g1 from '../assets/portrait-hair-1.webp'
import g3 from '../assets/portrait-hair-3.webp'
import g6 from '../assets/portrait-hair-6.webp'
import g7 from '../assets/portrait-hair-7.webp'
import g8 from '../assets/portrait-hair-8.webp'
import g9 from '../assets/portrait-hair-9.webp'
import g11 from '../assets/portrait-hair-11.webp'
import g14 from '../assets/portrait-hair-14.webp'
import g15 from '../assets/portrait-hair-15.webp'
import g2 from '../assets/portrait-hair-2.webp'
import logoSmall from '../assets/logo-hero-720.webp'
import logoLarge from '../assets/logo-hero-1280.webp'
import { HERO_LOGO_SIZES } from './heroLogo.js'

export const IMAGES = {
  hero: { src: hero, alt: '' },
  heroPhone: { src: heroPhone, alt: '' }, // below 1024 px, as on the site before F2 (Ruling H)
  // the hero's name is the logo (01 §3.57): two renditions of logo.png, picked by srcset; width/height are the large one's
  // src is the small file: a browser that fetches src before choosing (WebKit) then never takes the large one
  heroLogo: { src: logoSmall, srcSet: `${logoSmall} 720w, ${logoLarge} 1280w`, sizes: HERO_LOGO_SIZES, alt: "Teion's Salon", width: 1280, height: 569 },
  about: { src: about, alt: 'Inside the salon: black mirror stations with bulb lights and grey styling chairs', width: 1254, height: 1254 },
  owner: { src: owner, alt: 'Teion Sealey, owner and hair stylist', width: 940, height: 1672 },
  hoursBackground: { src: hoursBackground, alt: '' },
  // Pricing part 1 (P1-M): one placeholder per service group until Teion's photos arrive
  serviceGroups: {
    extensions: { src: wig, alt: 'A freshly installed wig' },
    colour: { src: hairDye, alt: 'Freshly coloured hair' },
    relaxer: { src: hairStyle, alt: 'Smooth, relaxed hair' },
    keratin: { src: hairCare, alt: 'Smooth, glossy hair' },
    cutting: { src: g2, alt: 'A sleek side-parted bob' },
    pixie: { src: g8, alt: 'A short tapered cut' },
    weddings: { src: g6, alt: 'A bridal style with soft curls and a veil' },
  },
  // width/height are each file's real pixel size; focal is the object-position used when cropping.
  gallery: [
    { id: 'hair-1', src: g1, alt: 'Long glossy body waves, styled loose', width: 941, height: 1672, focal: '50% 30%' },
    { id: 'hair-3', src: g3, alt: 'High curly ponytail with a sleek top', width: 1448, height: 1086, focal: '50% 40%' },
    { id: 'hair-6', src: g6, alt: 'Bridal style with soft curls and a veil', width: 1536, height: 1024, focal: '50% 40%' },
    { id: 'hair-7', src: g7, alt: 'Sleek low bun with finger-waved sides', width: 1169, height: 1346, focal: '50% 35%' },
    { id: 'hair-8', src: g8, alt: 'Short tapered cut with honey highlights', width: 1496, height: 1051, focal: '50% 40%' },
    { id: 'hair-9', src: g9, alt: 'Honey-blonde wig with long soft waves', width: 1024, height: 1536, focal: '50% 30%' },
    { id: 'hair-11', src: g11, alt: 'Short honey-blonde layered cut, from behind', width: 1448, height: 1086, focal: '50% 40%' },
    { id: 'hair-14', src: g14, alt: 'Long jet-black body-wave install', width: 1536, height: 1024, focal: '50% 40%' },
    { id: 'hair-15', src: g15, alt: 'Copper-red voluminous curls', width: 1536, height: 1024, focal: '50% 40%' },
    { id: 'hair-2', src: g2, alt: 'Sleek side-parted bob', width: 1024, height: 1536, focal: '50% 30%' },
  ],
}
