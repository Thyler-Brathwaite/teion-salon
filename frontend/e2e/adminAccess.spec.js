// E2E-12 (F8): the admin is the owner's alone. A signed-in client gets the access page; a signed-out
// visitor goes to sign-in with the admin as the way back. Neither fetches admin data or the admin code.
import { test, expect } from '@playwright/test'
import { meFixture } from '../test/support/fixtures/me.js'
import { axeSerious } from './support/layoutChecks.js'
import { mockApi, signInAs } from './support/mockApi.js'

const CLIENT = { id: 'user_ret', firstName: 'Rhea', lastName: 'Returning' }

// Every URL the page asks for, from before the first navigation
function recordRequests(page) {
  const urls = []
  page.on('request', (r) => urls.push(r.url()))
  return {
    admin: () => urls.filter((u) => new URL(u).pathname.startsWith('/api/v1/admin/')),
    adminCode: () => urls.filter((u) => u.includes('/assets/AdminShell-')),
  }
}

for (const path of ['/admin', '/admin/clients/client-ria']) {
  test(`E2E-12: a signed-in client at ${path} sees No access, and no admin data or code is fetched`, async ({ page }) => {
    const requests = recordRequests(page)
    await signInAs(page, CLIENT)
    await mockApi(page, { me: meFixture() })
    await page.goto(path)
    await expect(page.getByRole('heading', { name: 'No access' })).toBeVisible()
    await expect(page.getByText("You don't have access to this page.")).toBeVisible()
    await expect(page.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/')
    expect(await axeSerious(page)).toEqual([])
    expect(requests.admin()).toEqual([])
    expect(requests.adminCode()).toEqual([])
  })
}

test('E2E-12: signed out at /admin goes to sign-in, with the admin as the way back', async ({ page }) => {
  const requests = recordRequests(page)
  await mockApi(page)
  await page.goto('/admin/schedule')
  await expect(page).toHaveURL(/\/sign-in\?redirect_url=%2Fadmin%2Fschedule$/)
  expect(requests.admin()).toEqual([])
  expect(requests.adminCode()).toEqual([])
})
