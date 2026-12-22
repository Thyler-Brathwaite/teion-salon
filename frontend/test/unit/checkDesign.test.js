import { readdirSync } from 'node:fs'
import { checkCss, isLegacyPath, LEGACY } from '../../scripts/check-design.mjs'

describe('checkCss', () => {
  it.each([
    ['a raw hex colour', 'a { color: #fff }', 1],
    ['a raw rgb colour', 'a { color: rgb(0 0 0) }', 1],
    ['a raw hsl colour', 'a { background: hsl(0 0% 0%) }', 1],
    ['transition: all', 'a { transition: all 200ms }', 1],
    ['hover outside a hover media query', 'a:hover { opacity: .8 }', 1],
    ['hover inside a hover media query', '@media (hover: hover) and (pointer: fine) { a:hover { opacity: .8 } }', 0],
    ['tokens and a named transition', 'a { color: var(--ink); transition: transform var(--dur-fast) var(--ease-out) }', 0],
    ['a colour inside a comment', '/* #fff in a comment */', 0],
    ['an id selector is not a colour', '#add { color: var(--ink) }', 0],
    ['a url fragment is not a colour', 'a { fill: url(#bad) }', 0],
    ['a semicolon inside a quoted url does not reset the prelude', 'a { background: url("data:image/svg+xml;utf8,<svg/>") ; a:hover { opacity: .8 } }', 1],
    ['hover: hover alone is not enough', '@media (hover: hover) { a:hover { opacity: .8 } }', 1],
  ])('%s -> %i problem(s)', (_name, css, count) => {
    expect(checkCss(css)).toHaveLength(count)
  })
})

it('LEGACY is empty: every CSS file is restyled', () => {
  const files = readdirSync('src/css').filter((f) => f.endsWith('.css'))
  const expected = []
  const restyled = ['AboutUs.css', 'FinalBooking.css', 'HowBookingWorks.css', 'WhyChooseUs.css', 'Gallery.css', 'Hero.css', 'MeetTheOwner.css', 'MobileMenu.css', 'Navbar.css', 'OpeningHours.css', 'ServiceCard.css', 'Services.css', 'motion.css'] // F2 tasks move files out of LEGACY and add their own (motion.css: Task 11)
  expect([...LEGACY].sort()).toEqual(expected.slice().sort())
  expect(files.sort()).toEqual([...expected, ...restyled].sort())
})

describe('isLegacyPath', () => {
  it('matches by path relative to src/css, not by basename', () => {
    expect(isLegacyPath('WhyChooseUs.css')).toBe(false)
    expect(isLegacyPath('layout/Navbar.css')).toBe(false)
    expect(isLegacyPath('../styles/Navbar.css')).toBe(false)
  })
})
