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

/** Circle member ids for claim matching. A co-leader does not count: circles have none. */
export function claimCircleMemberIds(
  circle: { leader_id: string | null } | null,
  membershipIds: readonly string[],
  discipleIds: readonly string[],
): Set<string> {
  return new Set([...membershipIds, ...(circle?.leader_id ? [circle.leader_id] : []), ...discipleIds])
}

/** Only the circle's leader reviews its claims. */
export function isClaimLeader(memberId: string, circle: { leader_id: string | null } | null): boolean {
  return circle?.leader_id === memberId
}

/** A sign-up account with no linked record never creates its own profile. */
export function claimBlocksOwnProfile(hasClaim: boolean, linkedMemberId: string | null): boolean {
  return hasClaim && !linkedMemberId
}

export const CLAIM_ALREADY_RESOLVED = 'Claim already resolved. Reload the list.'
export const RECORD_LINKED_ELSEWHERE = 'Record already linked to another account.'
export const ACCOUNT_LINKED_ELSEWHERE = 'Account already linked to another record.'

/** A claim decision holds only when the status update changed exactly one row. */
export function claimResolveError(updatedRows: number): string | null {
  return updatedRows === 1 ? null : CLAIM_ALREADY_RESOLVED
}

/**
 * Why an account-to-member link must not be written, or null. chosenMemberId is
 * null when the record does not exist yet.
 */
export function claimLinkError(
  userId: string,
  chosenMemberId: string | null,
  accountMemberId: string | null,
  recordAccountIds: readonly string[],
): string | null {
  if (accountMemberId && accountMemberId !== chosenMemberId) return ACCOUNT_LINKED_ELSEWHERE
  if (recordAccountIds.some((id) => id !== userId)) return RECORD_LINKED_ELSEWHERE
  return null
}
