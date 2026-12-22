// Toasts in the site's colours (step A2): a gold fill with black text and a plain black progress bar, which
// stands out on both the black and the bone parts of the site (the first, black version vanished into the
// black footer on phones).
import { test, expect } from '@playwright/test'
import { appointmentFixture } from '../test/support/fixtures/appointments.js'
import { salonInstant } from '../test/support/fixtures/availability.js'
import { meAs } from '../test/support/fixtures/me.js'
import { mockApi, signInAs } from './support/mockApi.js'

const T0 = new Date('2026-11-02T12:00:00Z')
const CHECK = `/book?service=svc-hair-styling&date=2026-11-12&time=${encodeURIComponent(salonInstant('2026-11-12', '11:00'))}&step=check`

test('A2: a toast is gold with black text and a plain black progress bar', async ({ page }) => {
  await page.clock.install({ time: T0 })
  await signInAs(page, { id: 'user_new', firstName: 'Shani', lastName: 'Persad' })
  await mockApi(page, { me: meAs('returning'), extra: { 'POST /api/v1/me/appointments': { status: 201, body: appointmentFixture() } } })
  await page.goto(CHECK)
  const wide = page.viewportSize().width >= 768
  await page.getByRole('region', { name: wide ? 'Your appointment' : 'Your choice' }).getByRole('button', { name: 'Book appointment' }).click()
  const toast = page.locator('.Toastify__toast').first()
  await expect(toast).toContainText("You're booked.")
  await expect(page.locator('.Toastify__progress-bar').first()).toBeAttached()
  const style = await page.evaluate(() => {
    const css = (sel, prop) => getComputedStyle(document.querySelector(sel))[prop]
    return {
      bg: css('.Toastify__toast', 'backgroundColor'),
      ink: css('.Toastify__toast', 'color'),
      barImage: css('.Toastify__progress-bar', 'backgroundImage'),
      bar: css('.Toastify__progress-bar', 'backgroundColor'),
      icon: !!document.querySelector('.Toastify__toast-icon svg'),
    }
  })
  expect(style).toEqual({ bg: 'rgb(240, 187, 13)', ink: 'rgb(13, 11, 14)', barImage: 'none', bar: 'rgb(13, 11, 14)', icon: false })
})

// Found while building A2: the reduced-motion rule cut every animation to 0.01 ms, including the progress bar
// whose end closes the toast, so with reduced motion a toast vanished at once.
test('A2: with reduced motion a toast stays on screen for its full time', async ({ page }) => {
  await signInAs(page, { id: 'user_new', firstName: 'Shani', lastName: 'Persad' })
  await page.clock.install({ time: T0 })
  await mockApi(page, { me: meAs('returning'), extra: { 'POST /api/v1/me/appointments': { status: 201, body: appointmentFixture() } } })
  await page.goto(CHECK)
  const wide = page.viewportSize().width >= 768
  await page.getByRole('region', { name: wide ? 'Your appointment' : 'Your choice' }).getByRole('button', { name: 'Book appointment' }).click()
  await expect(page.locator('.Toastify__toast')).toContainText("You're booked.")
  await page.waitForTimeout(2500)
  await expect(page.locator('.Toastify__toast')).toContainText("You're booked.")
})
