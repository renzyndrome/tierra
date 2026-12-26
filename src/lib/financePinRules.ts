// Rules for the server-side finance PIN: attempt limit and timed unlock.

import {
  FINANCE_PIN_LOCK_MINUTES,
  FINANCE_PIN_MAX_ATTEMPTS,
  FINANCE_UNLOCK_MINUTES,
} from './constants'

/**
 * Thrown by finance server functions when the unlock is absent or expired.
 * Only the message reaches the client, so the message is the marker.
 */
export const FINANCE_PIN_REQUIRED_MESSAGE = 'Finance PIN required.'
export const FINANCE_CHECK_FAILED_MESSAGE = 'Finance PIN check failed. Retry.'

export function isFinancePinRequired(error: unknown): boolean {
  return error instanceof Error && error.message === FINANCE_PIN_REQUIRED_MESSAGE
}

/** Postgres or PostgREST reporting a column that does not exist yet. */
export function isMissingColumnError(error: { code?: string } | null | undefined): boolean {
  return error?.code === '42703' || error?.code === 'PGRST204'
}

const minutesAfter = (now: Date, minutes: number) =>
  new Date(now.getTime() + minutes * 60_000).toISOString()

/**
 * The counter and lock to store for one attempt, written before the PIN is
 * checked. A correct PIN clears both again.
 */
export function claimAttempt(
  failedAttempts: number | null,
  now: Date,
): { failed_attempts: number; locked_until: string | null } {
  const attempts = (failedAttempts ?? 0) + 1
  return attempts >= FINANCE_PIN_MAX_ATTEMPTS
    ? { failed_attempts: 0, locked_until: minutesAfter(now, FINANCE_PIN_LOCK_MINUTES) }
    : { failed_attempts: attempts, locked_until: null }
}

/** Whole minutes left on a lock, or 0 when not locked. */
export function lockMinutesLeft(lockedUntil: string | null | undefined, now: Date): number {
  if (!lockedUntil) return 0
  const ms = new Date(lockedUntil).getTime() - now.getTime()
  return ms > 0 ? Math.ceil(ms / 60_000) : 0
}

export function lockedMessage(minutes: number): string {
  return `Too many attempts. Retry in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`
}

export function unlockExpiry(now: Date): string {
  return minutesAfter(now, FINANCE_UNLOCK_MINUTES)
}

export function isUnlocked(unlockedUntil: string | null | undefined, now: Date): boolean {
  return !!unlockedUntil && new Date(unlockedUntil).getTime() > now.getTime()
}
