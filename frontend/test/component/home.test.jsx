import { fireEvent, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderApp } from '../support/renderApp.jsx'
import { elementsWithBadClickHandler } from '../support/clickHandlers.js'
import { HERO_LOGO_SIZES } from '../../src/content/heroLogo.js'

// Headings that exist after each F2 task. Later tasks append theirs here (Ruling C).
const H2_TITLES = [
  'Confidence & Style.', // Task 4; "Style." is visually hidden inside the h2 (the visible one is aria-hidden)
  'Our Featured Services', // Task 5
  'Meet Teion', // Task 4
  "We're here when you need us", // Task 6
  'Our Work', // Task 7
  "Why Teion's?", // Task 8
  'How booking works', // Task 8
  'Ready for your next look?', // Task 8
]

const HERO_LEAD = "Discover beautiful styles and professional hair care tailored just for you at Teion's Salon."
const ABOUT_1 =
  "At Teion's Salon, we believe your hair is more than just a style: it's an expression of who you are. Our salon provides professional hair and beauty services designed to help you look and feel your best."
const ABOUT_2 =
  'From fresh new looks and hair transformations to everyday maintenance, we take pride in creating styles that make you feel confident and beautiful.'
const OWNER_STORY =
  'With a passion for hair, beauty, and helping clients feel confident, Teion has created a salon where every client can feel welcomed and leave feeling their best.'

async function renderHome() {
  renderApp('/')
  return screen.findByRole('heading', { level: 1, name: "Teion's Salon" })
}

describe('landing: hero, about and Meet Teion', () => {
  it('FE-SEO-06: exactly one h1, and the section titles are h2s', async () => {
    await renderHome()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    for (const name of H2_TITLES) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument()
    }
  })

  it('FE-HOME-09: no "Tieon" anywhere in the text or the image alts', async () => {
    await renderHome()
    expect(document.body.textContent).not.toMatch(/tieon/i)
    for (const img of document.querySelectorAll('img[alt]')) expect(img.getAttribute('alt')).not.toMatch(/tieon/i)
  })

  // The hero's name is Teion's logo (01 §3.57): one image in the h1, which still reads "Teion's Salon"
  it('FE-HERO-01: the h1 holds the logo image, sharp and preloaded', async () => {
    const h1 = await renderHome()
    const imgs = h1.querySelectorAll('img')
    expect(imgs).toHaveLength(1)
    const img = imgs[0]
    expect(img).toHaveAttribute('alt', "Teion's Salon")
    expect(img.getAttribute('srcset')).toMatch(/720w, .*1280w$/)
    expect(img).toHaveAttribute('sizes', HERO_LOGO_SIZES)
    expect(img).toHaveAttribute('width', '1280')
    expect(img).toHaveAttribute('height', '569')
    // default priority: the photo is the page's largest paint and wins the connection (final review, 2026-12-11)
    expect(img).not.toHaveAttribute('fetchpriority')
    expect(img).not.toHaveAttribute('loading')
    // the fallback src is the small file, so no browser fetches the large one before choosing (WebKit did)
    expect(img.getAttribute('src')).toMatch(/logo-hero-720/)
    expect(h1.closest('section').querySelector('.hero-word')).toBeNull()
  })

  it('FE-HERO-05e: the shine appears only once the logo has loaded, hidden from screen readers', async () => {
    const h1 = await renderHome()
    const img = h1.querySelector('img')
    expect(h1.querySelector('.hero-shine')).toBeNull()
    // the logo rises once it is in, not on a fixed clock, so a slow logo doesn't pop in after its rise
    expect(h1.querySelector('.hero-mark')).not.toHaveAttribute('data-loaded')
    fireEvent.load(img)
    expect(h1.querySelector('.hero-mark')).toHaveAttribute('data-loaded')
    const shine = h1.querySelector('.hero-shine')
    expect(shine).not.toBeNull()
    expect(shine).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByRole('heading', { level: 1, name: "Teion's Salon" })).toBe(h1)
  })

  it('renders the existing copy word for word, with the buttons and landmarks', async () => {
    const h1 = await renderHome()
    const hero = h1.closest('section')
    expect(hero).toHaveAttribute('id', 'top')
    expect(hero).toHaveAttribute('data-field', 'black')
    // the tagline's three phrases are separate spans for the hero's sequence (Task 11); the text is unchanged
    expect(hero.querySelector('.hero-tagline')).toHaveTextContent(/^Your Hair\. Your Style\. Your Confidence\.$/)
    expect(within(hero).getByText(HERO_LEAD)).toBeInTheDocument()
    expect(within(hero).getByRole('link', { name: 'Book an appointment' })).toHaveAttribute('href', '/book')
    expect(within(hero).getByRole('link', { name: 'Services' })).toHaveAttribute('href', '/#services')

    const about = screen.getByRole('heading', { level: 2, name: 'Confidence & Style.' }).closest('section')
    expect(about).toHaveAttribute('id', 'about')
    expect(about).toHaveAttribute('data-field', 'gold')
    // the paragraphs are built from word spans for the ink fill (direction B), so match each whole paragraph
    const paragraph = (text) => (_, el) => el?.tagName === 'P' && el.textContent === text
    expect(within(about).getByText(paragraph(ABOUT_1))).toBeInTheDocument()
    expect(within(about).getByText(paragraph(ABOUT_2))).toBeInTheDocument()
    const closing = about.querySelector('.about-end')
    expect(closing).toHaveAttribute('aria-hidden', 'true')
    expect(within(about).getByRole('img', { name: 'Teion and a client with long natural curls, standing back to back' })).toBeInTheDocument()

    const owner = screen.getByRole('heading', { level: 2, name: 'Meet Teion' }).closest('section')
    expect(owner).toHaveAttribute('id', 'owner')
    expect(owner).toHaveAttribute('data-field', 'black')
    expect(within(owner).getByText("The person behind Teion's Salon")).toBeInTheDocument()
    expect(within(owner).getByText(OWNER_STORY)).toBeInTheDocument()
    expect(owner.querySelector('br')).toBeNull()
    expect(within(owner).getByText('TEION SEALEY | BEAUTY CONSULTANT | HAIR STYLIST')).toBeInTheDocument()
    expect(within(owner).getByRole('img', { name: 'Teion Sealey, owner and hair stylist, holding his scissors' })).toBeInTheDocument()
    expect(within(owner).getByRole('link', { name: 'Book with Teion' })).toHaveAttribute('href', '/book')
  })
})

const WHY = [
  ['01', 'Professional service', 'Personalized attention and professional beauty services tailored to you.'],
  ['02', 'Your style, your way', 'We work with you to create a look that fits your personality and preferences.'],
  ['03', 'Hair & beauty', "From hair care and styling to wigs, colour, and makeup, we've got you covered."],
  ['04', 'A trusted experience', 'Our goal is for every client to leave feeling confident, refreshed, and ready for their next look.'],
]
const FINAL_SUB =
  "Whether you're refreshing your style or getting ready for something special, we're here to help you look and feel your best."

describe('landing: why, how booking works and final booking', () => {
  it('FE-HOME-13: section order, landmarks and the copy', async () => {
    await renderHome()
    const main = screen.getByRole('main')
    const ids = [...main.querySelectorAll(':scope > div > section, :scope > section, :scope section[id]')].map((s) => s.id)
    expect([...new Set(ids)]).toEqual(['top', 'about', 'services', 'owner', 'why', 'gallery', 'how-booking-works', 'contact', 'final'])
    const banner = screen.getByRole('banner')
    const footer = screen.getByRole('contentinfo')
    expect(banner.compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(main.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    const why = screen.getByRole('heading', { level: 2, name: "Why Teion's?" }).closest('section')
    expect(why).toHaveAttribute('id', 'why')
    expect(why).toHaveAttribute('data-field', 'bone')
    expect(within(why).getByText('Why choose us')).toBeInTheDocument()
    for (const [num, title, line] of WHY) {
      const numeral = within(why).getByText(num)
      expect(numeral).toHaveAttribute('aria-hidden', 'true')
      expect(within(why).getByRole('heading', { level: 3, name: title })).toBeInTheDocument()
      expect(within(why).getByText(line)).toBeInTheDocument()
    }

    const final = screen.getByRole('heading', { level: 2, name: 'Ready for your next look?' }).closest('section')
    expect(final).toHaveAttribute('id', 'final')
    expect(final).toHaveAttribute('data-field', 'gold')
    expect(within(final).getByText(FINAL_SUB)).toBeInTheDocument()
    expect(within(final).getByRole('link', { name: 'Book your appointment' })).toHaveAttribute('href', '/book')
    expect(main.querySelector('br')).toBeNull()
  })

  it('FE-HOME-13: How booking works has three steps, three rules and the two buttons', async () => {
    await renderHome()
    const how = screen.getByRole('heading', { level: 2, name: 'How booking works' }).closest('section')
    expect(how).toHaveAttribute('id', 'how-booking-works')
    expect(how).toHaveAttribute('data-field', 'gold')
    expect(within(how).getAllByRole('listitem')).toHaveLength(3)
    expect(within(how).getByRole('heading', { level: 3, name: /Create your account/ })).toBeInTheDocument()
    expect(within(how).getByRole('heading', { level: 3, name: /Teion approves new clients/ })).toBeInTheDocument()
    expect(within(how).getByRole('heading', { level: 3, name: /Choose your service, day and time/ })).toBeInTheDocument()
    for (const name of ['Changed your mind?', 'Fully booked?', 'Payment']) {
      expect(within(how).getByRole('heading', { level: 3, name })).toBeInTheDocument()
    }
    expect(within(how).getByRole('link', { name: '(868) 752-3174' })).toHaveAttribute('href', 'tel:+18687523174')
    expect(within(how).getByRole('link', { name: 'Book an appointment' })).toHaveAttribute('href', '/book')
    expect(within(how).getByRole('link', { name: 'Book a consultation' })).toHaveAttribute('href', '/consultation')
  })

  it('FE-HOME-13: every element with a click handler is a link or a control, never a div', async () => {
    await renderHome()
    expect(elementsWithBadClickHandler(document.body)).toEqual([])
  })
})
