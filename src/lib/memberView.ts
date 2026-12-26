// What a caller may see of a member row. A caller with members.read, or the
// owner of the record, gets the full row; any other linked account gets the
// limited fields; an unlinked account gets nothing.

export interface MemberAccess {
  canReadAll: boolean
  ownMemberId: string | null
}

export const LIMITED_MEMBER_FIELDS = [
  'id',
  'name',
  'first_name',
  'middle_name',
  'last_name',
  'suffix',
  'photo_url',
  'satellite_id',
  'satellite',
] as const

export function hasNoMemberAccess(access: MemberAccess): boolean {
  return !access.canReadAll && !access.ownMemberId
}

export function canSeeFullMember(access: MemberAccess, memberId: string): boolean {
  return access.canReadAll || access.ownMemberId === memberId
}

export function toMemberView<T extends { id: string }>(row: T, access: MemberAccess): T | null {
  if (hasNoMemberAccess(access)) return null
  if (canSeeFullMember(access, row.id)) return row
  const source = row as unknown as Record<string, unknown>
  return Object.fromEntries(
    LIMITED_MEMBER_FIELDS.filter((key) => key in source).map((key) => [key, source[key]]),
  ) as unknown as T
}

export function toMemberViews<T extends { id: string }>(rows: T[], access: MemberAccess): T[] {
  return rows.flatMap((row) => toMemberView(row, access) ?? [])
}

/** A member's giving total: null without finances.read. */
export function givingTotalFor(canReadFinances: boolean, total: number | undefined): number | null {
  return canReadFinances ? (total ?? 0) : null
}

/** Circles as the caller may see them: meeting_location needs members.read. */
export function toCircleListView<T extends object>(groups: T[], access: MemberAccess): T[] {
  if (access.canReadAll) return groups
  return groups.map((group) => {
    const copy = { ...group } as T & { meeting_location?: unknown }
    delete copy.meeting_location
    return copy
  })
}

/** One circle with its people, limited the same way as member reads. */
export function toCircleView<T extends object>(group: T, access: MemberAccess): T {
  if (access.canReadAll) return group
  const source = group as unknown as {
    leader?: { id: string } | null
    co_leader?: { id: string } | null
    members?: { member: { id: string } | null }[] | null
  }
  const person = (row: { id: string } | null | undefined) => (row ? toMemberView(row, access) : null)
  return {
    ...toCircleListView([group], access)[0],
    leader: person(source.leader),
    co_leader: person(source.co_leader),
    members: (source.members ?? []).flatMap((row) => {
      const member = person(row.member)
      return member ? [{ ...row, member }] : []
    }),
  }
}
