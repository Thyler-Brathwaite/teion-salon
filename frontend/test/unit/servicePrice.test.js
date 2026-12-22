// Pricing part 1, Task 8 (FE-SUM-09): prices, totals, time ranges, the groups and who books what.
import { describe, it, expect } from 'vitest'
import { formatPrice, formatServicePrice, formatTotal } from '../../src/lib/price.js'
import { formatDurationRange } from '../../src/lib/salonTime.js'
import { GROUPS } from '../../src/content/serviceGroups.js'
import { accessOf, groupServices } from '../../src/features/booking/serviceAccess.js'
import { servicesFixture, teionServicesFixture } from '../support/fixtures/services.js'

const teion = () => teionServicesFixture().data
const bySlug = (slug) => teion().find((s) => s.id === `svc-${slug}`)

describe('prices (FE-SUM-09)', () => {
  it('groups thousands (P1-E)', () => {
    expect(formatPrice(150000)).toBe('TTD 1,500')
    expect(formatPrice(25000)).toBe('TTD 250')
    expect(formatPrice(12550)).toBe('TTD 125.50')
  })

  it('a service price in each form', () => {
    expect(formatServicePrice(bySlug('keratin-medium'))).toBe('From TTD 1,500')
    expect(formatServicePrice(bySlug('balayage'))).toBe('Price at consultation')
    expect(formatServicePrice(bySlug('consultation'))).toBe('TTD 150')
    // An old service, no priceType
    expect(formatServicePrice(servicesFixture().data[0])).toBe('TTD 250')
  })

  it('a total of several services', () => {
    expect(formatTotal([bySlug('sew-in-leave-out'), bySlug('colour-short')])).toBe('From TTD 1,120')
    expect(formatTotal([bySlug('sew-in-leave-out'), bySlug('balayage')])).toBe('From TTD 700 · + price at consultation')
    expect(formatTotal([bySlug('balayage')])).toBe('Price at consultation')
    expect(formatTotal([bySlug('consultation')])).toBe('TTD 150')
  })
})

describe('time ranges (P1-D)', () => {
  it.each([
    [120, 180, '2–3 hours'],
    [45, 90, '45 minutes to 1 hour 30 minutes'],
    [null, 150, '2 hours 30 minutes'],
    [20, 20, '20 minutes'],
    [60, 120, '1–2 hours'],
  ])('%s to %s → %s', (shortest, longest, text) => expect(formatDurationRange(shortest, longest)).toBe(text))
})

describe('groups and access', () => {
  it('seven groups in order', () => {
    expect(GROUPS.map((g) => g.key)).toEqual(['extensions', 'colour', 'relaxer', 'keratin', 'cutting', 'pixie', 'weddings'])
    expect(GROUPS.every((g) => g.name && g.line && g.photo?.src)).toBe(true)
  })

  it("groupServices gives Teion's list as the seven groups, without the consultation", () => {
    const groups = groupServices(teion())
    expect(groups.map((g) => g.key)).toEqual(['extensions', 'colour', 'relaxer', 'keratin', 'cutting', 'pixie', 'weddings'])
    expect(groups.filter((g) => g.consultOnly).map((g) => g.key)).toEqual(['colour', 'weddings'])
    expect(groups.find((g) => g.key === 'relaxer')).toMatchObject({ name: 'Relaxer', from: 42000 })
    expect(groups.find((g) => g.key === 'extensions').from).toBe(60000)
    expect(groups.flatMap((g) => g.services).some((s) => s.kind === 'consultation')).toBe(false)
  })

  it('an old list is one "Other services" group', () => {
    const groups = groupServices(servicesFixture().data)
    expect(groups).toHaveLength(1)
    expect(groups[0]).toMatchObject({ key: 'other', name: 'Other services', consultOnly: false })
    expect(groups[0].services).toHaveLength(6)
  })

  it('accessOf', () => {
    for (const slug of ['roots-touch-up', 'virgin-relaxer', 'wedding-home']) expect(accessOf(bySlug(slug))).toBe('consult')
    for (const slug of ['relaxer-root-touch-up', 'sew-in-leave-out', 'consultation']) expect(accessOf(bySlug(slug))).toBe('open')
    expect(accessOf(servicesFixture().data[0])).toBe('open')
  })
})
