import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ApiError, entryFor, messageFor } from '../../src/api/errors.js'

// Every error the server can answer with, read from its own code: the business codes in domainErrors.js
// (`CODE: [status, …]`) and the ones raised directly (`new AppError(status, 'CODE'`). Reading the server,
// not a document, keeps this in step with it (the contract, 04 §4, lists the same codes).
function serverCodes() {
  const src = resolve(process.cwd(), '../backend/src')
  const files = readdirSync(src, { recursive: true }).filter((f) => f.endsWith('.js'))
  const found = new Map()
  for (const f of files) {
    const text = readFileSync(join(src, f), 'utf8')
    for (const m of text.matchAll(/new AppError\((\d{3}), '([A-Z_]+)'/g)) found.set(m[2], Number(m[1]))
    if (f.endsWith('domainErrors.js')) for (const m of text.matchAll(/^\s*([A-Z_]+): \[(\d{3}),/gm)) found.set(m[1], Number(m[2]))
  }
  return [...found].map(([code, status]) => [status, code])
}

describe('FE-API-11 every server error code has an entry', () => {
  const rows = serverCodes()

  it('finds the whole list (business codes and the ones raised directly)', () => {
    expect(rows.length).toBeGreaterThanOrEqual(35)
    expect(rows).toEqual(expect.arrayContaining([[401, 'UNAUTHENTICATED'], [500, 'INTERNAL'], [422, 'DAY_CLOSED'], [403, 'CONSULTATION_REQUIRED']]))
  })

  const pairs = [...rows, [0, 'NETWORK_ERROR'], [0, 'TIMEOUT']]
  it.each(pairs)('%i %s has an entry, a behaviour and a message', (status, code) => {
    const entry = entryFor({ status, code })
    expect(entry).toBeDefined()
    expect(entry.status).toBe(status)
    expect(typeof entry.behaviour).toBe('string')
    expect(entry.behaviour.length).toBeGreaterThan(0)
    const msg = messageFor(new ApiError({ status, code }))
    expect(typeof msg).toBe('string')
    expect(msg.length).toBeGreaterThan(0)
  })
})

describe('wording from 12 section 8', () => {
  it('network error', () => {
    expect(messageFor(new ApiError({ status: 0, code: 'NETWORK_ERROR' }))).toBe(
      "Can't reach the booking system right now. Check your connection and try again.",
    )
  })
  it('unauthenticated', () => {
    expect(messageFor(new ApiError({ status: 401, code: 'UNAUTHENTICATED' }))).toBe(
      'Please sign in again to continue.',
    )
  })
  it('rate limited with seconds', () => {
    expect(messageFor(new ApiError({ status: 429, code: 'RATE_LIMITED', retryAfter: 24 }))).toBe(
      'Too many tries. Please wait 24 seconds.',
    )
  })
  it('rate limited without seconds', () => {
    expect(messageFor(new ApiError({ status: 429, code: 'RATE_LIMITED' }))).toBe(
      'Too many tries. Please wait a moment and try again.',
    )
  })
  it('APPLICATION_EXISTS shows the current status', () => {
    expect(entryFor({ status: 409, code: 'APPLICATION_EXISTS' }).behaviour).toBe('show-status')
  })
  it('JOIN_LINK_OFF says the link stopped and what to do', () => {
    expect(messageFor(new ApiError({ status: 422, code: 'JOIN_LINK_OFF' }))).toBe(
      "This link isn't working any more. You can still send your details, and Teion will approve you.",
    )
  })
  it('a server message wins over the table', () => {
    expect(messageFor(new ApiError({ status: 409, code: 'SLOT_UNAVAILABLE', message: 'Taken' }))).toBe('Taken')
  })
  it('unknown codes get the generic message', () => {
    expect(messageFor(new ApiError({ status: 418, code: 'TEAPOT' }))).toBe(
      'Something went wrong on our side. Please try again in a minute.',
    )
  })
})

describe('call-to-cancel wording', () => {
  it('names the salon phone from SITE', () => {
    const msg = messageFor(new ApiError({ status: 422, code: 'CANCELLATION_WINDOW_CLOSED' }))
    expect(msg).toBe("This appointment can no longer be cancelled online. Please call (868) 752-3174 and we'll cancel it for you.")
  })
})
