// Teion's link for his regulars (01 §3.58): the whole journey, and each screen on every device (FE-JOIN-09).
import { expect, test } from '@playwright/test'
import { meAs } from '../test/support/fixtures/me.js'
import { appTypography, axeSerious, findOverflow } from './support/layoutChecks.js'
import { mockApi, signInAs } from './support/mockApi.js'

const CODE = '0123456789abcdef0123456789abcdef'
const PATH = `/join/${CODE}`
const h1 = (page, name) => page.getByRole('heading', { level: 1, name })

async function setup(page, { works = true, me = 'none' } = {}) {
  let now = meAs(me)
  const sent = []
  await mockApi(page, {
    me: () => now,
    extra: {
      'POST /api/v1/regulars-link/check': { status: 200, body: { works } },
      'POST /api/v1/me/client-application': (route) => {
        sent.push(route.request().postDataJSON())
        now = meAs('returning')
        return { status: 201, body: { client: now.client } }
      },
    },
  })
  return sent
}

async function goodScreen(page) {
  expect(await axeSerious(page)).toEqual([])
  const { targets, small, spacedCaps } = await appTypography(page)
  expect({ targets, small, spacedCaps }).toEqual({ targets: [], small: [], spacedCaps: [] })
  const size = page.viewportSize()
  await page.setViewportSize({ width: 320, height: 640 })
  // Polled: straight after a laptop window shrinks, the first measure can catch the old layout
  await expect
    .poll(async () => {
      const { fits, outside } = await findOverflow(page)
      return { fits, outside }
    })
    .toEqual({ fits: true, outside: [] })
  await page.setViewportSize(size)
}

test('FE-JOIN-09: from the link to the booking page, with nothing for Teion to approve', async ({ page }) => {
  const sent = await setup(page)
  await page.goto(PATH)
  await expect(h1(page, 'Teion invited you to book online')).toBeVisible()
  await goodScreen(page)

  // The two buttons never touch: stacked on a phone, side by side on a laptop
  const [a, b] = [await page.getByRole('link', { name: 'Create your account' }).boundingBox(), await page.getByRole('link', { name: 'I already have an account' }).boundingBox()]
  expect(Math.max(b.x - (a.x + a.width), b.y - (a.y + a.height))).toBeGreaterThanOrEqual(8)

  await page.getByRole('link', { name: 'Create your account' }).click()
  await page.getByRole('button', { name: 'Continue as test user' }).click()
  await expect(h1(page, 'Tell us about you')).toBeVisible()
  await goodScreen(page)

  await page.getByLabel('First name', { exact: true }).fill('Shani')
  await page.getByLabel('Last name', { exact: true }).fill('Persad')
  await page.getByLabel('Phone number', { exact: true }).fill('868-752-0000')
  await page.getByRole('checkbox').check({ force: true })
  await page.getByRole('button', { name: 'Send my details' }).click()
  await expect(page).toHaveURL(/\/book/)
  expect(sent).toEqual([{ firstName: 'Shani', lastName: 'Persad', phone: '868-752-0000', consent: true, joinCode: CODE }])
})

test('FE-JOIN-09: a link that stopped', async ({ page }) => {
  await setup(page, { works: false })
  await page.goto(PATH)
  await expect(h1(page, "This link isn't working any more")).toBeVisible()
  await goodScreen(page)
})

test('FE-JOIN-09: someone already waiting for approval', async ({ page }) => {
  await signInAs(page, { id: 'user_new' })
  await setup(page, { me: 'pending' })
  await page.goto(PATH)
  await expect(page.getByRole('button', { name: 'Use this link' })).toBeVisible()
  await goodScreen(page)
})
