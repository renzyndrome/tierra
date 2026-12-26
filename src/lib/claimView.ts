// What an approver is allowed to see on a claim candidate.

import type { ClaimCandidateView } from './types'

export interface ClaimViewerAccess {
  /** finances.read */
  giving: boolean
  /** members.read */
  contacts: boolean
}

export function maskEmail(email: string | null): string | null {
  if (!email) return null
  const [local, domain] = email.trim().split('@')
  return local && domain ? `${local[0]}***@${domain}` : '***'
}

export function maskPhone(phone: string | null): string | null {
  if (!phone) return null
  const digits = phone.replace(/\D/g, '')
  return digits.length > 4 ? `***${digits.slice(-4)}` : '***'
}

/**
 * Copy of a candidate for one viewer: contacts masked without members.read,
 * giving_total left out without finances.read.
 */
export function candidateForViewer(
  candidate: ClaimCandidateView,
  access: ClaimViewerAccess,
): ClaimCandidateView {
  const { giving_total, ...rest } = candidate
  const view = {
    ...rest,
    email: access.contacts ? rest.email : maskEmail(rest.email),
    phone: access.contacts ? rest.phone : maskPhone(rest.phone),
    ...(access.giving ? { giving_total } : {}),
  }
  // The shared type declares giving_total as required.
  return view as ClaimCandidateView
}
