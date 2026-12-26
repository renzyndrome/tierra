// Ends the finance PIN unlock before a sign-out. Best effort: sign-out must
// never hang or fail on it, and the unlock expires on its own.

import { lockFinance } from '../server/functions/financePin'

const WAIT_MS = 1500

export async function lockFinanceOnSignOut(accessToken: string | null | undefined): Promise<void> {
  if (!accessToken) return
  const lock = Promise.resolve()
    .then(() => lockFinance({ data: { accessToken } }))
    .catch((error) => console.error('Finance lock on sign-out failed:', error))
  await Promise.race([lock, new Promise((done) => setTimeout(done, WAIT_MS))])
}
