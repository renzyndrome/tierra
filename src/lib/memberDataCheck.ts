// Gaps in active member records, for /admin/members/data-check. Pure.

export const GAP_KEYS = ['no_contact', 'no_circle', 'no_discipler', 'no_birthday', 'name_pending'] as const
export type GapKey = (typeof GAP_KEYS)[number]

export const GAP_LABELS: Record<GapKey, string> = {
  no_contact: 'No contact',
  no_circle: 'No Quest Circle',
  no_discipler: 'No discipler',
  no_birthday: 'No birthday',
  name_pending: 'Name review pending',
}

export interface DataCheckMember {
  id: string
  name: string
  phone: string | null
  email: string | null
  birthday: string | null
  discipler_id: string | null
  name_parts_status: string | null
  is_archived: boolean | null
}

export interface DataCheckCircle {
  id: string
  leader_id: string | null
  co_leader_id: string | null
  is_active: boolean | null
  is_team: boolean | null
}

export interface DataCheckMembership {
  member_id: string
  cell_group_id: string
  is_active: boolean | null
}

export interface DataCheckRow {
  id: string
  name: string
  gaps: GapKey[]
}

/** Active members with at least one gap, by name. */
export function buildDataCheck(
  members: readonly DataCheckMember[],
  circles: readonly DataCheckCircle[],
  memberships: readonly DataCheckMembership[],
): DataCheckRow[] {
  // null reads as active; teams are not Quest Circles.
  const live = circles.filter((c) => c.is_active !== false && c.is_team !== true)
  const liveIds = new Set(live.map((c) => c.id))
  const inCircle = new Set([
    ...memberships.filter((m) => m.is_active !== false && liveIds.has(m.cell_group_id)).map((m) => m.member_id),
    ...live.flatMap((c) => [c.leader_id, c.co_leader_id]),
  ])

  const checks: Record<GapKey, (m: DataCheckMember) => boolean> = {
    no_contact: (m) => !m.phone?.trim() && !m.email?.trim(),
    no_circle: (m) => !inCircle.has(m.id),
    no_discipler: (m) => !m.discipler_id,
    no_birthday: (m) => !m.birthday,
    name_pending: (m) => (m.name_parts_status ?? 'pending') === 'pending',
  }

  return members
    .filter((m) => m.is_archived !== true)
    .map((m) => ({ id: m.id, name: m.name, gaps: GAP_KEYS.filter((key) => checks[key](m)) }))
    .filter((row) => row.gaps.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name))
}
