// Which satellite self-service onboarding may write. The chosen value comes
// from the client, so it never replaces a satellite already on record.

import type { UserRole } from './types'

export function accountSatelliteId(
  role: UserRole,
  current: string | null,
  chosen: string,
): string | null {
  if (current) return current
  return role === 'member' ? chosen : null
}

export function memberSatelliteId(
  onRecord: string | null,
  account: string | null,
  chosen: string,
): string {
  return onRecord ?? account ?? chosen
}
