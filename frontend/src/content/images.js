// Every image slot reads from here. Teion's own photos since 2026-12-23, replacing the OD-21 placeholders; Admin →
// Photos was scrapped (01 §3.60), so a new photo is a change to this file. Alt texts describe the hair and never
// name a client.
import hero from '../assets/hero-1.webp'
import ownerBackground from '../assets/salon-room.webp'
import about from '../assets/teion/teion-back-to-back.webp'
import owner from '../assets/teion/teion-solo.webp'
import hoursBackground from '../assets/teion/teion-styling.webp'
import blondeWaves from '../assets/teion/blonde-waves.webp'
import orangeCurls from '../assets/teion/orange-curls.webp'
import ombreBob from '../assets/teion/ombre-bob.webp'
import sleekTrio from '../assets/teion/sleek-trio.webp'
import bobTrio from '../assets/teion/bob-trio.webp'
import fingerWavesCard from '../assets/teion/finger-waves-card.webp'
import brideVeil from '../assets/teion/bride-veil.webp'
import silverCurlsBob from '../assets/teion/silver-curls-bob.webp'
import tealWaves from '../assets/teion/teal-waves.webp'
import blueBob from '../assets/teion/blue-bob.webp'
import blondeBraided from '../assets/teion/blonde-braided.webp'
import silverPixie from '../assets/teion/silver-pixie.webp'
import blondeBobBar from '../assets/teion/blonde-bob-bar.webp'
import bridalTiara from '../assets/teion/bridal-tiara.webp'
import brideLehenga from '../assets/teion/bride-lehenga.webp'
import carnivalCurls from '../assets/teion/carnival-curls.webp'
import curlsLaugh from '../assets/teion/curls-laugh.webp'
import logoSmall from '../assets/logo-hero-720.webp'
import logoLarge from '../assets/logo-hero-1280.webp'
import { HERO_LOGO_SIZES } from './heroLogo.js'

export const IMAGES = {
  hero: { src: hero, alt: '' }, // the scissors, on every screen (16 Dec pick; the phone-only photo of Ruling H is gone)
  // the hero's name is the logo (01 §3.57): two renditions of logo.png, picked by srcset; width/height are the large one's
  // src is the small file: a browser that fetches src before choosing (WebKit) then never takes the large one
  heroLogo: { src: logoSmall, srcSet: `${logoSmall} 720w, ${logoLarge} 1280w`, sizes: HERO_LOGO_SIZES, alt: "Teion's Salon", width: 1280, height: 569 },
  about: { src: about, alt: 'Teion and a client with long natural curls, standing back to back', width: 1066, height: 1600 },
  // Meet Teion's dim background: the salon room, which was the about photo before Teion's photos
  ownerBackground: { src: ownerBackground, alt: '' },
  owner: { src: owner, alt: 'Teion Sealey, owner and hair stylist, holding his scissors', width: 682, height: 1024 },
  hoursBackground: { src: hoursBackground, alt: '' },
  // One photo per service group. focal (optional) aims the card's photo (its background-position); without it the
  // card uses center 30%. Pixie and Weddings are wider photos so the phone's short band shows a whole head (round 2).
  serviceGroups: {
    extensions: { src: blondeWaves, alt: 'A long blonde install with soft waves' },
    colour: { src: orangeCurls, alt: 'Orange and pink curls' },
    relaxer: { src: ombreBob, alt: 'A sleek, straight ombre bob' },
    keratin: { src: sleekTrio, alt: 'Smooth, glossy long hair' },
    cutting: { src: bobTrio, alt: 'Three blunt bobs in blue, grey and blonde' },
    pixie: { src: fingerWavesCard, alt: 'Short blonde finger waves' },
    weddings: { src: brideVeil, alt: 'Bridal curls swept to one side under a veil', focal: 'center 5%' },
  },
  // width/height are each file's real pixel size; focal is the object-position used when cropping. The first is the
  // featured (wide) photo.
  gallery: [
    { id: 'silver-curls-bob', src: silverCurlsBob, alt: 'Short silver and black curls', width: 1600, height: 1066, focal: '50% 35%' },
    { id: 'teal-waves', src: tealWaves, alt: 'Teal waves over the shoulder', width: 1050, height: 1590, focal: '50% 30%' },
    { id: 'blue-bob', src: blueBob, alt: 'A sleek blue bob', width: 1125, height: 1402, focal: '50% 35%' },
    { id: 'blonde-braided', src: blondeBraided, alt: 'Blonde waves with a braided half-up crown', width: 1018, height: 1600, focal: '50% 25%' },
    { id: 'silver-pixie', src: silverPixie, alt: 'A silver pixie cut', width: 1125, height: 1113, focal: '50% 40%' },
    { id: 'blonde-bob-bar', src: blondeBobBar, alt: 'A side-swept blonde bob', width: 854, height: 1280, focal: '50% 25%' },
    { id: 'bridal-tiara', src: bridalTiara, alt: 'A bridal updo with a crystal tiara', width: 1093, height: 1394, focal: '50% 25%' },
    { id: 'bride-lehenga', src: brideLehenga, alt: 'A bride in a red and gold lehenga', width: 684, height: 1024, focal: '50% 30%' },
    { id: 'carnival-curls', src: carnivalCurls, alt: 'Long curls with a carnival costume', width: 1125, height: 1252, focal: '50% 40%' },
    { id: 'curls-laugh', src: curlsLaugh, alt: 'Long natural curls', width: 1038, height: 1600, focal: '50% 25%' },
  ],
}
