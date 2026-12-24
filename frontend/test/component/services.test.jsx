import { screen, within, waitFor } from '@testing-library/react'
import { http, HttpResponse, delay } from 'msw'
import { describe, expect, it } from 'vitest'
import { renderApp } from '../support/renderApp.jsx'
import { API, server } from '../support/server.js'
import { servicesOfKind, teionServicesFixture } from '../support/fixtures/services.js'

async function renderServices() {
  renderApp('/')
  const h2 = await screen.findByRole('heading', { level: 2, name: 'Our Featured Services' })
  return h2.closest('section')
}

// Pricing part 1 (01 §3.35, §3.41): one card per group, today's shape, new content
const GROUP_CARDS = [
  ['Hair extensions', 'extensions', 'Sew-ins, closures, frontals and wigs, installed and styled.', 'From TTD 600'],
  ['Colour', 'colour', 'Root touch-ups, all-over colour, highlights, balayage and grey blending.', 'Starts with a consultation'],
  ['Relaxer', 'relaxer', 'Root touch-ups and first relaxers.', 'From TTD 420'],
  ['Keratin', 'keratin', 'Smooth, frizz-free hair that lasts.', 'From TTD 900'],
  ['Cutting', 'cutting', 'Cuts and styles for short, medium and long hair.', 'From TTD 250'],
  ['Pixie cut and relaxer', 'pixie', 'A pixie cut with a relaxer, and colour if you like.', 'From TTD 480'],
  ['Weddings', 'weddings', 'Bridal styling at the salon or at your home.', 'Starts with a consultation'],
]
const teion = () => server.use(http.get(`${API}/services`, () => HttpResponse.json(servicesOfKind('service', teionServicesFixture()))))

describe('Services (F2 Task 5, pricing part 1)', () => {
  it('★FE-HOME-15: seven group cards in order, each with its name, line and price line', async () => {
    teion()
    const section = await renderServices()
    expect(section).toHaveAttribute('id', 'services')
    expect(section).toHaveAttribute('data-field', 'black')
    const cards = await within(section).findAllByRole('article')
    expect(cards).toHaveLength(7)
    cards.forEach((card, i) => {
      const [name, key, line, price] = GROUP_CARDS[i]
      expect(within(card).getByRole('heading', { level: 3, name })).toBeInTheDocument()
      expect(within(card).getByText(line)).toBeInTheDocument()
      expect(within(card).getByText(price)).toBeInTheDocument()
      const book = within(card).getByRole('link', { name: `Book ${name}` })
      expect(book).toHaveTextContent('Book')
      expect(book).toHaveAttribute('href', `/book?group=${key}`)
      // Today's shape: the photo layer, no icon
      expect(card.querySelector('.service-card-photo')).not.toBeNull()
      expect(card.querySelector('svg')).toBeNull()
    })
    expect(within(section).getByText('Prices can go up on the day, depending on your hair. You pay at the salon.')).toBeInTheDocument()
  })

  it('FE-HOME-15d: a card photo with a focal point is aimed there; one without keeps the default', async () => {
    teion()
    const section = await renderServices()
    const cards = await within(section).findAllByRole('article')
    const photo = (i) => cards[i].querySelector('.service-card-photo')
    expect(photo(6).style.getPropertyValue('--photo-pos')).toBe('center 5%') // weddings: the bride's face, not her dress
    expect(photo(0).style.getPropertyValue('--photo-pos')).toBe('') // extensions: CSS falls back to center 30%
  })

  it('requests only kind=service', async () => {
    const seen = []
    server.use(http.get(`${API}/services`, ({ request }) => {
      seen.push(new URL(request.url).search)
      return HttpResponse.json(servicesOfKind('service', teionServicesFixture()))
    }))
    const section = await renderServices()
    await within(section).findAllByRole('article')
    expect(seen).toContain('?kind=service')
  })

  it('FE-HOME-16: services with no group (an old list) show no cards and the call line', async () => {
    const section = await renderServices()
    expect(await within(section).findByText(/Call to book:/)).toBeInTheDocument()
    expect(within(section).queryAllByRole('article')).toHaveLength(0)
  })

  it('FE-HOME-16: a group with no services has no card', async () => {
    server.use(http.get(`${API}/services`, () => HttpResponse.json({ data: teionServicesFixture().data.filter((s) => s.group !== 'pixie' && s.kind === 'service') })))
    const section = await renderServices()
    const cards = await within(section).findAllByRole('article')
    expect(cards).toHaveLength(6)
    expect(within(section).queryByRole('heading', { name: 'Pixie cut and relaxer' })).toBeNull()
  })

  it('FE-HOME-03: loading shows seven skeletons in a busy grid', async () => {
    server.use(http.get(`${API}/services`, async () => { await delay(400); return HttpResponse.json(servicesOfKind('service', teionServicesFixture())) }))
    const section = await renderServices()
    const grid = section.querySelector('[aria-busy="true"]')
    expect(grid).not.toBeNull()
    expect(grid.children).toHaveLength(7)
    for (const c of grid.children) expect(c).toHaveAttribute('aria-hidden', 'true')
    await waitFor(() => expect(within(section).getAllByRole('article')).toHaveLength(7))
  })

  it('FE-HOME-03: an error shows the call notice with a tel link', async () => {
    server.use(http.get(`${API}/services`, () => HttpResponse.json({ error: { code: 'INTERNAL' } }, { status: 500 })))
    const section = await renderServices()
    const notice = await within(section).findByText(/We couldn't load the services/, {}, { timeout: 8000 })
    expect(notice.textContent).toMatch(/Call \(868\) 752-3174 to book\./)
    expect(within(section).getByRole('link', { name: '(868) 752-3174' })).toHaveAttribute('href', 'tel:+18687523174')
  }, 12000)

  it('FE-HOME-03: an empty list shows the call line', async () => {
    server.use(http.get(`${API}/services`, () => HttpResponse.json({ data: [] })))
    const section = await renderServices()
    expect(await within(section).findByText(/Call to book:/)).toBeInTheDocument()
    expect(within(section).getByRole('link', { name: '(868) 752-3174' })).toHaveAttribute('href', 'tel:+18687523174')
  })

  it('Book a consultation links to /consultation', async () => {
    teion()
    const section = await renderServices()
    expect(within(section).getByText('Not sure what you need?')).toBeInTheDocument()
    expect(within(section).getByRole('link', { name: 'Book a consultation' })).toHaveAttribute('href', '/consultation')
  })
})
