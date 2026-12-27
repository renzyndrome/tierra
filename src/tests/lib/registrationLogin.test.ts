import { describe, it, expect } from 'vitest'
import { loginState } from '../../lib/registrationReview'

const account = { role: 'member', isActive: true, signedIn: false, createdAt: '2026-01-01T00:00:00Z' }

describe('loginState', () => {
  it('is none without an account', () => {
    expect(loginState(null, null)).toEqual({ state: 'none' })
  })
  it('is sent with the latest send date, else the account date', () => {
    expect(loginState(account, '2026-02-02T00:00:00Z')).toEqual({ state: 'sent', sentAt: '2026-02-02T00:00:00Z' })
    expect(loginState(account, null)).toEqual({ state: 'sent', sentAt: account.createdAt })
  })
  it('is active once signed in', () => {
    expect(loginState({ ...account, signedIn: true }, null)).toEqual({ state: 'active' })
  })
  it('is other for a staff or deactivated account never signed in', () => {
    expect(loginState({ ...account, role: 'finance' }, null)).toEqual({ state: 'other' })
    expect(loginState({ ...account, isActive: false }, null)).toEqual({ state: 'other' })
  })
})
