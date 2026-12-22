// The retry schedule of a keyed booking write (10 §6.4). Every attempt reuses the same key, so a request
// the server already committed is replayed, never doubled (07 FM-5). `wait` is injected for tests.
const IN_PROGRESS_DELAYS = [1000, 2000, 4000]

const isTransient = (e) => e?.status === 0 || (e?.status === 503 && e?.code === 'BOOKING_BUSY_RETRY')

export async function submitWithRetries(send, { wait, onStatus = () => {} }) {
  let transientRetried = false
  let inProgress = 0
  for (;;) {
    try {
      return await send()
    } catch (error) {
      if (isTransient(error) && !transientRetried) {
        transientRetried = true
        if (error.code === 'BOOKING_BUSY_RETRY') onStatus('busy')
        await wait(1500)
      } else if (error?.code === 'REQUEST_IN_PROGRESS' && inProgress < IN_PROGRESS_DELAYS.length) {
        onStatus('confirming')
        await wait(IN_PROGRESS_DELAYS[inProgress])
        inProgress += 1
      } else {
        throw error
      }
    }
  }
}
