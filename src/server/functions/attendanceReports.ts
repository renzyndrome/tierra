// Quest Laguna - Service Attendance reports
//
// Spreadsheet export data and the church-wide review of unmatched check-in
// names. Same access model as attendance.ts: service-role admin client behind
// requirePermission on 'registration.*'. Every whole-table read is paged
// (PostgREST caps a plain select at 1000 rows).

import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { createServerAdminClient } from '../../lib/supabase'
import { requirePermission } from './_authGuard'
import { fetchAllPages } from '../../lib/fetchAllPages'
import { MATCH_SIMILARITY_THRESHOLD } from '../../lib/constants'
import {
  groupPendingNames,
  suggestMembersForName,
  type AttendanceExportData,
  type ExportRecord,
  type NameGroup,
  type NameLinkRow,
  type NameSuggestionReason,
  type PendingNameRow,
} from '../../lib/attendanceReport'
import type { CheckinMethod, MatchStatus } from '../../lib/types'

type AdminClient = ReturnType<typeof createServerAdminClient>

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalid. Format: YYYY-MM-DD.')

// Most name groups to hold in one bulk link request.
const MAX_GROUP_RECORDS = 500
// Trigram look-ups run in batches so a long queue does not open hundreds of
// connections at once.
const FUZZY_BATCH_SIZE = 20
// Ids per `in` filter: keeps the request URL well under gateway limits.
const ID_CHUNK_SIZE = 100

function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

interface DirectoryRow {
  id: string
  name: string
  phone: string | null
  email: string | null
  satellite_id: string | null
  is_archived: boolean | null
}

async function loadAllMembers(admin: AdminClient): Promise<DirectoryRow[]> {
  const { rows, error } = await fetchAllPages<DirectoryRow>((from, to) =>
    admin
      .from('members')
      .select('id, name, phone, email, satellite_id, is_archived')
      .order('id')
      .range(from, to) as unknown as PromiseLike<{ data: DirectoryRow[] | null; error: unknown }>,
  )
  if (error) {
    console.error('Error loading members for attendance report:', error)
    throw new Error('Failed to load members')
  }
  return rows
}

async function loadSatelliteNames(admin: AdminClient): Promise<Map<string, string>> {
  const { data, error } = await admin.from('satellites').select('id, name')
  if (error) {
    console.error('Error loading satellites for attendance report:', error)
    throw new Error('Failed to load satellites')
  }
  return new Map((data ?? []).map((s) => [s.id as string, s.name as string]))
}

// ============================================
// EXPORT
// ============================================

const exportSchema = z.object({
  accessToken: z.string(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  serviceTypeId: z.string().uuid().optional(),
  satelliteId: z.string().uuid().optional(),
})

interface SessionRow {
  id: string
  session_date: string
  title: string | null
  satellite_id: string | null
  service_type: { name: string } | null
}

interface RecordRow {
  id: string
  session_id: string
  member_id: string | null
  raw_name: string | null
  match_status: string
  checkin_method: string
  is_first_timer: boolean | null
  invited_by: string | null
  checked_in_at: string
}

// Rows for the attendance spreadsheet: the services in the period and every
// counted check-in at them, with the name on the member record. The browser
// builds the file (see buildAttendanceSheets).
export const getAttendanceExport = createServerFn({ method: 'POST' })
  .inputValidator((data: z.input<typeof exportSchema>) => exportSchema.parse(data))
  .handler(async ({ data }): Promise<AttendanceExportData> => {
    await requirePermission(data.accessToken, 'registration.read')
    const admin = createServerAdminClient()

    const sessionsRead = await fetchAllPages<SessionRow>((from, to) => {
      let q = admin
        .from('service_sessions')
        .select(
          'id, session_date, title, satellite_id, service_type:service_types!service_sessions_service_type_id_fkey(name)',
        )
      if (data.from) q = q.gte('session_date', data.from)
      if (data.to) q = q.lte('session_date', data.to)
      if (data.serviceTypeId) q = q.eq('service_type_id', data.serviceTypeId)
      if (data.satelliteId) q = q.eq('satellite_id', data.satelliteId)
      return q.order('session_date').order('id').range(from, to) as unknown as PromiseLike<{
        data: SessionRow[] | null
        error: unknown
      }>
    })
    if (sessionsRead.error) {
      console.error('Error loading sessions for export:', sessionsRead.error)
      throw new Error('Failed to load services')
    }

    const recordsRead = await fetchAllPages<RecordRow>((from, to) =>
      admin
        .from('attendance_records')
        .select('id, session_id, member_id, raw_name, match_status, checkin_method, is_first_timer, invited_by, checked_in_at')
        .neq('match_status', 'ignored')
        .order('id')
        .range(from, to) as unknown as PromiseLike<{ data: RecordRow[] | null; error: unknown }>,
    )
    if (recordsRead.error) {
      console.error('Error loading check-ins for export:', recordsRead.error)
      throw new Error('Failed to load check-ins')
    }

    const [members, satName] = await Promise.all([loadAllMembers(admin), loadSatelliteNames(admin)])
    const memberById = new Map(members.map((m) => [m.id, m]))

    const sessionIds = new Set(sessionsRead.rows.map((s) => s.id))
    const records: ExportRecord[] = recordsRead.rows
      .filter((r) => sessionIds.has(r.session_id))
      .map((r) => {
        const member = r.member_id ? memberById.get(r.member_id) : undefined
        return {
          id: r.id,
          session_id: r.session_id,
          member_id: r.member_id,
          member_name: member?.name ?? null,
          member_satellite: member?.satellite_id ? satName.get(member.satellite_id) ?? null : null,
          raw_name: r.raw_name,
          match_status: r.match_status as MatchStatus,
          checkin_method: r.checkin_method as CheckinMethod,
          // Only the answer staff recorded. Check-ins began in 2026, so "first
          // check-in on record" would mark long-time members as first-timers.
          is_first_timer: r.is_first_timer === true,
          invited_by: r.invited_by,
          checked_in_at: r.checked_in_at,
        }
      })

    return {
      from: data.from ?? null,
      to: data.to ?? null,
      sessions: sessionsRead.rows.map((s) => ({
        id: s.id,
        session_date: s.session_date,
        service_name: s.service_type?.name ?? 'Service',
        satellite_name: s.satellite_id ? satName.get(s.satellite_id) ?? null : null,
        title: s.title,
      })),
      records,
    }
  })

// ============================================
// NAME MATCHING (church-wide review of unmatched names)
// ============================================

export interface NameGroupSuggestion {
  id: string
  name: string
  satellite_name: string | null
  reasons: NameSuggestionReason[]
  score: number
}

export interface NameGroupWithSuggestions extends NameGroup {
  suggestions: NameGroupSuggestion[]
}

interface PendingRow {
  id: string
  session_id: string
  raw_name: string | null
  raw_email: string | null
  session: { session_date: string; service_type: { name: string } | null } | null
}

async function fuzzyIds(admin: AdminClient, name: string): Promise<{ id: string; sim: number }[]> {
  const { data, error } = await admin.rpc('search_members_similar', {
    q: name,
    threshold: MATCH_SIMILARITY_THRESHOLD,
    max_results: 5,
  })
  if (error) {
    console.error('Error fetching look-alike members:', error)
    return []
  }
  return ((data ?? []) as { id: string; sim: number }[]).map((c) => ({ id: c.id, sim: c.sim }))
}

// Every unmatched check-in across all services, grouped by typed name, with
// members to suggest for each group.
export const getNameGroups = createServerFn({ method: 'POST' })
  .inputValidator((input: { accessToken: string }) => z.object({ accessToken: z.string() }).parse(input))
  .handler(async ({ data }): Promise<NameGroupWithSuggestions[]> => {
    await requirePermission(data.accessToken, 'registration.write')
    const admin = createServerAdminClient()

    const pendingRead = await fetchAllPages<PendingRow>((from, to) =>
      admin
        .from('attendance_records')
        .select(
          'id, session_id, raw_name, raw_email, session:service_sessions!attendance_records_session_id_fkey(session_date, service_type:service_types!service_sessions_service_type_id_fkey(name))',
        )
        .eq('match_status', 'pending')
        .is('member_id', null)
        .order('id')
        .range(from, to) as unknown as PromiseLike<{ data: PendingRow[] | null; error: unknown }>,
    )
    if (pendingRead.error) {
      console.error('Error loading unmatched check-ins:', pendingRead.error)
      throw new Error('Failed to load unmatched names')
    }
    const rows: PendingNameRow[] = pendingRead.rows.map((r) => ({
      id: r.id,
      session_id: r.session_id,
      raw_name: r.raw_name,
      raw_email: r.raw_email,
      session_date: r.session?.session_date ?? '',
      service_name: r.session?.service_type?.name ?? 'Service',
    }))
    const groups = groupPendingNames(rows)
    if (groups.length === 0) return []

    // Links staff made before: the source of learned informal names.
    const historyRead = await fetchAllPages<NameLinkRow>((from, to) =>
      admin
        .from('attendance_records')
        .select('raw_name, member_id')
        .eq('match_status', 'confirmed')
        .not('member_id', 'is', null)
        .not('raw_name', 'is', null)
        .order('id')
        .range(from, to) as unknown as PromiseLike<{ data: NameLinkRow[] | null; error: unknown }>,
    )
    if (historyRead.error) {
      console.error('Error loading earlier name links:', historyRead.error)
      throw new Error('Failed to load unmatched names')
    }

    const [members, satName] = await Promise.all([loadAllMembers(admin), loadSatelliteNames(admin)])
    const directory = members.filter((m) => m.is_archived !== true)

    const fuzzy: { id: string; sim: number }[][] = []
    for (let i = 0; i < groups.length; i += FUZZY_BATCH_SIZE) {
      const batch = groups.slice(i, i + FUZZY_BATCH_SIZE)
      fuzzy.push(...(await Promise.all(batch.map((g) => fuzzyIds(admin, g.displayName)))))
    }

    return groups.map((group, i) => ({
      ...group,
      suggestions: suggestMembersForName(group, directory, historyRead.rows, fuzzy[i] ?? []).map((s) => ({
        id: s.person.id,
        name: s.person.name,
        satellite_name: s.person.satellite_id ? satName.get(s.person.satellite_id) ?? null : null,
        reasons: s.reasons,
        score: s.score,
      })),
    }))
  })

const linkGroupSchema = z.object({
  accessToken: z.string(),
  recordIds: z.array(z.string().uuid()).min(1).max(MAX_GROUP_RECORDS),
  memberId: z.string().uuid(),
})

export interface LinkNameGroupResult {
  // Check-ins now linked to the member.
  linked: number
  // The member was already checked in to that service: marked as a duplicate.
  duplicates: number
  // No longer unmatched (another staff member handled them first).
  skipped: number
}

// Link every still-unmatched check-in of one typed name to a member. Follows
// confirmMatch: a service the member is already checked in to keeps its
// existing record and this one is marked a duplicate.
export const linkNameGroup = createServerFn({ method: 'POST' })
  .inputValidator((input: z.input<typeof linkGroupSchema>) => linkGroupSchema.parse(input))
  .handler(async ({ data }): Promise<LinkNameGroupResult> => {
    const caller = await requirePermission(data.accessToken, 'registration.write')
    const admin = createServerAdminClient()

    const { data: member, error: memberErr } = await admin
      .from('members')
      .select('id, is_archived')
      .eq('id', data.memberId)
      .maybeSingle()
    if (memberErr || !member) throw new Error('Member not found')
    if (member.is_archived === true) throw new Error('Member archived. Restore the member or choose another.')

    const recordIds = [...new Set(data.recordIds)]
    const rows: { id: string; session_id: string; checked_in_at: string }[] = []
    for (const ids of chunk(recordIds, ID_CHUNK_SIZE)) {
      const { data: pending, error: pendingErr } = await admin
        .from('attendance_records')
        .select('id, session_id, checked_in_at')
        .in('id', ids)
        .eq('match_status', 'pending')
        .is('member_id', null)
      if (pendingErr) {
        console.error('Error loading check-ins to link:', pendingErr)
        throw new Error('Failed to link check-ins')
      }
      rows.push(...((pending ?? []) as { id: string; session_id: string; checked_in_at: string }[]))
    }
    rows.sort((a, b) => a.checked_in_at.localeCompare(b.checked_in_at))
    if (rows.length === 0) return { linked: 0, duplicates: 0, skipped: recordIds.length }

    const taken = new Set<string>()
    for (const sessionIds of chunk([...new Set(rows.map((r) => r.session_id))], ID_CHUNK_SIZE)) {
      const { data: existing, error: existingErr } = await admin
        .from('attendance_records')
        .select('session_id')
        .eq('member_id', data.memberId)
        .in('session_id', sessionIds)
      if (existingErr) {
        console.error('Error checking existing check-ins:', existingErr)
        throw new Error('Failed to link check-ins')
      }
      for (const r of existing ?? []) taken.add(r.session_id as string)
    }

    // Update one still-unmatched row; the count is 0 when another staff member
    // handled it first.
    const update = (id: string, duplicate: boolean) =>
      admin
        .from('attendance_records')
        .update(
          duplicate
            ? { match_status: 'ignored', note: 'Duplicate of an existing check-in', matched_by: caller.userId }
            : { member_id: data.memberId, match_status: 'confirmed', matched_by: caller.userId },
        )
        .eq('id', id)
        .eq('match_status', 'pending')
        .is('member_id', null)
        .select('id')

    let linked = 0
    let duplicates = 0
    let skipped = recordIds.length - rows.length
    for (const row of rows) {
      let duplicate = taken.has(row.session_id)
      let res = await update(row.id, duplicate)
      // 23505: the member checked in to this service after the read above.
      if (res.error?.code === '23505' && !duplicate) {
        duplicate = true
        taken.add(row.session_id)
        res = await update(row.id, true)
      }
      if (res.error) {
        console.error('Error linking check-in:', res.error)
        throw new Error(`Failed to link check-ins. Linked before the failure: ${linked}. Reload the page.`)
      }
      if ((res.data ?? []).length !== 1) {
        skipped += 1
      } else if (duplicate) {
        duplicates += 1
      } else {
        linked += 1
        taken.add(row.session_id)
      }
    }
    return { linked, duplicates, skipped }
  })
