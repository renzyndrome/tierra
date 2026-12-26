// One counted PIN check against user_finance_pins. Server-only.

import type { createServerAdminClient } from '../lib/supabase'
import {
  FINANCE_CHECK_FAILED_MESSAGE,
  claimAttempt,
  isMissingColumnError,
  lockMinutesLeft,
  lockedMessage,
  unlockExpiry,
} from '../lib/financePinRules'
import { verifyFinancePinHash } from './financePin'

type AdminClient = ReturnType<typeof createServerAdminClient>

function fail(error: unknown): never {
  console.error('Finance PIN check failed:', error)
  throw new Error(FINANCE_CHECK_FAILED_MESSAGE)
}

/**
 * Check a PIN, counting the attempt. Success opens the unlock window. Throws
 * while locked. The attempt is stored before the PIN is compared, and only if
 * the counter is unchanged, so parallel guesses cannot skip the limit.
 */
export async function attemptFinancePin(
  admin: AdminClient,
  userId: string,
  pin: string,
): Promise<{ valid: boolean; hasPin: boolean }> {
  const { data, error } = await admin
    .from('user_finance_pins')
    .select('pin_hash, failed_attempts, locked_until')
    .eq('user_id', userId)
    .maybeSingle()

  if (error) {
    if (!isMissingColumnError(error)) fail(error)
    // Columns not added yet: check the PIN as before.
    const plain = await admin.from('user_finance_pins').select('pin_hash').eq('user_id', userId).maybeSingle()
    if (plain.error) fail(plain.error)
    const old = plain.data as { pin_hash: string } | null
    if (!old) return { valid: false, hasPin: false }
    return { valid: verifyFinancePinHash(pin, old.pin_hash), hasPin: true }
  }

  const row = data as { pin_hash: string; failed_attempts: number | null; locked_until: string | null } | null
  if (!row) return { valid: false, hasPin: false }

  const now = new Date()
  const minutes = lockMinutesLeft(row.locked_until, now)
  if (minutes > 0) throw new Error(lockedMessage(minutes))

  const claim = claimAttempt(row.failed_attempts, now)
  const update = admin
    .from('user_finance_pins')
    .update(claim)
    .eq('user_id', userId)
    .or(`locked_until.is.null,locked_until.lte."${now.toISOString()}"`)
  const claimed = await (
    row.failed_attempts === null
      ? update.is('failed_attempts', null)
      : update.eq('failed_attempts', row.failed_attempts)
  ).select('user_id')
  if (claimed.error) fail(claimed.error)
  if (!claimed.data?.length) fail('attempt counter changed during the check')

  if (!verifyFinancePinHash(pin, row.pin_hash)) {
    if (claim.locked_until) throw new Error(lockedMessage(lockMinutesLeft(claim.locked_until, now)))
    return { valid: false, hasPin: true }
  }

  const opened = await admin
    .from('user_finance_pins')
    .update({ failed_attempts: 0, locked_until: null, unlocked_until: unlockExpiry(now) })
    .eq('user_id', userId)
  if (opened.error) fail(opened.error)
  return { valid: true, hasPin: true }
}
