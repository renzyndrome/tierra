// Rules for the public (QR) check-in. Pure so they are unit-testable.

import { typedNameKey } from './attendanceReport'
import type { CheckinResult } from './types'

// A double tap or an instant rescan comes within minutes. Outside this window,
// or with any different detail, the same typed name is taken as another person
// (two guests can share a name) and is recorded for staff review. An extra
// pending row can be dismissed; a dropped attendee is lost.
export const REPEAT_CHECKIN_WINDOW_MINUTES = 3

/** ISO time before which an earlier check-in no longer counts as a repeat. */
export function repeatWindowStart(now: Date = new Date()): string {
  return new Date(now.getTime() - REPEAT_CHECKIN_WINDOW_MINUTES * 60_000).toISOString()
}

export interface TypedCheckIn {
  raw_name: string | null
  raw_phone: string | null
  raw_email: string | null
  invited_by: string | null
}

const sameText = (a: string | null, b: string | null): boolean =>
  (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase()

/** True when one of the rows holds the same typed name, phone, email and inviter. */
export function hasTypedNameRow(rows: readonly TypedCheckIn[], typed: TypedCheckIn): boolean {
  const key = typedNameKey(typed.raw_name)
  return rows.some(
    (r) =>
      typedNameKey(r.raw_name) === key &&
      sameText(r.raw_phone, typed.raw_phone) &&
      sameText(r.raw_email, typed.raw_email) &&
      sameText(r.invited_by, typed.invited_by),
  )
}

/**
 * What an anonymous guest may see: the status, the prophetic word and the name
 * as typed. Nothing from the member record, and no hint of whether one matched.
 */
export function toGuestCheckInResult(result: CheckinResult, typedName: string): CheckinResult {
  return { ...result, matched: false, displayName: typedName, recordId: '' }
}
