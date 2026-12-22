// Known issues (2026-12-07): the booking bar's summary breaks only between its parts (FE-BAR-01)
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import ActionBar, { keepPartsWhole } from '../../src/features/booking/ActionBar.jsx'

const NB = ' '

describe('ActionBar (FE-BAR-01)', () => {
  it('joins each part of the summary with non-breaking spaces; only " · " and " – " can break', () => {
    expect(keepPartsWhole('Sat 21 Nov · 11:30 AM')).toBe(`Sat${NB}21${NB}Nov · 11:30${NB}AM`)
    expect(keepPartsWhole('11:30 AM – 2:30 PM')).toBe(`11:30${NB}AM – 2:30${NB}PM`)
    expect(keepPartsWhole('9 AM')).toBe(`9${NB}AM`)
  })

  it('shows the summary as one text, found by its ordinary words', () => {
    render(<ActionBar summary="Sat 21 Nov · 11:30 AM" sub="Hair Makeovers · TTD 800" action={{ label: 'Book', onClick: () => {} }} />)
    const when = screen.getByText('Sat 21 Nov · 11:30 AM')
    expect(when.textContent).toBe(`Sat${NB}21${NB}Nov · 11:30${NB}AM`)
    expect(screen.getByText('Hair Makeovers · TTD 800')).toBeInTheDocument()
  })
})
