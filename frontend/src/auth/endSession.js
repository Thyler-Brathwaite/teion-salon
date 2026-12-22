import { clearIntentKeys } from '../lib/idempotency.js'
import { forgetJoin } from '../lib/joinCode.js'
import { writeSignedInHint } from './signedInHint.js'

// Signs out, then drops everything that belongs to the old user, even if sign-out fails.
export async function endSession({ signOut, queryClient }) {
  try {
    await signOut()
  } finally {
    queryClient.clear()
    clearIntentKeys()
    forgetJoin()
    writeSignedInHint(false)
  }
}
