// Row shapes for member self-registration at check-in.
// Tables: member_devices, member_registrations (service role only).

export type RegistrationStatus = 'pending' | 'linked' | 'rejected'

/** A remembered phone. Only the hash of its key is stored. */
export interface MemberDevice {
  id: string
  key_hash: string
  member_id: string | null
  label: string | null
  created_at: string
  last_seen_at: string | null
  revoked_at: string | null
}

/** One submitted registration form. */
export interface MemberRegistration {
  id: string
  device_id: string | null
  session_id: string | null
  first_name: string
  last_name: string
  birthday_month: number
  birthday_day: number
  birth_year: number | null
  phone: string
  email: string
  satellite_id: string | null
  cell_group_id: string | null
  discipler_name: string | null
  ministry_ids: string[]
  year_joined: number | null
  status: RegistrationStatus
  matched_member_id: string | null
  top_score: number | null
  auto_linked: boolean
  resolved_by: string | null
  resolved_at: string | null
  note: string | null
  created_at: string
  updated_at: string
}

/** A member record offered to the approver, with the evidence behind its score. */
export interface RegistrationCandidate {
  id: string
  name: string
  satellite_name: string | null
  score: number
  reasons: string[]
  /** True when another phone or account already uses this record. */
  already_linked: boolean
}
