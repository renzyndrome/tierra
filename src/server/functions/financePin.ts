// Account management — per-user, server-verified finance PIN.
// The PIN gates access to the finances area. Hashes are stored in
// user_finance_pins (service-role only) and never sent to the client.

import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { createServerAdminClient } from '../../lib/supabase'
import { getCaller, requirePermission } from './_authGuard'
import { financePinClearError } from '../../lib/accountRules'
import type { UserRole } from '../../lib/types'
import { hashFinancePin } from '../financePin'
import { attemptFinancePin } from '../financePinAttempt'
import { FINANCE_CHECK_FAILED_MESSAGE, isMissingColumnError } from '../../lib/financePinRules'
import { FINANCE_PIN_MIN_LENGTH, FINANCE_PIN_MAX_LENGTH } from '../../lib/constants'

// ============================================
// STATUS — does the caller have a PIN set?
// ============================================

export const getFinancePinStatus = createServerFn({ method: 'POST' })
  .inputValidator((input: { accessToken: string }) =>
    z.object({ accessToken: z.string() }).parse(input),
  )
  .handler(async ({ data }) => {
    const caller = await requirePermission(data.accessToken, 'finances.read')
    const admin = createServerAdminClient()
    const { data: row, error } = await admin
      .from('user_finance_pins')
      .select('user_id')
      .eq('user_id', caller.userId)
      .maybeSingle()
    // A failed read is not "no PIN": that state shows the set-PIN form.
    if (error) {
      console.error('Finance PIN status read failed:', error)
      throw new Error('Finance PIN status not loaded. Retry.')
    }
    return { hasPin: !!row }
  })

// ============================================
// SET / CHANGE PIN
// ============================================

const setPinSchema = z.object({
  accessToken: z.string(),
  pin: z.string().min(FINANCE_PIN_MIN_LENGTH).max(FINANCE_PIN_MAX_LENGTH),
  currentPin: z.string().optional(),
})

export const setFinancePin = createServerFn({ method: 'POST' })
  .inputValidator((input: z.infer<typeof setPinSchema>) => setPinSchema.parse(input))
  .handler(async ({ data }) => {
    const caller = await requirePermission(data.accessToken, 'finances.read')
    const admin = createServerAdminClient()

    const { data: existing, error: readErr } = await admin
      .from('user_finance_pins')
      .select('user_id')
      .eq('user_id', caller.userId)
      .maybeSingle()
    // An unread row must not pass as "no PIN yet".
    if (readErr) throw new Error(FINANCE_CHECK_FAILED_MESSAGE)

    // Changing an existing PIN requires proving the current one. The attempt
    // limit applies here too.
    if (existing) {
      const check = data.currentPin
        ? await attemptFinancePin(admin, caller.userId, data.currentPin)
        : null
      if (!check?.valid) throw new Error('Current PIN is incorrect')
    }

    const pin_hash = hashFinancePin(data.pin)
    const row = { user_id: caller.userId, pin_hash }
    let { error } = await admin
      .from('user_finance_pins')
      .upsert(
        { ...row, failed_attempts: 0, locked_until: null, unlocked_until: null },
        { onConflict: 'user_id' },
      )
    // Columns not added yet: save the PIN alone.
    if (isMissingColumnError(error)) {
      ;({ error } = await admin.from('user_finance_pins').upsert(row, { onConflict: 'user_id' }))
    }
    if (error) throw new Error('Failed to save finance PIN')

    return { success: true }
  })

// ============================================
// VERIFY PIN (unlock the finances area)
// ============================================

const verifySchema = z.object({
  accessToken: z.string(),
  pin: z.string(),
})

export const verifyFinancePin = createServerFn({ method: 'POST' })
  .inputValidator((input: z.infer<typeof verifySchema>) => verifySchema.parse(input))
  .handler(async ({ data }) => {
    const caller = await requirePermission(data.accessToken, 'finances.read')
    const admin = createServerAdminClient()

    return attemptFinancePin(admin, caller.userId, data.pin)
  })

// ============================================
// LOCK (end the unlock window)
// ============================================

export const lockFinance = createServerFn({ method: 'POST' })
  .inputValidator((input: { accessToken: string }) =>
    z.object({ accessToken: z.string() }).parse(input),
  )
  .handler(async ({ data }) => {
    const caller = await getCaller(data.accessToken)
    const admin = createServerAdminClient()
    const { error } = await admin
      .from('user_finance_pins')
      .update({ unlocked_until: null })
      .eq('user_id', caller.userId)
    if (error && !isMissingColumnError(error)) throw new Error('Failed to lock finances. Retry.')
    return { success: true }
  })

// ============================================
// ADMIN: RESET ANOTHER USER'S PIN
// ============================================

export const clearFinancePin = createServerFn({ method: 'POST' })
  .inputValidator((input: { accessToken: string; userId: string }) =>
    z.object({ accessToken: z.string(), userId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data }) => {
    const caller = await requirePermission(data.accessToken, 'users.manage')
    const admin = createServerAdminClient()
    const { data: target, error: targetErr } = await admin
      .from('user_profiles')
      .select('role')
      .eq('id', data.userId)
      .maybeSingle()
    if (targetErr) throw new Error('Account check failed. Retry.')
    const refusal = financePinClearError(caller.role, (target?.role as UserRole | undefined) ?? null)
    if (refusal) throw new Error(refusal)

    const { error } = await admin.from('user_finance_pins').delete().eq('user_id', data.userId)
    if (error) throw new Error('Failed to reset finance PIN')
    return { success: true }
  })
