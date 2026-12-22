import { readFileSync } from 'node:fs'
import { screen, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderApp } from '../support/renderApp.jsx'
import { API, server } from '../support/server.js'
import { salonFixture } from '../support/fixtures/salon.js'

// Monday 10:42 in Trinidad (UTC-4, no daylight saving).
const MON_MORNING = new Date('2026-11-02T14:42:00Z')
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

function useSalonBody(body) {
  server.use(http.get(`${API}/salon`, () => HttpResponse.json(body)))
}

async function renderHours() {
  renderApp('/')
  const h2 = await screen.findByRole('heading', { level: 2, name: "We're here when you need us" })
  return h2.closest('section')
}

beforeEach(() => { vi.setSystemTime(MON_MORNING) })
afterEach(() => { vi.useRealTimers() })

describe('Opening hours (F2 Task 6)', () => {
  it('FE-HOME-04: seven days Monday to Sunday from the API, today marked, status in Trinidad time', async () => {
    const section = await renderHours()
    expect(section).toHaveAttribute('id', 'contact')
    expect(section).toHaveAttribute('data-field', 'black')
    expect(within(section).getByText('Plan your next visit')).toBeInTheDocument()
    expect(await within(section).findByText('Open now · until 5 PM (Trinidad time)')).toBeInTheDocument()
    const rows = within(within(section).getByRole('list', { name: 'Opening hours' })).getAllByRole('listitem')
    expect(rows).toHaveLength(7)
    rows.forEach((row, i) => {
      expect(within(row).getByText(DAYS[i])).toBeInTheDocument()
      const closed = DAYS[i] === 'Tuesday' || DAYS[i] === 'Sunday'
      expect(row).toHaveTextContent(closed ? 'Closed' : '9 AM – 5 PM')
    })
    expect(rows[0]).toHaveAttribute('aria-current', 'date')
    expect(rows[0]).toHaveTextContent('Today')
    expect(rows.filter((r) => r.hasAttribute('aria-current'))).toHaveLength(1)
    expect(section.querySelector('br')).toBeNull()
  })

  it('lists upcoming closures by their public label and never the private reason', async () => {
    useSalonBody(salonFixture({
      closures: [{ startAt: '2026-11-04T04:00:00Z', endAt: '2026-11-05T04:00:00Z', publicLabel: 'Staff training', reason: 'dentist' }],
    }))
    const section = await renderHours()
    expect(await within(section).findByText(/Staff training/)).toHaveTextContent('Wed 4 Nov: Staff training')
    expect(document.body.textContent).not.toMatch(/dentist/)
  })

  it('a closure with no label reads "Closed"', async () => {
    useSalonBody(salonFixture({ closures: [{ startAt: '2026-11-04T04:00:00Z', endAt: '2026-11-05T04:00:00Z', publicLabel: '' }] }))
    const section = await renderHours()
    expect(await within(section).findByText('Wed 4 Nov: Closed')).toBeInTheDocument()
  })

  it('FE-HOME-05: open-now stays right across midnight; a multi-day closure shows its range; a long label wraps', async () => {
    // Closed from Mon 10:00 to Wed 04:00 Trinidad time (spans midnight twice).
    const long = 'Closed for the national holiday and a family event '.repeat(6).trim()
    useSalonBody(salonFixture({
      closures: [{ startAt: '2026-11-02T14:00:00Z', endAt: '2026-11-04T08:00:00Z', publicLabel: long }],
    }))
    const section = await renderHours()
    expect(await within(section).findByText(`Closed today · ${long}`)).toBeInTheDocument()
    const items = section.querySelectorAll('.hours-closures li')
    expect(items).toHaveLength(1)
    expect(items[0]).toHaveTextContent(/^Mon 2 Nov – Wed 4 Nov: Closed for the national holiday/)
    expect(readFileSync('src/css/OpeningHours.css', 'utf8')).toMatch(/overflow-wrap:\s*anywhere/)
  })

  it('open-now uses the salon timezone, not the device: late evening in Trinidad is the next day in UTC', async () => {
    vi.setSystemTime(new Date('2026-11-03T01:30:00Z')) // Mon 21:30 in Trinidad, Tue 01:30 UTC
    const section = await renderHours()
    expect(await within(section).findByText('Closed now · opens Wednesday at 9 AM')).toBeInTheDocument()
    const today = within(section).getAllByRole('listitem').find((r) => r.hasAttribute('aria-current'))
    expect(today).toHaveTextContent('Monday')
  })

  it('shows at most three upcoming closures, soonest first, and drops past ones', async () => {
    const day = (d, label) => ({ startAt: `2026-11-${d}T08:00:00Z`, endAt: `2026-11-${d}T20:00:00Z`, publicLabel: label })
    useSalonBody(salonFixture({
      closures: [day('20', 'D'), day('01', 'Past'), day('06', 'B'), day('09', 'C'), day('04', 'A')],
    }))
    const section = await renderHours()
    await within(section).findByText(/: A$/)
    const items = [...section.querySelectorAll('.hours-closures li')].map((li) => li.textContent)
    expect(items).toHaveLength(3)
    expect(items.map((t) => t.split(': ')[1])).toEqual(['A', 'B', 'C'])
  })

  it.each(['UTC', 'Asia/Tokyo'])('FE-HRS-PART: a part-day closure shows its hours; whole and several days do not (browser in %s)', async (zone) => {
    const previous = process.env.TZ
    process.env.TZ = zone
    try {
      useSalonBody(
        salonFixture({
          closures: [
            { startAt: '2026-11-12T04:00:00Z', endAt: '2026-11-13T04:00:00Z', publicLabel: 'Public holiday' },
            { startAt: '2026-11-14T17:00:00Z', endAt: '2026-11-14T19:00:00Z', publicLabel: '' },
            { startAt: '2026-11-19T15:00:00Z', endAt: '2026-11-19T17:00:00Z', publicLabel: 'Training' },
          ],
        }),
      )
      const section = await renderHours()
      await within(section).findByText(/Public holiday/)
      const items = [...section.querySelectorAll('.hours-closures li')].map((li) => li.textContent)
      expect(items).toEqual(['Thu 12 Nov: Public holiday', 'Sat 14 Nov, 1:00 – 3:00 PM: Closed', 'Thu 19 Nov, 11:00 AM – 1:00 PM: Training'])
    } finally {
      process.env.TZ = previous
    }
  })

  it('FE-HOME-04b: when /salon fails the static address, phone and both buttons remain', async () => {
    server.use(http.get(`${API}/salon`, () => HttpResponse.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 })))
    const section = await renderHours()
    expect(await within(section).findByText('Opening hours are unavailable right now. Call us to check.', {}, { timeout: 8000 })).toBeInTheDocument()
    expect(within(section).getByText('Goodwill Road, Enterprise, Trinidad & Tobago')).toBeInTheDocument()
    expect(within(section).getByText(/GJF6\+9HQ Enterprise/)).toBeInTheDocument()
    expect(within(section).getAllByText('(868) 752-3174').length).toBeGreaterThan(0)
    expect(within(section).getByRole('link', { name: 'Call us' })).toHaveAttribute('href', 'tel:+18687523174')
    expect(within(section).getByRole('link', { name: 'Get directions' })).toBeInTheDocument()
    expect(within(section).queryByText(/Open now|Closed now/)).toBeNull()
  }, 12000)

  it('FE-HOME-06: Call us and Get directions', async () => {
    const section = await renderHours()
    const call = within(section).getByRole('link', { name: 'Call us' })
    expect(call).toHaveAttribute('href', 'tel:+18687523174')
    const map = within(section).getByRole('link', { name: 'Get directions' })
    expect(map).toHaveAttribute('href', 'https://maps.app.goo.gl/PpqTd7K4U2S6NG2x9')
    expect(map).toHaveAttribute('target', '_blank')
    expect(map.getAttribute('rel')).toContain('noopener')
  })

  it('loading: the week is at full size with blank times and no status', async () => {
    server.use(http.get(`${API}/salon`, () => new Promise(() => {})))
    const section = await renderHours()
    const rows = within(section).getByRole('list', { name: 'Opening hours' }).querySelectorAll('li')
    expect(rows).toHaveLength(7)
    expect(section.textContent).not.toMatch(/Open now|Closed now|unavailable/)
  })
})

describe('Opening hours: the marker and the motion switch (F2 Task 11)', () => {
  it("today's row carries its place in the week, Monday first, for the marker's slide (Ruling Q)", async () => {
    vi.setSystemTime(new Date('2026-11-04T14:00:00Z')) // Wednesday 10:00 in Trinidad
    const section = await renderHours()
    await within(section).findByText('Open now · until 5 PM (Trinidad time)')
    const rows = within(within(section).getByRole('list', { name: 'Opening hours' })).getAllByRole('listitem')
    const today = rows.find((r) => r.hasAttribute('aria-current'))
    expect(today).toHaveTextContent('Wednesday')
    expect(today.style.getPropertyValue('--today-index')).toBe('2')
    for (const row of rows.filter((r) => r !== today)) expect(row.style.getPropertyValue('--today-index')).toBe('')
  })

  it('with motion off (the default matchMedia mock), no landing section is held back for a reveal', async () => {
    const section = await renderHours()
    await within(section).findByText('Open now · until 5 PM (Trinidad time)')
    expect(document.querySelectorAll('[data-reveal]')).toHaveLength(0)
  })
})

describe('Footer (F2 Task 6)', () => {
  for (const path of ['/', '/nope']) {
    it(`contentinfo on ${path} carries the plus code, hours summary, phone and Facebook`, async () => {
      renderApp(path)
      const footer = await screen.findByRole('contentinfo')
      expect(footer).toHaveAttribute('data-field', 'black')
      expect(footer).toHaveTextContent('Plus code GJF6+9HQ Enterprise')
      expect(footer).toHaveTextContent('Monday and Wednesday to Saturday, 9 AM to 5 PM')
      expect(footer).toHaveTextContent('Closed Tuesday and Sunday')
      expect(footer).toHaveTextContent("© 2026 Teion's Salon")
      expect(within(footer).getByRole('link', { name: '(868) 752-3174' })).toHaveAttribute('href', 'tel:+18687523174')
      const fb = within(footer).getByRole('link', { name: 'Facebook' })
      expect(fb).toHaveAttribute('href', 'https://www.facebook.com/p/Teions-Hair-Salon-100057228619113/')
      expect(fb).toHaveAttribute('target', '_blank')
      expect(within(footer).getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy')
      expect(within(footer).getByRole('img', { name: "Teion's Salon" })).toBeInTheDocument()
    })
  }
})
