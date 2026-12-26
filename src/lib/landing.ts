// Where an account lands after sign-in, and which pages a profile links to.

import type { UserRole } from './types'

// Pages a member can open from a stored deep link.
const MEMBER_PATHS = ['/profile', '/join', '/checkin']

/** `stored` is the path remembered before sign-in, if any. */
export function landingPath(role: UserRole | null | undefined, stored: string | null): string {
  if (role !== 'member') return stored || '/admin'
  const allowed = MEMBER_PATHS.some((p) => stored === p || stored?.startsWith(`${p}/`))
  return stored && allowed ? stored : '/profile'
}

/** /admin and the /directory routes that redirect there. */
export function canOpenAdminArea(role: UserRole | null | undefined): boolean {
  return Boolean(role) && role !== 'member'
}

/** A Quest Circle or ministry page under /admin. */
export function canOpenRecordPage(
  role: UserRole | null | undefined,
  hasReadPermission: boolean | null,
): boolean {
  return canOpenAdminArea(role) && hasReadPermission === true
}
