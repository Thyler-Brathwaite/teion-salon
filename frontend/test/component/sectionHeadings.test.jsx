// FE-MOTION-15 (direction B, OD-32): the landing's section headings are plain text; they never rise or wait.
import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderApp } from '../support/renderApp.jsx'

const HEADINGS = [
  'Our Featured Services',
  'Meet Teion',
  "Why Teion's?",
  'Our Work',
  'How booking works',
  "We're here when you need us",
  'Ready for your next look?',
]

describe('section headings (FE-MOTION-15)', () => {
  it.each(HEADINGS)('"%s" is a plain heading with its exact name', async (name) => {
    renderApp('/')
    const h = await screen.findByRole('heading', { level: 2, name })
    expect(h).not.toHaveAttribute('data-moment')
    expect(h).not.toHaveClass('reveal-heading')
    expect(h.children).toHaveLength(0)
    expect(h.textContent).toBe(name)
  })
})
