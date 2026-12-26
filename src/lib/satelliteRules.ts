// Satellite create and delete refusals. Pure so they are unit-testable;
// src/server/functions/satellites.ts gathers the facts.

import type { UserRole } from './types'

/** Refusal when a satellite-role caller creates or deletes a satellite. */
export const SATELLITE_ROLE_REFUSED = 'Not permitted. An admin manages satellites.'

export const SATELLITE_HAS_MEMBERS = 'Satellite has members. Move them first.'
export const SATELLITE_HAS_CIRCLES = 'Satellite has Quest Circles. Move them first.'

/** A satellite-role account is scoped to its own satellite: no create, no delete. */
export function satelliteManageBlockReason(role: UserRole): string | null {
  return role === 'satellite' ? SATELLITE_ROLE_REFUSED : null
}

/** Why deleting a satellite is refused, or null when it is empty. */
export function satelliteDeleteBlockReason(counts: { members: number; circles: number }): string | null {
  if (counts.members > 0) return SATELLITE_HAS_MEMBERS
  if (counts.circles > 0) return SATELLITE_HAS_CIRCLES
  return null
}
