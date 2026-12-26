// Server-side finance PIN enforcement. Call after requirePermission in every
// staff finance server function. Member self-service reads never call this.

import { createServerAdminClient } from '../../lib/supabase'
import {
  FINANCE_CHECK_FAILED_MESSAGE,
  FINANCE_PIN_REQUIRED_MESSAGE,
  isMissingColumnError,
  isUnlocked,
} from '../../lib/financePinRules'
import type { CallerContext } from './_authGuard'

let warnedInactive = false

/**
 * Require an unexpired PIN unlock. An account with no PIN is refused: the
 * client gate makes it set one first. Allows while the unlock columns are
 * missing (SQL not run yet); any other database error denies.
 */
export async function requireFinanceUnlock(caller: CallerContext): Promise<void> {
  const { data, error } = await createServerAdminClient()
    .from('user_finance_pins')
    .select('unlocked_until')
    .eq('user_id', caller.userId)
    .maybeSingle()

  if (error) {
    if (!isMissingColumnError(error)) {
      console.error('Finance unlock check failed:', error)
      throw new Error(FINANCE_CHECK_FAILED_MESSAGE)
    }
    if (!warnedInactive) {
      warnedInactive = true
      console.warn('Finance unlock columns missing: server PIN check not active.')
    }
    return
  }

  const row = data as { unlocked_until: string | null } | null
  if (!isUnlocked(row?.unlocked_until, new Date())) throw new Error(FINANCE_PIN_REQUIRED_MESSAGE)
}
