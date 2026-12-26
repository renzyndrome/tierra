// Decision rules for member claims. Pure, so each rule is unit-testable.

import type { ClaimStatus } from './types'

function normalizeEmail(input: string | null | undefined): string {
  return (input ?? '').trim().toLowerCase()
}

/**
 * The only record a claim may link to without review: the single record whose
 * email equals the account email, not yet linked. A record with no email never
 * matches. The name never decides.
 */
export function claimAutoLinkMember<M extends { id: string; email: string | null }>(
  accountEmail: string | null | undefined,
  members: readonly M[],
  linkedMemberIds: ReadonlySet<string>,
): M | null {
  const email = normalizeEmail(accountEmail)
  if (!email) return null
  const matches = members.filter((m) => normalizeEmail(m.email) === email)
  if (matches.length !== 1 || linkedMemberIds.has(matches[0].id)) return null
  return matches[0]
}

/** Only a pending claim can be confirmed, rejected or turned into a record. */
export function isClaimPending(status: ClaimStatus): boolean {
  return status === 'pending'
}

/** A circle leader may link only a scored candidate who is in that circle. */
export function leaderMayConfirm(
  candidates: readonly { member: { id: string }; reasons: readonly string[] }[],
  memberId: string,
): boolean {
  return candidates.some((c) => c.member.id === memberId && c.reasons.includes('in_group'))
}

/**
 * The link a rejection removes: the account's link, only when it points at the
 * member the claim itself recorded. A link set elsewhere stays.
 */
export function claimLinkToRemove(
  claimMemberId: string | null,
  accountMemberId: string | null,
): string | null {
  return claimMemberId && claimMemberId === accountMemberId ? claimMemberId : null
}

/**
 * Whether a linked sign-up still waits for a circle add: no membership row, or
 * one that ended before the sign-up. A removal after the sign-up stands.
 */
export function needsCirclePlacement(
  row: { is_active: boolean | null; left_at: string | null } | null,
  signedUpAt: string,
): boolean {
  if (!row) return true
  if (row.is_active !== false) return false
  return row.left_at != null && Date.parse(row.left_at) < Date.parse(signedUpAt)
}

/** A database error other than "no row" (PGRST116): a failed load. */
export function isLookupFailure(error: { code?: string } | null | undefined): boolean {
  return Boolean(error) && error?.code !== 'PGRST116'
}
