// Direction B (OD-32, FE-MOTION-16): About's paragraphs are split into word spans for the ink fill; the text a
// reader or a screen reader gets is exactly today's copy.
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import AboutUs from '../../src/components/AboutUs.jsx'

const COPY = [
  "At Teion's Salon, we believe your hair is more than just a style: it's an expression of who you are. Our salon provides professional hair and beauty services designed to help you look and feel your best.",
  'From fresh new looks and hair transformations to everyday maintenance, we take pride in creating styles that make you feel confident and beautiful.',
]

describe("About's ink fill (FE-MOTION-16)", () => {
  it('keeps each paragraph\'s exact text, one ink-word span per word', () => {
    const { container } = render(<AboutUs />)
    const leads = [...container.querySelectorAll('.about-lead')]
    expect(leads.map((p) => p.textContent)).toEqual(COPY)
    leads.forEach((p, i) => {
      const words = [...p.querySelectorAll('.ink-word')]
      expect(words.map((w) => w.textContent)).toEqual(COPY[i].split(' '))
    })
  })

  it('"Style." no longer waits to be seen', () => {
    const { container } = render(<AboutUs />)
    expect(container.querySelector('[data-moment]')).toBeNull()
  })
})
