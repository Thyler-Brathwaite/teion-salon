// Pricing part 2, Task 5: the service form's data (P2-J).
import { describe, expect, it } from 'vitest'
import { changedFields, formErrors, gapOptions, heldOptions, shortestOptions, toBody, toForm } from '../../src/features/admin/serviceForm.js'
import { teionAdminServicesFixture } from '../support/fixtures/admin.js'

const byId = (id) => teionAdminServicesFixture().data.find((s) => s.id === id)

describe('toForm and toBody', () => {
  it('a "from" service with a range round-trips into the server shape', () => {
    const form = toForm(byId('svc-roots-touch-up'))
    expect(form).toMatchObject({ name: 'Roots touch-up', group: 'colour', priceType: 'from', amount: '350', held: 180, shortest: 120, gap: 15, consultation: 'required', questions: ['thickness'], active: true })
    expect(toBody(form)).toMatchObject({ priceType: 'from', priceCents: 35000, durationMinutes: 180, shortestMinutes: 120, bufferAfterMinutes: 15, group: 'colour', consultation: 'required', questions: ['thickness'] })
  })

  it('"At consultation" sends no amount; "Same as time held" sends null', () => {
    const form = { ...toForm(null), name: 'Silk press', group: 'cutting', priceType: 'consultation', amount: '300', held: 120, shortest: '' }
    expect(toBody(form)).toMatchObject({ priceType: 'consultation', priceCents: null, shortestMinutes: null })
  })

  it('a new form starts empty, as a service', () => {
    expect(toForm(null)).toMatchObject({ kind: 'service', name: '', group: '', priceType: 'from', amount: '', shortest: '', gap: 15, consultation: 'none', questions: [], active: true })
  })

  it("the consultation's body has no group, level or questions", () => {
    const body = toBody(toForm(byId('svc-consultation')))
    expect(body).not.toHaveProperty('group')
    expect(body).not.toHaveProperty('consultation')
    expect(body).not.toHaveProperty('questions')
    expect(body).toMatchObject({ priceType: 'fixed', priceCents: 15000, durationMinutes: 20, bufferAfterMinutes: 10 })
  })

  it('an edit sends only what changed', () => {
    const before = toForm(byId('svc-relaxer-root-touch-up'))
    expect(changedFields(before, { ...before, amount: '450' })).toEqual({ priceCents: 45000 })
    expect(changedFields(before, { ...before, questions: ['length'], active: false })).toEqual({ questions: ['length'], active: false })
    expect(changedFields(before, before)).toEqual({})
  })
})

describe('the time options', () => {
  it('time held runs from 15 minutes to 8 hours in 15s, labelled in words', () => {
    const held = heldOptions(60)
    expect(held[0]).toEqual({ value: 15, label: '15 minutes' })
    expect(held.at(-1)).toEqual({ value: 480, label: '8 hours' })
    expect(held).toHaveLength(32)
  })

  it('the shortest stops at the time held, after "Same as time held"', () => {
    const shortest = shortestOptions(180, '')
    expect(shortest[0]).toEqual({ value: '', label: 'Same as time held' })
    expect(shortest.at(-1).value).toBe(180)
  })

  it('a stored value off the list is still offered (the consultation: 20 minutes, a 10-minute gap)', () => {
    expect(heldOptions(20).map((o) => o.value)).toContain(20)
    expect(gapOptions(10).map((o) => o.value)).toContain(10)
    expect(gapOptions(15)[0]).toEqual({ value: 0, label: 'No gap' })
  })
})

describe('formErrors', () => {
  const ok = { ...toForm(null), name: 'Silk press', group: 'cutting', amount: '300', held: 120 }
  it('a complete form has none', () => expect(formErrors(ok)).toEqual({}))
  it('names each gap with its message', () => {
    expect(formErrors({ ...ok, name: ' ' })).toEqual({ name: 'Enter a name.' })
    expect(formErrors({ ...ok, group: '' })).toEqual({ group: 'Choose a group.' })
    expect(formErrors({ ...ok, amount: '' })).toEqual({ priceCents: 'Enter an amount.' })
    expect(formErrors({ ...ok, amount: '12.50' })).toEqual({ priceCents: 'Enter a whole number of dollars, up to 100,000.' })
    expect(formErrors({ ...ok, amount: '', priceType: 'consultation' })).toEqual({})
    expect(formErrors({ ...ok, shortest: 180 })).toEqual({ shortestMinutes: "The shortest time can't be longer than the time held." })
    expect(formErrors({ ...ok, extrasNote: 'x'.repeat(121) })).toEqual({ extrasNote: 'Up to 120 characters.' })
  })
  it("a fixed price may be left empty (price on request), as the server allows", () => {
    expect(formErrors({ ...ok, priceType: 'fixed', amount: '' })).toEqual({})
  })
})
