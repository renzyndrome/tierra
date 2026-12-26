import { describe, it, expect, vi, beforeEach } from 'vitest'

const maybeSingle = vi.fn()
vi.mock('../../lib/supabase', () => ({
  createServerAdminClient: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }),
  }),
}))

import { requireFinanceUnlock } from '../../server/functions/_financeUnlock'
import { FINANCE_CHECK_FAILED_MESSAGE, FINANCE_PIN_REQUIRED_MESSAGE } from '../../lib/financePinRules'

const caller = { userId: 'u1', email: null, role: 'finance' as const, satelliteId: null }
const row = (unlocked_until: string | null) => ({ data: { unlocked_until }, error: null })

describe('requireFinanceUnlock', () => {
  beforeEach(() => maybeSingle.mockReset())

  it('allows while the unlock is in the future', async () => {
    maybeSingle.mockResolvedValue(row(new Date(Date.now() + 60_000).toISOString()))
    await expect(requireFinanceUnlock(caller)).resolves.toBeUndefined()
  })

  it('denies an expired or cleared unlock', async () => {
    maybeSingle.mockResolvedValue(row(new Date(Date.now() - 1000).toISOString()))
    await expect(requireFinanceUnlock(caller)).rejects.toThrow(FINANCE_PIN_REQUIRED_MESSAGE)
    maybeSingle.mockResolvedValue(row(null))
    await expect(requireFinanceUnlock(caller)).rejects.toThrow(FINANCE_PIN_REQUIRED_MESSAGE)
  })

  it('denies an account with no PIN, admin included', async () => {
    maybeSingle.mockResolvedValue({ data: null, error: null })
    await expect(requireFinanceUnlock({ ...caller, role: 'admin' })).rejects.toThrow(FINANCE_PIN_REQUIRED_MESSAGE)
  })

  it('allows and warns once while the columns are missing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    maybeSingle.mockResolvedValue({ data: null, error: { code: '42703' } })
    await requireFinanceUnlock(caller)
    await requireFinanceUnlock(caller)
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('denies on any other database error', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    maybeSingle.mockResolvedValue({ data: null, error: { code: '42501' } })
    await expect(requireFinanceUnlock(caller)).rejects.toThrow(FINANCE_CHECK_FAILED_MESSAGE)
    error.mockRestore()
  })
})
