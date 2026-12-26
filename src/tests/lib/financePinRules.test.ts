import { describe, it, expect } from 'vitest'
import {
  FINANCE_PIN_REQUIRED_MESSAGE,
  claimAttempt,
  isFinancePinRequired,
  isMissingColumnError,
  isUnlocked,
  lockMinutesLeft,
  lockedMessage,
  unlockExpiry,
} from '../../lib/financePinRules'

const now = new Date('2026-01-01T10:00:00.000Z')
const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000).toISOString()

describe('claimAttempt', () => {
  it('counts attempts below the limit without locking', () => {
    expect(claimAttempt(0, now)).toEqual({ failed_attempts: 1, locked_until: null })
    expect(claimAttempt(null, now)).toEqual({ failed_attempts: 1, locked_until: null })
    expect(claimAttempt(3, now)).toEqual({ failed_attempts: 4, locked_until: null })
  })

  it('locks for 15 minutes on the fifth attempt and resets the counter', () => {
    expect(claimAttempt(4, now)).toEqual({ failed_attempts: 0, locked_until: at(15) })
  })
})

describe('lockMinutesLeft', () => {
  it('is zero with no lock or an expired lock', () => {
    expect(lockMinutesLeft(null, now)).toBe(0)
    expect(lockMinutesLeft(undefined, now)).toBe(0)
    expect(lockMinutesLeft(at(0), now)).toBe(0)
    expect(lockMinutesLeft(at(-1), now)).toBe(0)
  })

  it('rounds up to whole minutes', () => {
    expect(lockMinutesLeft(at(15), now)).toBe(15)
    expect(lockMinutesLeft(at(0.2), now)).toBe(1)
  })

  it('words the refusal', () => {
    expect(lockedMessage(7)).toBe('Too many attempts. Retry in 7 minutes.')
    expect(lockedMessage(1)).toBe('Too many attempts. Retry in 1 minute.')
  })
})

describe('unlock window', () => {
  it('lasts 60 minutes', () => {
    expect(unlockExpiry(now)).toBe(at(60))
  })

  it('is open only while the expiry is in the future', () => {
    expect(isUnlocked(at(1), now)).toBe(true)
    expect(isUnlocked(at(0), now)).toBe(false)
    expect(isUnlocked(at(-1), now)).toBe(false)
    expect(isUnlocked(null, now)).toBe(false)
    expect(isUnlocked(undefined, now)).toBe(false)
    expect(isUnlocked('garbage', now)).toBe(false)
  })
})

describe('error recognition', () => {
  it('detects the PIN required error by its message', () => {
    expect(isFinancePinRequired(new Error(FINANCE_PIN_REQUIRED_MESSAGE))).toBe(true)
    expect(isFinancePinRequired(new Error('Failed to fetch transactions'))).toBe(false)
    expect(isFinancePinRequired(null)).toBe(false)
  })

  it('treats only missing column codes as feature not active', () => {
    expect(isMissingColumnError({ code: '42703' })).toBe(true)
    expect(isMissingColumnError({ code: 'PGRST204' })).toBe(true)
    expect(isMissingColumnError({ code: '42501' })).toBe(false)
    expect(isMissingColumnError({})).toBe(false)
    expect(isMissingColumnError(null)).toBe(false)
  })
})
