// 10 §6.4: the retry schedule of a keyed booking write, with the wait injected.
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../src/api/errors.js'
import { submitWithRetries } from '../../src/lib/submitWithRetries.js'

const NET = () => new ApiError({ status: 0, code: 'NETWORK_ERROR' })
const BUSY = () => new ApiError({ status: 503, code: 'BOOKING_BUSY_RETRY' })
const IN_PROGRESS = () => new ApiError({ status: 409, code: 'REQUEST_IN_PROGRESS' })
const TAKEN = () => new ApiError({ status: 409, code: 'SLOT_UNAVAILABLE' })

// send() fails with each error in turn, then answers `body`.
function sender(errors, body = { id: 'appt-1' }) {
  const queue = [...errors]
  const send = vi.fn(async () => {
    const next = queue.shift()
    if (next) throw next()
    return body
  })
  return send
}

function run(errors) {
  const waits = []
  const statuses = []
  const send = sender(errors)
  const promise = submitWithRetries(send, {
    wait: async (ms) => waits.push(ms),
    onStatus: (s) => statuses.push(s),
  })
  return { promise, waits, statuses, send }
}

describe('submitWithRetries', () => {
  it('retries a network error once after 1.5 s', async () => {
    const { promise, waits, send } = run([NET])
    await expect(promise).resolves.toEqual({ id: 'appt-1' })
    expect(waits).toEqual([1500])
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('gives up after the second network error', async () => {
    const { promise, waits } = run([NET, NET])
    await expect(promise).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
    expect(waits).toEqual([1500])
  })

  it('retries a busy diary once and says so', async () => {
    const { promise, statuses } = run([BUSY])
    await expect(promise).resolves.toBeTruthy()
    expect(statuses).toEqual(['busy'])
  })

  it('waits 1, 2 and 4 s while the request is still in progress', async () => {
    const { promise, waits, statuses } = run([IN_PROGRESS, IN_PROGRESS, IN_PROGRESS])
    await expect(promise).resolves.toBeTruthy()
    expect(waits).toEqual([1000, 2000, 4000])
    expect(statuses).toEqual(['confirming', 'confirming', 'confirming'])
  })

  it('rejects after a fourth in-progress answer', async () => {
    const { promise } = run([IN_PROGRESS, IN_PROGRESS, IN_PROGRESS, IN_PROGRESS])
    await expect(promise).rejects.toMatchObject({ code: 'REQUEST_IN_PROGRESS' })
  })

  it('never retries the server’s answer, such as a taken time', async () => {
    const { promise, waits, send } = run([TAKEN])
    await expect(promise).rejects.toMatchObject({ code: 'SLOT_UNAVAILABLE' })
    expect(waits).toEqual([])
    expect(send).toHaveBeenCalledTimes(1)
  })
})
