// F7a in the browser: the purple-only-on-data rule (FE-ADM-25), and (Task 6) motion, journeys, axe and layout.
import { test, expect } from '@playwright/test'
import { ADMIN_NOW, APPTS, CANCELLED, SAT, TOMORROW, adminAppointmentsFor, at, freedFixture, summaryFixture } from '../test/support/fixtures/admin.js'
import { meFixture } from '../test/support/fixtures/me.js'
import { axeSerious, findOverflow } from './support/layoutChecks.js'
import { mockApi, signInAs } from './support/mockApi.js'

const OWNER = { id: 'user_owner', firstName: 'Teion', lastName: 'Sealey' }
const PURPLE = 'rgb(91, 42, 134)'
const AUBERGINE = 'rgb(27, 19, 32)'
const SURFACE = 'rgb(220, 221, 218)'
const checked = (info) => ['phone-chromium', 'desktop-chromium'].includes(info.project.name)

export async function openAdmin(page, path = '/admin', options = {}) {
  await page.clock.install({ time: ADMIN_NOW })
  await signInAs(page, OWNER)
  await mockApi(page, { me: meFixture({ isOwner: true }), ...options })
  await page.goto(path)
}

// Every control's fill, border and text colour, and how many controls are filled with the primary ink
async function controlColours(page) {
  return page.evaluate(() => {
    const controls = [...document.querySelectorAll('button, a.adm-btn, [role="switch"], [role="tab"], nav a, [role="menuitem"]')].filter((el) => el.offsetParent !== null)
    return controls.map((el) => {
      const s = getComputedStyle(el)
      return { text: el.textContent.trim().slice(0, 30), bg: s.backgroundColor, border: s.borderTopColor, color: s.color, current: el.getAttribute('aria-current'), switch: el.getAttribute('role') === 'switch' }
    })
  })
}

test.describe('FE-ADM-25: purple only on data', () => {
  // F7c part 1: the Schedule tabs and Activity too. Switches are aubergine when on (mockup round 3), and are not
  // buttons, so the one-filled-primary count leaves them out.
  for (const path of ['/admin', '/admin/appointments', '/admin/schedule', '/admin/schedule?tab=closures', '/admin/schedule?tab=settings', '/admin/schedule?tab=windows', '/admin/activity']) {
    test(`${path}: no control is purple, one filled primary at most, the current item has the neutral pill`, async ({ page }, info) => {
      test.skip(!checked(info), 'measured at 390 and 1440')
      await openAdmin(page, path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      const controls = await controlColours(page)
      expect(controls.length).toBeGreaterThan(0)
      for (const c of controls) {
        expect([c.bg, c.border, c.color], c.text).not.toContain(PURPLE)
      }
      expect(controls.filter((c) => c.bg === AUBERGINE && !c.switch).length).toBeLessThanOrEqual(1)
      const current = controls.filter((c) => c.current === 'page')
      // On a phone, sections reached through More (Schedule, Activity) have no item of their own in the bar
      const underMore = isPhone(info) && /^\/admin\/(schedule|activity)/.test(path)
      if (!underMore) expect(current.length).toBeGreaterThan(0)
      for (const c of current) expect(c.bg).toBe(SURFACE)
    })
  }
})

// ---- Task 6 ----
const twoProjects = (info) => ['phone-chromium', 'desktop-chromium'].includes(info.project.name)
const isPhone = (info) => info.project.name.startsWith('phone')
const NEW_AT = at(TOMORROW, '11:00')
const newAppt = (startAt) => ({ ...APPTS.ria(), id: 'appt-new', startAt, endAt: at(TOMORROW, '12:00'), blockEndAt: at(TOMORROW, '12:15'), salonDate: TOMORROW, source: 'admin' })

// The day lists, with the booked appointment once POST /admin/appointments has answered
function bookingState() {
  const state = { booked: false }
  state.extra = {
    'POST /api/v1/admin/appointments': (route) => {
      state.booked = true
      return { status: 201, body: newAppt(route.request().postDataJSON().startAt) }
    },
    'GET /api/v1/admin/appointments': (route) => {
      const q = new URL(route.request().url()).searchParams
      const body = adminAppointmentsFor(q)
      if (state.booked && q.get('from') === TOMORROW) body.data = [...body.data, newAppt(NEW_AT)]
      return { status: 200, body }
    },
  }
  return state
}

// F7B-S: built in F7a as "E2E-10", an id 11 already gave to the freed-slot journey below
test.describe('E2E-13: book a caller from Today in about six taps', () => {
  test('+ Book, type, client, service, opening, Book; the block is on the strip', async ({ page }, info) => {
    test.skip(!twoProjects(info), 'phone and laptop')
    const state = bookingState()
    await openAdmin(page, '/admin', { extra: state.extra })
    await expect(page.getByRole('list', { name: 'The chair, in time order' })).toBeVisible()
    let taps = 0
    const tap = async (locator) => {
      taps += 1
      await locator.click()
    }
    await tap(page.getByRole('button', { name: 'Book', exact: true }))
    const sheet = page.getByRole('dialog', { name: 'Book an appointment' })
    taps += 1
    await sheet.getByRole('combobox', { name: "Who's calling?" }).fill('Ria')
    await tap(sheet.getByRole('option', { name: /^Ria Baptiste/ }))
    // Pricing part 1: services are ticked (1–4), then Continue, so one tap more than before
    await tap(sheet.getByRole('checkbox', { name: /^Hair Styling/ }))
    await tap(sheet.getByRole('button', { name: 'Continue' }))
    await tap(sheet.getByRole('button', { name: 'Thu 5 Nov, 11:00 AM' }))
    await tap(sheet.getByRole('button', { name: 'Book', exact: true }))
    await expect(page.getByText('Booked: Ria B., Thu 5 Nov, 11:00 AM')).toBeVisible()
    await expect(sheet).toBeHidden()
    expect(taps).toBe(7)
    await page.getByRole('link', { name: 'Next day' }).click()
    await expect(page.locator('[data-kind="appointment"]', { hasText: 'Ria B.' }).first()).toBeVisible()
  })
})

test.describe('axe and overflow on the admin screens', () => {
  test('Today, the list, a detail and the open sheet have no serious axe findings', async ({ page }, info) => {
    test.skip(!twoProjects(info), 'phone and laptop')
    await openAdmin(page)
    await expect(page.getByRole('list', { name: 'The chair, in time order' })).toBeVisible()
    expect(await axeSerious(page)).toEqual([])
    await page.getByRole('button', { name: 'Book', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Book an appointment' })).toBeVisible()
    // Under reduced motion the sheet still fades in (120 ms): measure it once it has settled
    await expect.poll(() => page.locator('dialog.dialog--panel').evaluate((d) => getComputedStyle(d).opacity)).toBe('1')
    expect(await axeSerious(page)).toEqual([])
    await page.goto('/admin/appointments')
    await expect(page.getByRole('region', { name: 'All appointments' })).toBeVisible()
    expect(await axeSerious(page)).toEqual([])
    await page.goto('/admin/appointments/appt-ria')
    await expect(page.getByRole('heading', { level: 1, name: 'Ria Baptiste · Hair Color' })).toBeVisible()
    expect(await axeSerious(page)).toEqual([])
  })

  test('F7b: Problems, Clients, a client, Standby and a freed slot have no serious axe findings', async ({ page }, info) => {
    test.skip(!twoProjects(info), 'phone and laptop')
    await openAdmin(page, '/admin/problems')
    for (const [path, heading] of [
      ['/admin/problems', 'Problems'],
      ['/admin/clients?tab=all', 'Clients'],
      ['/admin/clients/client-ria', 'Ria Baptiste'],
      ['/admin/standby', 'Standby'],
      ['/admin/appointments/appt-dana-sat', 'Dana Ali · Hair Styling'],
    ]) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible()
      await page.waitForLoadState('networkidle')
      expect({ path, findings: await axeSerious(page) }).toEqual({ path, findings: [] })
    }
  })

  for (const width of [320, 390, 768, 1024, 1440]) {
    test(`nothing runs past the edge at ${width} px`, async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop-chromium', 'widths set by hand')
      await page.setViewportSize({ width, height: 900 })
      await page.clock.install({ time: ADMIN_NOW })
      await signInAs(page, OWNER)
      await mockApi(page, { me: meFixture({ isOwner: true }) })
      for (const path of [
        '/admin',
        '/admin/appointments',
        '/admin/appointments/appt-ria',
        '/admin?date=2026-11-05',
        '/admin/problems',
        '/admin/clients?tab=all',
        '/admin/clients/client-ria',
        '/admin/standby',
        '/admin/appointments/appt-dana-sat',
        // F7c part 1
        '/admin/schedule',
        '/admin/schedule?tab=closures',
        '/admin/schedule?tab=settings',
        '/admin/schedule?tab=windows',
        '/admin/activity',
      ]) {
        await page.goto(path)
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        await page.waitForLoadState('networkidle')
        expect({ path, ...(await findOverflow(page)) }).toEqual({ path, fits: true, html: 'visible', body: 'visible', outside: [] })
      }
    })
  }
})

test.describe('FE-ADM-32: motion', () => {
  test.use({ reducedMotion: 'no-preference' })
  const sheetStyle = (page) =>
    page.locator('dialog.dialog--panel').evaluate((d) => {
      const s = getComputedStyle(d)
      return { duration: s.transitionDuration, easing: s.transitionTimingFunction, property: s.transitionProperty }
    })

  test('the sheet slides in on the drawer curve, 260 ms on a phone and 240 ms on a laptop, and leaves in 200 ms', async ({ page }, info) => {
    test.skip(!twoProjects(info), 'phone and laptop')
    await openAdmin(page)
    await page.getByRole('button', { name: 'Book', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Book an appointment' })).toBeVisible()
    const open = await sheetStyle(page)
    expect(open.property).toContain('translate')
    expect(open.duration.split(', ')[0]).toBe(isPhone(info) ? '0.26s' : '0.24s')
    expect(open.easing).toContain('cubic-bezier(0.32, 0.72, 0, 1)')
    await page.getByRole('dialog', { name: 'Book an appointment' }).getByRole('button', { name: 'Close' }).click()
    expect((await sheetStyle(page)).duration.split(', ')[0]).toBe('0.2s')
  })

  test('opened with N and closed with Esc, it does not move', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'keyboard')
    await openAdmin(page)
    await expect(page.getByRole('list', { name: 'The chair, in time order' })).toBeVisible()
    await page.keyboard.press('n')
    await expect(page.getByRole('dialog', { name: 'Book an appointment' })).toBeVisible()
    expect((await sheetStyle(page)).duration).toMatch(/^0s/)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Book an appointment' })).toBeHidden()
    expect((await sheetStyle(page)).duration).toMatch(/^0s/)
  })

  test('a press scales and shades a button under a pointer, never from the keyboard', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'mouse and keyboard')
    await openAdmin(page)
    const refresh = page.getByRole('button', { name: 'Refresh' })
    await expect(refresh).toBeVisible()
    const box = await refresh.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    // 0.96 with a shade since the owner's pick M (2026-12-08); a keyboard press neither moves nor shades
    await expect.poll(() => refresh.evaluate((b) => getComputedStyle(b).transform)).toMatch(/^matrix\(0\.96/)
    await page.mouse.up()
    await page.mouse.move(1, 1)
    await refresh.focus()
    // Motion is on here: wait for the hover tint to finish fading (a text button rests see-through)
    const idle = 'rgba(0, 0, 0, 0)'
    await expect.poll(() => refresh.evaluate((b) => getComputedStyle(b).backgroundColor)).toBe(idle)
    await page.keyboard.down('Space')
    await page.waitForTimeout(200)
    expect(await refresh.evaluate((b) => getComputedStyle(b).transform)).toBe('none')
    expect(await refresh.evaluate((b) => getComputedStyle(b).backgroundColor)).toBe(idle)
    await page.keyboard.up('Space')
  })

  test('a booked block lands once', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'one run')
    const state = bookingState()
    await openAdmin(page, '/admin?date=2026-11-05', { extra: state.extra })
    await page.getByRole('button', { name: 'Book 11:00 AM' }).click()
    const sheet = page.getByRole('dialog', { name: 'Book an appointment' })
    await sheet.getByRole('combobox', { name: "Who's calling?" }).fill('Ria')
    await sheet.getByRole('option', { name: /^Ria Baptiste/ }).click()
    await sheet.getByRole('checkbox', { name: /^Hair Styling/ }).click()
    await sheet.getByRole('button', { name: 'Continue' }).click()
    await sheet.getByRole('button', { name: 'Book', exact: true }).click()
    const landed = page.locator('[data-landed]')
    await expect(landed).toHaveCount(1)
    const anim = await landed.evaluate((el) => {
      const s = getComputedStyle(el)
      return { name: s.animationName, count: s.animationIterationCount, duration: s.animationDuration }
    })
    expect(anim.name).toContain('chair-land')
    expect(anim.count.split(', ').every((c) => c === '1')).toBe(true)
    expect(anim.duration.split(', ')[0]).toBe('0.22s')
  })

  test('reduced motion: the sheet only fades, in 120 ms', async ({ page }, info) => {
    test.skip(!twoProjects(info), 'phone and laptop')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openAdmin(page)
    await page.getByRole('button', { name: 'Book', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Book an appointment' })).toBeVisible()
    const s = await sheetStyle(page)
    expect(s.property).not.toContain('translate')
    expect(s.property).toContain('opacity')
    expect(s.duration.split(', ')[0]).toBe('0.12s')
  })
})

test.describe('FE-ADM-32: Needs you tidies itself', () => {
  test.use({ reducedMotion: 'no-preference' })
  test('a resolved row fades in 150 ms and the next one moves up by transform', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'one run')
    await openAdmin(page, '/admin', { extra: { 'POST /api/v1/admin/appointments/appt-keisha-mon/complete': { status: 200, body: { ...APPTS.keishaMonday(), status: 'completed' } } } })
    const group = page.getByRole('region', { name: /^Needs an outcome/ })
    const first = group.getByRole('listitem').first()
    expect(await first.evaluate((li) => getComputedStyle(li).transitionDuration)).toBe('0.15s')
    await page.evaluate(() => {
      window.__moves = []
      const orig = Element.prototype.animate
      Element.prototype.animate = function animate(frames, options) {
        window.__moves.push({ frames: JSON.stringify(frames), duration: options?.duration })
        return orig.call(this, frames, options)
      }
    })
    await first.getByRole('button', { name: 'Completed' }).click()
    await expect(group.getByRole('listitem')).toHaveCount(1)
    const moves = await page.evaluate(() => window.__moves)
    expect(moves.some((m) => m.frames.includes('translateY') && m.duration === 200)).toBe(true)
  })
})

// ---- F7b ----
test.describe('FE-ADM-33: the day arrows hold still (F7B-J)', () => {
  test('the Previous and Next boxes are in the same place on today and on any other day', async ({ page }, info) => {
    test.skip(!twoProjects(info), 'measured at 390 and 1440')
    await openAdmin(page)
    const next = page.getByRole('link', { name: 'Next day' })
    const prev = page.getByRole('link', { name: 'Previous day' })
    await expect(next).toBeVisible()
    const before = [await prev.boundingBox(), await next.boundingBox()]
    await next.click()
    await expect(page).toHaveURL(/date=2026-11-05/)
    await expect(page.getByRole('link', { name: 'Back to today' })).toBeVisible()
    const after = [await prev.boundingBox(), await next.boundingBox()]
    for (let i = 0; i < 2; i += 1) {
      expect(Math.abs(after[i].x - before[i].x), 'x').toBeLessThan(0.5)
      expect(Math.abs(after[i].y - before[i].y), 'y').toBeLessThan(0.5)
    }
    // spam-clicking where › was, as fast as the browser takes clicks, walks forward one day per click: the day
    // links render the next day before the next click can land (owner 2026-11-08)
    for (let i = 0; i < 4; i += 1) await page.mouse.click(before[1].x + before[1].width / 2, before[1].y + before[1].height / 2)
    await expect(page).toHaveURL(/date=2026-11-09/)
  })
})

// ---- F7b journeys and the freed-slot motion (Task 10) ----
const DANA_CONFIRMED = () => ({ ...CANCELLED.danaSat(), status: 'confirmed', cancellation: null, canCancel: true })

// Dana's Saturday: confirmed until Teion cancels it, then freed with two standby clients waiting
function freedState() {
  const state = { cancelled: false, booked: null }
  state.extra = {
    'GET /api/v1/admin/appointments/appt-dana-sat': () => ({ status: 200, body: state.cancelled ? CANCELLED.danaSat() : DANA_CONFIRMED() }),
    'POST /api/v1/admin/appointments/appt-dana-sat/cancel': () => {
      state.cancelled = true
      return { status: 200, body: CANCELLED.danaSat() }
    },
    'GET /api/v1/admin/freed': () => ({ status: 200, body: state.cancelled ? freedFixture() : { data: [] } }),
    'GET /api/v1/admin/appointments': (route) => {
      const q = new URL(route.request().url()).searchParams
      const body = adminAppointmentsFor(q)
      if (q.get('from') === SAT && !state.cancelled) body.data = [DANA_CONFIRMED()]
      return { status: 200, body }
    },
    'POST /api/v1/admin/holds': (route) => ({
      status: 201,
      body: { hold: { id: 'hold-new', startAt: route.request().postDataJSON().startAt, blockEndAt: at(SAT, '12:15'), serviceId: 'svc-hair-styling', status: 'active', expiresAt: '2026-11-04T14:50:00.000Z', extendedOnce: false } },
    }),
    'POST /api/v1/admin/appointments': (route) => {
      state.booked = route.request().postDataJSON()
      return { status: 201, body: { ...APPTS.ria(), id: 'appt-ria-sat', startAt: at(SAT, '11:00'), endAt: at(SAT, '12:00'), salonDate: SAT, source: 'admin' } }
    },
  }
  return state
}

test.describe('E2E-10: cancel, hold while I call, book a standby client from the hold (F7B-L)', () => {
  test('from the appointment to the booked standby client', async ({ page }, info) => {
    test.skip(!twoProjects(info), 'phone and laptop')
    const state = freedState()
    await openAdmin(page, '/admin/appointments/appt-dana-sat', { extra: state.extra })
    await page.getByRole('button', { name: 'Cancel appointment' }).click()
    const dialog = page.getByRole('dialog', { name: 'Cancel this appointment?' })
    await dialog.getByRole('textbox', { name: 'Reason' }).fill('Called to cancel')
    await dialog.getByRole('button', { name: 'Cancel appointment' }).click()
    const freed = page.getByRole('region', { name: 'Freed: Sat 7 Nov, 11:00 AM' })
    await expect(freed.getByText('Still free')).toBeVisible()
    await freed.getByRole('button', { name: 'Hold while I call' }).click()
    await expect(freed.getByText('Held until 10:50 AM')).toBeVisible()
    await freed.getByRole('button', { name: 'Book Ria Baptiste' }).click()
    const sheet = page.getByRole('dialog', { name: 'Book an appointment' })
    await expect(sheet.getByText('Uses your hold')).toBeVisible()
    await sheet.getByRole('button', { name: 'Book', exact: true }).click()
    await expect(page.getByText('Booked: Ria B., Sat 7 Nov, 11:00 AM')).toBeVisible()
    expect(state.booked).toMatchObject({ clientId: 'client-ria', serviceId: 'svc-hair-styling', startAt: at(SAT, '11:00'), standbyEntryId: 'sb-ria-sat', holdId: 'hold-new' })
  })
})

test.describe('E2E-09: a walk-in booked inside the notice, with a reason', () => {
  test('New walk-in, refused for notice, Book anyway with a reason; the resend has a new key', async ({ page }, info) => {
    test.skip(!twoProjects(info), 'phone and laptop')
    const posts = []
    await openAdmin(page, '/admin', {
      extra: {
        'POST /api/v1/admin/appointments': (route) => {
          const body = route.request().postDataJSON()
          posts.push({ body, key: route.request().headers()['idempotency-key'] })
          if (!body.overrides) return { status: 422, body: { error: { code: 'INSUFFICIENT_NOTICE', message: 'Inside the notice.' } } }
          const ria = APPTS.ria()
          return { status: 201, body: { ...ria, id: 'appt-new', startAt: body.startAt, source: 'admin', client: { ...ria.client, id: 'client-walkin', firstName: 'Ann', lastName: 'Lee' } } }
        },
      },
    })
    await page.getByRole('button', { name: 'Book 11:15 AM' }).click()
    const sheet = page.getByRole('dialog', { name: 'Book an appointment' })
    await sheet.getByRole('button', { name: 'New walk-in' }).click()
    await sheet.getByRole('textbox', { name: 'First name' }).fill('Ann')
    await sheet.getByRole('textbox', { name: 'Last name' }).fill('Lee')
    await sheet.getByRole('textbox', { name: 'Phone' }).fill('868-555-1234')
    await expect(sheet.getByRole('radio', { name: 'New client' })).toBeChecked()
    await sheet.getByRole('button', { name: 'Add client' }).click()
    await expect(sheet.getByText('Ann Lee')).toBeVisible()
    await sheet.getByRole('checkbox', { name: /^Hair Styling/ }).click()
    await sheet.getByRole('button', { name: 'Continue' }).click()
    await sheet.getByRole('button', { name: 'Book', exact: true }).click()
    await expect(sheet.getByText('This is inside the minimum notice.')).toBeVisible()
    await sheet.getByRole('button', { name: 'Book anyway' }).click()
    await expect(sheet.getByText('Give a reason, up to 300 characters.')).toBeVisible()
    expect(posts).toHaveLength(1)
    const reason = sheet.getByRole('textbox', { name: 'Reason' })
    // The field stops at 300 characters (maxLength); typing past it adds nothing
    await reason.pressSequentially('a'.repeat(301))
    await expect(reason).toHaveValue('a'.repeat(300))
    expect(await axeSerious(page)).toEqual([])
    await reason.fill('Walk-in, chair free')
    await sheet.getByRole('button', { name: 'Book anyway' }).click()
    await expect(page.getByText(/^Booked: Ann L\./)).toBeVisible()
    await expect(sheet).toBeHidden()
    expect(posts).toHaveLength(2)
    expect(posts[1].body.overrides).toEqual([{ rule: 'INSUFFICIENT_NOTICE', reason: 'Walk-in, chair free' }])
    expect(posts[1].body.clientId).toBe('client-walkin')
    expect(posts[0].key).toBeTruthy()
    expect(posts[1].key).not.toBe(posts[0].key)
  })
})

test.describe('E2E-08: Today, mark completed, approve an applicant', () => {
  test('both from Needs you, each said', async ({ page }, info) => {
    test.skip(!twoProjects(info), 'phone and laptop')
    const posts = []
    page.on('request', (r) => r.method() === 'POST' && posts.push(new URL(r.url()).pathname))
    await openAdmin(page, '/admin', {
      extra: {
        'POST /api/v1/admin/appointments/appt-keisha-mon/complete': { status: 200, body: { ...APPTS.keishaMonday(), status: 'completed' } },
        'POST /api/v1/admin/clients/client-tara/approve': { status: 200, body: { id: 'client-tara', status: 'approved' } },
      },
    })
    const needs = page.getByRole('region', { name: 'Needs you' })
    const outcome = needs.getByRole('region', { name: /^Needs an outcome/ })
    await outcome.getByRole('listitem').filter({ hasText: 'Keisha' }).getByRole('button', { name: 'Completed' }).click()
    await expect(page.getByText('Marked completed')).toBeAttached()
    await needs.getByRole('region', { name: /^Waiting for approval/ }).getByRole('button', { name: 'Approve' }).click()
    await expect(page.getByText('Approved Tara Singh')).toBeAttached()
    expect(posts).toEqual(expect.arrayContaining(['/api/v1/admin/appointments/appt-keisha-mon/complete', '/api/v1/admin/clients/client-tara/approve']))
  })
})

test.describe('F7B-R: a slot freeing up on the strip', () => {
  test.use({ reducedMotion: 'no-preference' })

  async function cancelFromStrip(page) {
    const state = freedState()
    await openAdmin(page, `/admin?date=${SAT}`, { extra: state.extra })
    await page.locator('[data-kind="appointment"]', { hasText: 'Dana A.' }).getByRole('link').click()
    await page.getByRole('button', { name: 'Cancel appointment' }).click()
    const dialog = page.getByRole('dialog', { name: 'Cancel this appointment?' })
    await dialog.getByRole('textbox', { name: 'Reason' }).fill('Called to cancel')
    // The mark goes once the fade has played (120 ms), so its style is noted as it starts, not looked up after
    await page.evaluate(() => {
      window.__freed = []
      document.addEventListener('animationstart', (e) => {
        if (!e.target.matches('[data-freed]')) return
        const s = getComputedStyle(e.target)
        window.__freed.push({ name: s.animationName, count: s.animationIterationCount, duration: s.animationDuration })
      })
    })
    await dialog.getByRole('button', { name: 'Cancel appointment' }).click()
    await expect(page.locator('[data-kind="appointment"]', { hasText: 'Dana A.' })).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => window.__freed.length)).toBeGreaterThan(0)
    return page.evaluate(() => window.__freed)
  }

  test('the freed block cross-fades in once: 200 ms with a blur in the middle', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'one run')
    expect(await cancelFromStrip(page)).toEqual([{ name: 'chair-freed', count: '1', duration: '0.2s' }])
    await expect(page.locator('[data-freed]')).toHaveCount(0) // cleared once it has played
  })

  test('reduced motion: only a 120 ms fade', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'one run')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    expect(await cancelFromStrip(page)).toEqual([{ name: 'chair-fade', count: '1', duration: '0.12s' }])
  })
})

test.describe('F7b rows on a phone', () => {
  test('at 390 px a row puts its actions under its words, never over them', async ({ page }, info) => {
    test.skip(info.project.name !== 'phone-chromium', 'one phone run')
    for (const path of ['/admin/standby', '/admin/problems', '/admin/clients?tab=all']) {
      await openAdmin(page, path)
      await page.locator('li.adm-row').first().waitFor()
      const clashes = await page.evaluate(() =>
        [...document.querySelectorAll('li.adm-row')].flatMap((row) => {
          const words = row.firstElementChild.getBoundingClientRect()
          const acts = row.querySelector('.adm-row-acts')?.getBoundingClientRect()
          return acts && acts.top < words.bottom - 1 ? [row.textContent.slice(0, 40)] : []
        }),
      )
      expect({ path, clashes }).toEqual({ path, clashes: [] })
    }
  })
})

// ---- F7c part 1 ----
test.describe('E2E-11: hours, then a closure over an appointment', () => {
  test('Thursday to 9–3 lists the appointment left outside; a closure over Keisha is refused with her listed', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'desktop')
    const late = { ...APPTS.keishaTomorrow(), id: 'appt-keisha-late', startAt: at(TOMORROW, '16:00') }
    await openAdmin(page, '/admin/schedule', {
      extra: {
        'PUT /api/v1/admin/opening-hours': (route) => {
          const { days, version } = route.request().postDataJSON()
          return { status: 200, body: { days, version: version + 1, appointmentsOutsideNewHours: [late] } }
        },
        'POST /api/v1/admin/closures': { status: 409, body: { error: { code: 'CLOSURE_CONFLICTS_WITH_APPOINTMENTS', message: 'x', details: { appointmentIds: ['appt-keisha-thu'] } } } },
      },
    })
    const thursday = page.getByRole('group', { name: 'Thursday' })
    await thursday.getByRole('combobox', { name: 'Closes' }).selectOption('15:00')
    await page.getByRole('button', { name: 'Save hours' }).click()
    await expect(page.getByRole('list', { name: 'Outside your new hours' }).getByRole('link')).toHaveText('Keisha M. · Thu 5 Nov, 4:00 PM · Hair Care')

    await page.getByRole('tab', { name: 'Closures' }).click()
    await page.getByRole('button', { name: 'Add closure' }).click()
    const dialog = page.getByRole('dialog', { name: 'Add closure' })
    await dialog.getByRole('radio', { name: 'Part of a day' }).check()
    await dialog.getByLabel('Day', { exact: true }).fill(TOMORROW)
    await dialog.getByRole('combobox', { name: 'From' }).selectOption('09:00')
    await dialog.getByRole('combobox', { name: 'To' }).selectOption('12:00')
    await dialog.getByRole('button', { name: 'Add closure' }).click()
    await expect(dialog.getByText('You have 1 appointment in that time.')).toBeVisible()
    await expect(dialog.getByRole('link', { name: 'Keisha M. · Thu 5 Nov, 10:00 AM · Hair Care' })).toHaveAttribute('href', '/admin/appointments/appt-keisha-thu')
  })
})

test.describe('F7c part 1: axe on Schedule and Activity', () => {
  test('each tab, the two dialogs and Activity have no serious axe findings', async ({ page }, info) => {
    test.skip(!twoProjects(info), 'phone and laptop')
    await openAdmin(page, '/admin/schedule')
    for (const [tab, ready] of [
      ['hours', () => page.getByRole('group', { name: 'Monday' })],
      ['closures', () => page.getByRole('list', { name: 'Upcoming closures' })],
      ['settings', () => page.getByRole('combobox', { name: 'Minimum notice' })],
      ['windows', () => page.getByRole('list', { name: 'New-client windows' })],
    ]) {
      await page.goto(`/admin/schedule?tab=${tab}`)
      await expect(ready()).toBeVisible()
      expect({ tab, findings: await axeSerious(page) }).toEqual({ tab, findings: [] })
    }
    await page.goto('/admin/schedule?tab=closures')
    await page.getByRole('button', { name: 'Add closure' }).click()
    await expect(page.getByRole('dialog', { name: 'Add closure' })).toBeVisible()
    expect({ dialog: 'closure', findings: await axeSerious(page) }).toEqual({ dialog: 'closure', findings: [] })
    await page.goto('/admin/schedule?tab=windows')
    await page.getByRole('button', { name: 'Add window' }).click()
    await expect(page.getByRole('dialog', { name: 'Add window' })).toBeVisible()
    expect({ dialog: 'window', findings: await axeSerious(page) }).toEqual({ dialog: 'window', findings: [] })
    await page.goto('/admin/activity')
    await expect(page.getByRole('region', { name: 'Today' })).toBeVisible()
    await page.getByRole('button', { name: 'Details' }).first().click()
    expect({ page: 'activity', findings: await axeSerious(page) }).toEqual({ page: 'activity', findings: [] })
  })
})

test.describe('F7c part 1: the hours editor keeps the admin look', () => {
  test('white panel, aubergine day names, seven days stacked (no landing styles)', async ({ page }, info) => {
    test.skip(!twoProjects(info), 'phone and laptop')
    await openAdmin(page, '/admin/schedule')
    const monday = page.getByRole('group', { name: 'Monday' })
    await expect(monday).toBeVisible()
    const look = await page.evaluate(() => {
      const panel = document.querySelector('[role="tabpanel"] section')
      const legend = document.querySelector('[role="tabpanel"] legend')
      const days = [...document.querySelectorAll('[role="tabpanel"] fieldset')].map((f) => Math.round(f.getBoundingClientRect().top))
      return { panel: getComputedStyle(panel).backgroundColor, legend: getComputedStyle(legend).color, stacked: days.every((t, i) => i === 0 || t > days[i - 1]) }
    })
    expect(look).toEqual({ panel: 'rgb(255, 255, 255)', legend: AUBERGINE, stacked: true })
  })
})

test.describe('F7c part 1: Activity links are full-size targets', () => {
  test('every subject link is at least 44 px tall', async ({ page }, info) => {
    test.skip(!twoProjects(info), 'phone and laptop')
    await openAdmin(page, '/admin/activity')
    await expect(page.getByRole('region', { name: 'Today' })).toBeVisible()
    const heights = await page.locator('.activity-subject a').evaluateAll((links) => links.map((a) => Math.round(a.getBoundingClientRect().height)))
    expect(heights.length).toBeGreaterThan(0)
    expect(heights.filter((h) => h < 44)).toEqual([])
  })
})

test.describe('Tabs show which one is chosen', () => {
  test('on Schedule and Clients the selected tab has the neutral fill and a dark border; the others do not', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'one run')
    await openAdmin(page, '/admin/schedule?tab=closures')
    for (const path of ['/admin/schedule?tab=closures', '/admin/clients?tab=all']) {
      await page.goto(path)
      await expect(page.locator('[role="tab"][aria-selected="true"]')).toBeVisible()
      const tabs = await page.locator('[role="tab"]').evaluateAll((els) => els.map((el) => ({ selected: el.getAttribute('aria-selected') === 'true', bg: getComputedStyle(el).backgroundColor })))
      expect({ path, selected: tabs.filter((t) => t.selected).map((t) => t.bg) }).toEqual({ path, selected: [SURFACE] })
      expect({ path, others: tabs.filter((t) => !t.selected && t.bg === SURFACE) }).toEqual({ path, others: [] })
    }
  })
})

// Follow-ups D and E: Save stays on screen while there are changes; a closure cancels what it covers in one step
test.describe('E2E-16: the pinned Save bar, then close and cancel', () => {
  test('an hours change pins Save inside the screen, clear of the bottom nav; a closure over Keisha cancels her and closes', async ({ page }) => {
    await openAdmin(page, '/admin/schedule', {
      extra: {
        'PUT /api/v1/admin/opening-hours': (route) => {
          const { days, version } = route.request().postDataJSON()
          return { status: 200, body: { days, version: version + 1, appointmentsOutsideNewHours: [] } }
        },
        'POST /api/v1/admin/closures': (route) => {
          const body = route.request().postDataJSON()
          if (!body.cancelAppointments) return { status: 409, body: { error: { code: 'CLOSURE_CONFLICTS_WITH_APPOINTMENTS', message: 'x', details: { appointmentIds: ['appt-keisha-thu'] } } } }
          return { status: 201, body: { id: 'closure-new', startAt: body.startAt, endAt: body.endAt, publicLabel: '', reason: '', createdAt: ADMIN_NOW.toISOString(), cancelledAppointmentIds: body.cancelAppointments.appointmentIds, standbyRemoved: 0 } }
        },
      },
    })
    await page.getByRole('group', { name: 'Monday' }).getByRole('combobox', { name: 'Closes' }).selectOption('16:00')
    const bar = page.locator('.adm-savebar--pinned')
    await expect(bar).toBeVisible()
    await page.evaluate(() => window.scrollTo(0, 0))
    const box = await bar.boundingBox()
    const height = page.viewportSize().height
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height).toBeLessThanOrEqual(height + 0.5)
    const nav = page.locator('.adm-bottombar')
    if (await nav.count()) expect(box.y + box.height).toBeLessThanOrEqual((await nav.boundingBox()).y + 0.5)
    await bar.getByRole('button', { name: 'Save hours' }).click()
    await expect(page.locator('.adm-savebar--pinned')).toHaveCount(0)

    await page.getByRole('tab', { name: 'Closures' }).click()
    await page.getByRole('button', { name: 'Add closure' }).click()
    const dialog = page.getByRole('dialog', { name: 'Add closure' })
    await dialog.getByRole('radio', { name: 'Part of a day' }).check()
    await dialog.getByLabel('Day', { exact: true }).fill(TOMORROW)
    await dialog.getByRole('combobox', { name: 'From' }).selectOption('09:00')
    await dialog.getByRole('combobox', { name: 'To' }).selectOption('12:00')
    await dialog.getByRole('button', { name: 'Add closure' }).click()
    await expect(dialog.getByRole('checkbox', { name: 'Email each client' })).toBeChecked()
    const confirm = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/admin/closures') && Boolean(r.postDataJSON().cancelAppointments))
    await dialog.getByRole('button', { name: 'Cancel 1 appointment and close' }).click()
    expect((await confirm).postDataJSON().cancelAppointments).toEqual({ appointmentIds: ['appt-keisha-thu'], notifyClient: true })
    await expect(dialog).toHaveCount(0)
    await expect(page.getByText('Closed. 1 appointment cancelled.').first()).toBeAttached()
  })
})

// Public holidays plan, Task 5: Today with a booked holiday waiting (FE-HOL-01 in the browser)
test.describe('Public holidays on Today: layout, axe and the purple rule', () => {
  const extra = {
    'GET /api/v1/admin/summary': () => ({ status: 200, body: summaryFixture({ holidaysToDecide: [{ date: '2027-01-01', name: "New Year's Day", appointmentCount: 1 }] }) }),
  }
  test('the holiday row fits, has no serious axe findings, and no control is purple', async ({ page }, info) => {
    test.skip(!twoProjects(info), 'measured at 390 and 1440')
    await openAdmin(page, '/admin', { extra })
    await expect(page.getByRole('region', { name: 'Public holidays' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Close the day' })).toBeVisible()
    expect(await findOverflow(page)).toEqual({ fits: true, html: 'visible', body: 'visible', outside: [] })
    expect(await axeSerious(page)).toEqual([])
    for (const c of await controlColours(page)) expect([c.bg, c.border, c.color], c.text).not.toContain(PURPLE)
  })
})
