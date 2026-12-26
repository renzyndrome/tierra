// Quest Laguna - Service Attendance: per-service attendee lists (read only)
//
// Same access model as attendance.ts: service-role admin client behind
// requirePermission on 'registration.read'. Multi-row reads are paged
// (PostgREST caps a plain select at 1000 rows). No phone or email is returned.

import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { createServerAdminClient } from '../../lib/supabase'
import { requirePermission } from './_authGuard'
import { fetchAllPages } from '../../lib/fetchAllPages'
import type { AttendeeRow, ServiceListItem } from '../../lib/attendeeTable'
import type { CheckinMethod, MatchStatus } from '../../lib/types'

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalid. Format: YYYY-MM-DD.')

const SESSION_SELECT =
  'id, session_date, title, satellite_id, is_open, service_type:service_types!service_sessions_service_type_id_fkey(name), satellite:satellites!service_sessions_satellite_id_fkey(name)'

interface SessionRow {
  id: string
  session_date: string
  title: string | null
  satellite_id: string | null
  is_open: boolean
  service_type: { name: string } | null
  satellite: { name: string } | null
}

interface CountRow {
  session_id: string
  member_id: string | null
}

interface AttendeeRecordRow {
  id: string
  member_id: string | null
  raw_name: string | null
  match_status: string
  checkin_method: string
  is_first_timer: boolean | null
  invited_by: string | null
  checked_in_at: string
  member: { id: string; name: string; satellite_id: string | null } | null
}

interface Counts {
  attendance: number
  in_records: number
  not_in_records: number
}

const NO_COUNTS: Counts = { attendance: 0, in_records: 0, not_in_records: 0 }

function addCheckin(counts: Counts, memberId: string | null): Counts {
  return {
    attendance: counts.attendance + 1,
    in_records: counts.in_records + (memberId ? 1 : 0),
    not_in_records: counts.not_in_records + (memberId ? 0 : 1),
  }
}

function toListItem(session: SessionRow, counts: Counts): ServiceListItem {
  return {
    id: session.id,
    session_date: session.session_date,
    service_name: session.service_type?.name ?? 'Service',
    satellite_name: session.satellite?.name ?? null,
    title: session.title,
    is_open: session.is_open,
    ...counts,
  }
}

const listSchema = z.object({
  accessToken: z.string(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  serviceTypeId: z.string().uuid().optional(),
  satelliteId: z.string().uuid().optional(),
})

// Services in the period, newest first, each with its counted check-ins.
export const getServiceList = createServerFn({ method: 'POST' })
  .inputValidator((data: z.input<typeof listSchema>) => listSchema.parse(data))
  .handler(async ({ data }): Promise<ServiceListItem[]> => {
    await requirePermission(data.accessToken, 'registration.read')
    const admin = createServerAdminClient()

    const sessionsRead = await fetchAllPages<SessionRow>((from, to) => {
      let q = admin.from('service_sessions').select(SESSION_SELECT)
      if (data.from) q = q.gte('session_date', data.from)
      if (data.to) q = q.lte('session_date', data.to)
      if (data.serviceTypeId) q = q.eq('service_type_id', data.serviceTypeId)
      if (data.satelliteId) q = q.eq('satellite_id', data.satelliteId)
      return q
        .order('session_date', { ascending: false })
        .order('id')
        .range(from, to) as unknown as PromiseLike<{ data: SessionRow[] | null; error: unknown }>
    })
    if (sessionsRead.error) {
      console.error('Error loading service list:', sessionsRead.error)
      throw new Error('Failed to load services')
    }
    if (sessionsRead.rows.length === 0) return []

    const recordsRead = await fetchAllPages<CountRow>((from, to) =>
      admin
        .from('attendance_records')
        .select('session_id, member_id')
        .neq('match_status', 'ignored')
        .order('id')
        .range(from, to) as unknown as PromiseLike<{ data: CountRow[] | null; error: unknown }>,
    )
    if (recordsRead.error) {
      console.error('Error loading check-in counts:', recordsRead.error)
      throw new Error('Failed to load check-ins')
    }

    const countsBySession = new Map<string, Counts>()
    for (const r of recordsRead.rows) {
      countsBySession.set(r.session_id, addCheckin(countsBySession.get(r.session_id) ?? NO_COUNTS, r.member_id))
    }

    return sessionsRead.rows.map((s) => toListItem(s, countsBySession.get(s.id) ?? NO_COUNTS))
  })

const attendeesSchema = z.object({
  accessToken: z.string(),
  sessionId: z.string().uuid(),
})

// One service and every counted check-in at it.
export const getServiceAttendees = createServerFn({ method: 'POST' })
  .inputValidator((data: z.input<typeof attendeesSchema>) => attendeesSchema.parse(data))
  .handler(async ({ data }): Promise<{ service: ServiceListItem; attendees: AttendeeRow[] }> => {
    await requirePermission(data.accessToken, 'registration.read')
    const admin = createServerAdminClient()

    const sessionRead = (await admin
      .from('service_sessions')
      .select(SESSION_SELECT)
      .eq('id', data.sessionId)
      .maybeSingle()) as unknown as { data: SessionRow | null; error: unknown }
    if (sessionRead.error) {
      console.error('Error loading service:', sessionRead.error)
      throw new Error('Failed to load service')
    }
    const session = sessionRead.data
    if (!session) throw new Error('Service not found')

    const [recordsRead, satellitesRead] = await Promise.all([
      fetchAllPages<AttendeeRecordRow>((from, to) =>
        admin
          .from('attendance_records')
          .select(
            'id, member_id, raw_name, match_status, checkin_method, is_first_timer, invited_by, checked_in_at, member:members!attendance_records_member_id_fkey(id, name, satellite_id)',
          )
          .eq('session_id', data.sessionId)
          .neq('match_status', 'ignored')
          .order('checked_in_at')
          .order('id')
          .range(from, to) as unknown as PromiseLike<{ data: AttendeeRecordRow[] | null; error: unknown }>,
      ),
      admin.from('satellites').select('id, name'),
    ])
    if (recordsRead.error) {
      console.error('Error loading attendees:', recordsRead.error)
      throw new Error('Failed to load check-ins')
    }
    if (satellitesRead.error) {
      console.error('Error loading satellites for attendees:', satellitesRead.error)
      throw new Error('Failed to load satellites')
    }
    const satellites = (satellitesRead.data ?? []) as unknown as { id: string; name: string }[]
    const satelliteName = new Map(satellites.map((s) => [s.id, s.name]))

    const attendees: AttendeeRow[] = recordsRead.rows.map((r) => {
      const typedName = r.raw_name?.trim() || null
      const satelliteId = r.member?.satellite_id
      return {
        id: r.id,
        member_id: r.member_id,
        name: r.member?.name || typedName || 'Unnamed',
        typed_name: typedName,
        in_records: r.member_id !== null,
        satellite_name: satelliteId ? satelliteName.get(satelliteId) ?? null : null,
        status: r.match_status as MatchStatus,
        method: r.checkin_method as CheckinMethod,
        // Only the answer staff recorded, as in the attendance export.
        is_first_timer: r.is_first_timer === true,
        invited_by: r.invited_by,
        checked_in_at: r.checked_in_at,
      }
    })

    const counts = attendees.reduce((sum, a) => addCheckin(sum, a.member_id), NO_COUNTS)
    return { service: toListItem(session, counts), attendees }
  })
