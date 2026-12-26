// Quest Laguna - Service Attendance: follow-up lists (read only)
//
// Guarded by 'registration.read' like the other attendance reads. Phone and
// email are read only for a caller who also holds members.read. Multi-row
// reads are paged (PostgREST caps a plain select at 1000 rows).

import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { createServerAdminClient } from '../../lib/supabase'
import { callerHasPermission, requirePermission } from './_authGuard'
import { fetchAllPages, type PageResult } from '../../lib/fetchAllPages'
import { churchToday } from '../../lib/sessionSchedule'
import {
  ABSENT_WEEKS,
  absentWindow,
  buildAbsent,
  buildFirstTimers,
  defaultRange,
  type AbsentRow,
  type FirstTimerRow,
  type FollowUpMember,
  type FollowUpMembership,
  type FollowUpRecord,
} from '../../lib/followUp'

const LOAD_FAILED = 'List not loaded. Retry.'

type Admin = ReturnType<typeof createServerAdminClient>

async function readAll<T>(label: string, page: (from: number, to: number) => unknown): Promise<T[]> {
  const read = await fetchAllPages<T>((from, to) => page(from, to) as PromiseLike<PageResult<T>>)
  if (read.error) {
    console.error(`Error loading ${label}:`, read.error)
    throw new Error(LOAD_FAILED)
  }
  return read.rows
}

// Every counted check-in at a service dated `since` or later.
async function readRecords(admin: Admin, since: string, canSeeContact: boolean): Promise<FollowUpRecord[]> {
  const columns = [
    'id, session_id, member_id, raw_name, invited_by, is_first_timer, match_status',
    ...(canSeeContact ? ['raw_phone, raw_email'] : []),
    'session:service_sessions!attendance_records_session_id_fkey!inner(session_date)',
  ].join(', ')
  const rows = await readAll<Omit<FollowUpRecord, 'session_date'> & { session: { session_date: string } }>(
    'follow-up check-ins',
    (from, to) =>
      admin
        .from('attendance_records')
        .select(columns)
        .neq('match_status', 'ignored')
        .gte('session.session_date', since)
        .order('id')
        .range(from, to),
  )
  return rows.map(({ session, ...row }) => ({ ...row, session_date: session.session_date }))
}

function readMembers(admin: Admin, canSeeContact: boolean): Promise<FollowUpMember[]> {
  const columns = canSeeContact ? 'id, name, is_archived, phone, email' : 'id, name, is_archived'
  return readAll<FollowUpMember>('members', (from, to) =>
    admin.from('members').select(columns).order('id').range(from, to),
  )
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalid. Format: YYYY-MM-DD.')

const firstTimerSchema = z.object({
  accessToken: z.string(),
  from: isoDate.optional(),
  to: isoDate.optional(),
})

export const getFirstTimers = createServerFn({ method: 'POST' })
  .inputValidator((data: z.input<typeof firstTimerSchema>) => firstTimerSchema.parse(data))
  .handler(async ({ data }): Promise<{ canSeeContact: boolean; rows: FirstTimerRow[] }> => {
    const caller = await requirePermission(data.accessToken, 'registration.read')
    const canSeeContact = await callerHasPermission(caller, 'members.read')
    const admin = createServerAdminClient()
    const fallback = defaultRange(churchToday())
    const range = { from: data.from ?? fallback.from, to: data.to ?? fallback.to }

    const [records, members] = await Promise.all([
      readRecords(admin, range.from, canSeeContact),
      readMembers(admin, canSeeContact),
    ])
    return { canSeeContact, rows: buildFirstTimers(records, members, range, canSeeContact) }
  })

const absentSchema = z.object({
  accessToken: z.string(),
  weeks: z.union(ABSENT_WEEKS.map((w) => z.literal(w))),
})

export const getAbsentMembers = createServerFn({ method: 'POST' })
  .inputValidator((data: z.input<typeof absentSchema>) => absentSchema.parse(data))
  .handler(async ({ data }): Promise<{ canSeeContact: boolean; rows: AbsentRow[] }> => {
    const caller = await requirePermission(data.accessToken, 'registration.read')
    const canSeeContact = await callerHasPermission(caller, 'members.read')
    const admin = createServerAdminClient()
    const today = churchToday()

    const [records, members, memberships] = await Promise.all([
      readRecords(admin, absentWindow(today, data.weeks).from, canSeeContact),
      readMembers(admin, canSeeContact),
      readAll<FollowUpMembership>('circle memberships', (from, to) =>
        admin
          .from('member_cell_groups')
          .select(
            'member_id, cell_group:cell_groups(name, is_active, is_team, leader:members!cell_groups_leader_id_fkey(name))',
          )
          .not('is_active', 'is', false)
          .order('id')
          .range(from, to),
      ),
    ])
    return { canSeeContact, rows: buildAbsent(records, members, memberships, today, data.weeks, canSeeContact) }
  })
