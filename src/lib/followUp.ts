// Follow-up lists (first-timers, absent members) and the table helpers the
// follow-up and data check pages share. Pure: the server functions read the
// rows, these decide what is listed.

import { normalizeName } from './nameMatch'
import type { MatchStatus } from './types'

export const ABSENT_WEEKS = [3, 4, 6] as const
export type AbsentWeeks = (typeof ABSENT_WEEKS)[number]

/** Services needed in the window before the cut-off. */
export const ABSENT_MIN_SERVICES = 3
const ABSENT_WINDOW_WEEKS = 12
const FIRST_TIMER_WEEKS = 8

export interface FollowUpRecord {
  id: string
  session_id: string
  session_date: string
  member_id: string | null
  raw_name: string | null
  raw_phone?: string | null
  raw_email?: string | null
  invited_by: string | null
  is_first_timer: boolean | null
  match_status: MatchStatus
}

export interface FollowUpMember {
  id: string
  name: string
  phone?: string | null
  email?: string | null
  is_archived: boolean | null
}

export interface FollowUpMembership {
  member_id: string
  cell_group: {
    name: string
    is_active: boolean | null
    is_team: boolean | null
    leader: { name: string } | null
  } | null
}

// phone and email are absent, not blank, for a caller without members.read.
interface Contact {
  phone?: string | null
  email?: string | null
}

export interface FirstTimerRow extends Contact {
  id: string
  member_id: string | null
  name: string
  service_date: string
  invited_by: string | null
  times_since: number
}

export interface AbsentRow extends Contact {
  id: string
  member_id: string
  name: string
  last_seen: string
  services: number
  circle: string | null
  leader: string | null
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export function defaultRange(today: string): { from: string; to: string } {
  return { from: addDays(today, 1 - FIRST_TIMER_WEEKS * 7), to: today }
}

/** Services after `from` up to `cutoff` count; any service after `cutoff` clears. */
export function absentWindow(today: string, weeks: AbsentWeeks): { from: string; cutoff: string } {
  const cutoff = addDays(today, -weeks * 7)
  return { from: addDays(cutoff, -ABSENT_WINDOW_WEEKS * 7), cutoff }
}

// A member by id; a visitor with no record by typed name.
function personKey(record: FollowUpRecord): string {
  if (record.member_id) return `m:${record.member_id}`
  const name = normalizeName(record.raw_name)
  return name ? `n:${name}` : `r:${record.id}`
}

function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const key = keyOf(item)
    const group = groups.get(key)
    if (group) group.push(item)
    else groups.set(key, [item])
  }
  return groups
}

const counted = (records: readonly FollowUpRecord[]) => records.filter((r) => r.match_status !== 'ignored')

export function buildFirstTimers(
  records: readonly FollowUpRecord[],
  members: readonly FollowUpMember[],
  range: { from: string; to: string },
  canSeeContact: boolean,
): FirstTimerRow[] {
  const byId = new Map(members.map((m) => [m.id, m]))
  const kept = counted(records)
  const byPerson = groupBy(kept, personKey)

  return kept
    .filter((r) => r.is_first_timer === true && r.session_date >= range.from && r.session_date <= range.to)
    .map((r) => {
      const member = r.member_id ? byId.get(r.member_id) : undefined
      const later = (byPerson.get(personKey(r)) ?? []).filter((o) => o.session_date > r.session_date)
      return {
        id: r.id,
        member_id: r.member_id,
        name: member?.name ?? r.raw_name ?? '',
        service_date: r.session_date,
        invited_by: r.invited_by,
        times_since: new Set(later.map((o) => o.session_id)).size,
        ...(canSeeContact
          ? { phone: member?.phone || r.raw_phone || null, email: member?.email || r.raw_email || null }
          : {}),
      }
    })
    .sort((a, b) => b.service_date.localeCompare(a.service_date) || a.name.localeCompare(b.name))
}

export function buildAbsent(
  records: readonly FollowUpRecord[],
  members: readonly FollowUpMember[],
  memberships: readonly FollowUpMembership[],
  today: string,
  weeks: AbsentWeeks,
  canSeeContact: boolean,
): AbsentRow[] {
  const { from, cutoff } = absentWindow(today, weeks)
  const byMember = groupBy(
    counted(records).filter((r) => r.member_id && r.session_date > from),
    (r) => r.member_id as string,
  )
  const circlesByMember = groupBy(
    memberships.filter((m) => m.cell_group && m.cell_group.is_active !== false && m.cell_group.is_team !== true),
    (m) => m.member_id,
  )

  return members
    .filter((m) => m.is_archived !== true)
    .flatMap((member) => {
      const seen = byMember.get(member.id) ?? []
      if (seen.some((r) => r.session_date > cutoff)) return []
      const services = new Set(seen.map((r) => r.session_id)).size
      if (services < ABSENT_MIN_SERVICES) return []
      const circles = (circlesByMember.get(member.id) ?? []).flatMap((m) => (m.cell_group ? [m.cell_group] : []))
      const join = (names: (string | undefined)[]) => [...new Set(names.filter(Boolean))].join(', ') || null
      return [
        {
          id: member.id,
          member_id: member.id,
          name: member.name,
          last_seen: seen.reduce((latest, r) => (r.session_date > latest ? r.session_date : latest), ''),
          services,
          circle: join(circles.map((c) => c.name)),
          leader: join(circles.map((c) => c.leader?.name)),
          ...(canSeeContact ? { phone: member.phone ?? null, email: member.email ?? null } : {}),
        },
      ]
    })
    .sort((a, b) => b.last_seen.localeCompare(a.last_seen) || a.name.localeCompare(b.name))
}

export type SortDirection = 'asc' | 'desc'

export function searchRows<T>(rows: readonly T[], query: string, keys: readonly (keyof T)[]): T[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return [...rows]
  return rows.filter((row) => keys.some((k) => String(row[k] ?? '').toLowerCase().includes(needle)))
}

/** A sorted copy. Blank values stay last in both directions. */
export function sortRows<T>(rows: readonly T[], key: keyof T, direction: SortDirection): T[] {
  const sign = direction === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => {
    const x = a[key]
    const y = b[key]
    const xBlank = x === null || x === undefined || x === ''
    const yBlank = y === null || y === undefined || y === ''
    if (xBlank || yBlank) return Number(xBlank) - Number(yBlank)
    if (typeof x === 'number' && typeof y === 'number') return (x - y) * sign
    return String(x).localeCompare(String(y)) * sign
  })
}

// Typed names and inviters come from a public form: a cell starting with a
// formula character gets a leading quote so a spreadsheet does not run it.
function csvCell(value: string | number | null | undefined): string {
  const text = String(value ?? '')
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return `"${safe.replace(/"/g, '""')}"`
}

export function toCsv(headers: readonly string[], rows: readonly (string | number | null | undefined)[][]): string {
  return [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\n')
}
