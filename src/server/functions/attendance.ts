// Quest Laguna - Service Attendance Server Functions
//
// Weekly service check-in: session lifecycle, public QR check-in with a
// backend name-matching engine, an admin match-review queue, and analytics.
//
// Every function uses the service-role admin client (the new tables are RLS
// service-role-only) and is gated with requirePermission on 'registration.*',
// except the two PUBLIC check-in endpoints which validate the QR token +
// open-session state instead of an access token.

import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { createServerAdminClient } from '../../lib/supabase'
import { getCaller, requirePermission, callerHasPermission } from './_authGuard'
import {
  resolveMemberMatch,
  nameMatchConfidence,
  searchDirectoryByName,
  findSimilarMembers,
  findEmailMatches,
  findSurnameCandidates,
  normalizeEmail,
  normalizeName,
} from '../../lib/nameMatch'
import { churchToday, isSessionOverdue, acceptsQrCheckin, AUTO_CLOSE_AFTER_DAYS } from '../../lib/sessionSchedule'
import {
  findPropheticSet,
  pickPropheticWord,
  pickFromWordList,
  type PropheticLibrary,
  type PropheticWordList,
} from '../../lib/propheticWord'
import { propheticWordListSchema } from '../../lib/propheticSchemas'
import { loadSetWords, storedWordList } from './_propheticSetStore'
import propheticWords from '../../content/propheticWords.json'
import {
  mergeMatchCandidates,
  applyJevProbabilities,
  canArchiveDuplicateVisitor,
  createdByCheckin,
  buildMemberSuggestions,
} from '../../lib/attendanceResolve'
import { jevMatchProbabilities } from './_jevMatch'
import { walkInStage } from '../../lib/firstTimer'
import { fetchAllPages } from '../../lib/fetchAllPages'
import { learnedNameMember, learnedNameIsUnambiguous } from '../../lib/attendanceReport'
import { hasTypedNameRow, repeatWindowStart, toGuestCheckInResult, type TypedCheckIn } from '../../lib/checkin'
import {
  MATCH_SIMILARITY_THRESHOLD,
  WALK_IN_SIMILAR_THRESHOLD,
  MAX_MATCH_CANDIDATES,
  SUGGEST_BELOW_SEARCH_HITS,
} from '../../lib/constants'
import { checkInAnswers } from '../../lib/registration'
import { memberFirstName, touchDevice } from './memberRegistration'
import type {
  ServiceType,
  ServiceSession,
  ServiceSessionWithRelations,
  AttendanceRecord,
  AttendanceRecordWithMember,
  MatchCandidate,
  PendingMatch,
  CheckinResult,
  AttendanceStats,
  MemberAttendanceSummary,
  MemberAttendanceEntry,
  CheckinMethod,
  CheckinMemberOption,
  WalkInResult,
  CreateFromCheckinResult,
  ConfirmMatchResult,
  MemberSuggestion,
  DiscipleshipStage,
} from '../../lib/types'

// ============================================
// HELPERS
// ============================================

// Lightweight member shape used by the matching engine.
interface LiteMember {
  id: string
  name: string
  phone: string | null
  email: string | null
  satellite_id: string | null
}

// Load the un-archived directory (id, name, phone, email, satellite) for in-memory
// exact/phone matching. The directory is ~200 rows for this church, so a single
// fetch is cheaper and more predictable than per-check-in queries.
async function loadDirectory(
  admin: ReturnType<typeof createServerAdminClient>,
): Promise<LiteMember[]> {
  const { data, error } = await admin
    .from('members')
    .select('id, name, phone, email, satellite_id')
    .eq('is_archived', false)
  if (error) {
    console.error('Error loading member directory:', error)
    throw new Error('Failed to load member directory')
  }
  return (data ?? []) as LiteMember[]
}

// Fetch fuzzy candidate members for a typed name via the trigram RPC.
async function fuzzyCandidates(
  admin: ReturnType<typeof createServerAdminClient>,
  rawName: string | null,
): Promise<MatchCandidate[]> {
  if (!rawName || !rawName.trim()) return []
  const { data, error } = await admin.rpc('search_members_similar', {
    q: rawName,
    threshold: MATCH_SIMILARITY_THRESHOLD,
    max_results: 5,
  })
  if (error) {
    console.error('Error fetching fuzzy candidates:', error)
    return []
  }
  return (data ?? []) as MatchCandidate[]
}

// The member an informal typed name ("SJ") stands for, learned from links
// staff made in the review queue: the same typed name, linked to exactly one
// member, enough times. Null on any doubt or read error, so the check-in
// falls back to the review queue.
async function learnedMemberIdForName(
  admin: ReturnType<typeof createServerAdminClient>,
  rawName: string,
): Promise<string | null> {
  // Every staff link is read and compared by normalized name, so "Jose" and
  // "José" linked to different members count as one ambiguous name.
  const { rows, error } = await fetchAllPages<{ raw_name: string | null; member_id: string | null }>((from, to) =>
    admin
      .from('attendance_records')
      .select('raw_name, member_id')
      .eq('match_status', 'confirmed')
      .not('member_id', 'is', null)
      .not('raw_name', 'is', null)
      .order('id')
      .range(from, to) as unknown as PromiseLike<{
      data: { raw_name: string | null; member_id: string | null }[] | null
      error: unknown
    }>,
  )
  if (error) {
    console.error('Error reading learned names:', error)
    return null
  }
  return learnedNameMember(rawName, rows)
}

// True when this session already has a recent check-in, not ignored, with the
// same typed name, phone, email and inviter. False on a read error, so the
// check-in is still recorded.
async function hasRepeatCheckIn(
  admin: ReturnType<typeof createServerAdminClient>,
  sessionId: string,
  typed: TypedCheckIn,
): Promise<boolean> {
  const since = repeatWindowStart()
  const { rows, error } = await fetchAllPages<TypedCheckIn>((from, to) =>
    admin
      .from('attendance_records')
      .select('raw_name, raw_phone, raw_email, invited_by')
      .eq('session_id', sessionId)
      .neq('match_status', 'ignored')
      .not('raw_name', 'is', null)
      .gte('checked_in_at', since)
      .order('id')
      .range(from, to) as unknown as PromiseLike<{ data: TypedCheckIn[] | null; error: unknown }>,
  )
  if (error) {
    console.error('Error checking for a repeat check-in:', error)
    return false
  }
  return hasTypedNameRow(rows, typed)
}

// Attach satellite names so staff can tell apart members who share a name.
async function withSatelliteNames(
  admin: ReturnType<typeof createServerAdminClient>,
  members: readonly LiteMember[],
): Promise<CheckinMemberOption[]> {
  if (members.length === 0) return []
  const { data: sats } = await admin.from('satellites').select('id, name')
  const satName = new Map((sats ?? []).map((s) => [s.id as string, s.name as string]))
  return members.map((m) => ({
    id: m.id,
    name: m.name,
    phone: m.phone,
    satellite_name: m.satellite_id ? satName.get(m.satellite_id) ?? null : null,
  }))
}

// Directory members a walk-in may already be: owners of the typed email,
// confident token matches (middle-name variants) and trigram look-alikes
// (typos), best first.
async function similarDirectoryMembers(
  admin: ReturnType<typeof createServerAdminClient>,
  name: string,
  email?: string | null,
): Promise<LiteMember[]> {
  const directory = await loadDirectory(admin)
  const byId = new Map(directory.map((m) => [m.id, m]))
  const scores = new Map<string, number>()
  // Members already holding the typed email rank above any name match.
  for (const m of findEmailMatches(email, directory)) scores.set(m.id, 2)
  for (const c of await fuzzyCandidates(admin, name)) {
    const score = Math.max(c.sim, nameMatchConfidence(name, c.name))
    if (score >= WALK_IN_SIMILAR_THRESHOLD && byId.has(c.id)) {
      scores.set(c.id, Math.max(score, scores.get(c.id) ?? 0))
    }
  }
  for (const m of findSimilarMembers(name, directory)) {
    scores.set(m.id, Math.max(nameMatchConfidence(name, m.name), scores.get(m.id) ?? 0))
  }
  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .flatMap(([id]) => {
      const m = byId.get(id)
      return m ? [m] : []
    })
}

// Insert a visitor member created from a check-in (review queue or booth
// walk-in) and return its id.
async function insertVisitorMember(
  admin: ReturnType<typeof createServerAdminClient>,
  args: {
    name: string
    phone: string | null
    email?: string | null
    satelliteId: string | null
    gender?: 'male' | 'female' | null
    age?: number | null
    city?: string | null
    // Defaults to New Friends (Newbie).
    stage?: DiscipleshipStage
  },
): Promise<string> {
  const { data: member, error } = await admin
    .from('members')
    .insert({
      name: args.name,
      phone: args.phone,
      email: args.email ?? null,
      satellite_id: args.satelliteId,
      gender: args.gender ?? null,
      age: args.age ?? null,
      // city is NOT NULL in the schema; when not collected it starts empty
      // for an admin to fill in later on the member profile.
      city: args.city ?? '',
      discipleship_stage: args.stage ?? 'Newbie',
      membership_status: 'visitor',
    })
    .select('id')
    .single()
  if (error || !member) {
    // 23505 on members_email_key: the email already belongs to another member.
    if (error?.code === '23505') {
      throw new Error('Email already on another member. Clear the email or link that member.')
    }
    console.error('Error creating member from check-in:', error)
    throw new Error('Failed to create member')
  }
  return member.id as string
}

// Optional email typed on a form: '' and whitespace mean none; anything else
// must look like an address.
const optionalEmail = z
  .string()
  .trim()
  .max(254)
  .optional()
  .nullable()
  .refine((v) => !v || normalizeEmail(v) !== null, 'Email address invalid.')

// Verse lists for the prophetic word after a QR check-in (temporary, until an
// AI connector generates verses from the prompt).
const PROPHETIC_LIBRARY = propheticWords as PropheticLibrary

// Optional sermon topic typed by an admin; '' and whitespace mean none.
const optionalPropheticPrompt = z.string().trim().max(200).optional().nullable()



// ============================================
// SERVICE TYPES
// ============================================

export const getServiceTypes = createServerFn({ method: 'POST' })
  .inputValidator((input: { accessToken: string }) =>
    z.object({ accessToken: z.string() }).parse(input),
  )
  .handler(async ({ data }): Promise<ServiceType[]> => {
    await requirePermission(data.accessToken, 'registration.read')
    const admin = createServerAdminClient()
    const { data: types, error } = await admin
      .from('service_types')
      .select('*')
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
    if (error) {
      console.error('Error fetching service types:', error)
      throw new Error('Failed to fetch service types')
    }
    return (types ?? []) as ServiceType[]
  })

// ============================================
// SESSIONS
// ============================================

const createSessionSchema = z.object({
  accessToken: z.string(),
  serviceTypeId: z.string().uuid('Select a service'),
  sessionDate: z.string().min(1, 'Date is required'),
  satelliteId: z.string().uuid().optional().nullable(),
  title: z.string().max(120).optional().nullable(),
  propheticPrompt: optionalPropheticPrompt,
  // A saved word set: its words are copied onto the new session.
  propheticSetId: z.string().uuid().optional().nullable(),
})

export const createSession = createServerFn({ method: 'POST' })
  .inputValidator((data: z.infer<typeof createSessionSchema>) => createSessionSchema.parse(data))
  .handler(async ({ data }): Promise<ServiceSession> => {
    const caller = await requirePermission(data.accessToken, 'registration.write')
    const admin = createServerAdminClient()
    const setWords = data.propheticSetId ? await loadSetWords(admin, data.propheticSetId) : null

    const { data: session, error } = await admin
      .from('service_sessions')
      .insert({
        service_type_id: data.serviceTypeId,
        session_date: data.sessionDate,
        satellite_id: data.satelliteId ?? null,
        title: data.title ?? null,
        // Written only when given, so sessions still start before the
        // prophetic_prompt / prophetic_set_id migrations are applied.
        ...(data.propheticPrompt ? { prophetic_prompt: data.propheticPrompt } : {}),
        ...(setWords ? { prophetic_words: setWords, prophetic_set_id: data.propheticSetId } : {}),
        created_by: caller.userId,
        // qr_token + is_open use DB defaults (random token, open).
      })
      .select()
      .single()

    if (error) {
      console.error('Error creating session:', error)
      throw new Error('Failed to create session')
    }
    return session as ServiceSession
  })

const sessionListSchema = z.object({
  accessToken: z.string(),
  serviceTypeId: z.string().uuid().optional(),
  limit: z.number().min(1).max(200).default(50),
})

export const getSessions = createServerFn({ method: 'POST' })
  .inputValidator((data: z.infer<typeof sessionListSchema>) => sessionListSchema.parse(data))
  .handler(async ({ data }): Promise<ServiceSessionWithRelations[]> => {
    await requirePermission(data.accessToken, 'registration.read')
    const admin = createServerAdminClient()
    // Close sessions more than AUTO_CLOSE_AFTER_DAYS days past their date. The
    // nightly pg_cron job does the same; this keeps the list current if the
    // job is paused. Never blocks the list.
    const { error: staleErr } = await admin.rpc('close_stale_service_sessions', {
      p_days: AUTO_CLOSE_AFTER_DAYS,
    })
    if (staleErr) console.error('Error closing stale sessions:', staleErr)

    let query = admin
      .from('service_sessions')
      .select(
        '*, service_type:service_types!service_sessions_service_type_id_fkey(id, name, slug, default_day, default_time, sort_order, is_active, created_at, updated_at), satellite:satellites!service_sessions_satellite_id_fkey(id, name)',
      )
      .order('session_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(data.limit)

    if (data.serviceTypeId) query = query.eq('service_type_id', data.serviceTypeId)

    const { data: sessions, error } = await query
    if (error) {
      console.error('Error fetching sessions:', error)
      throw new Error('Failed to fetch sessions')
    }

    const rows = (sessions ?? []) as ServiceSessionWithRelations[]
    if (rows.length === 0) return rows

    // Attach check-in / pending counts in one aggregate RPC call.
    const ids = rows.map((r) => r.id)
    const { data: counts, error: countErr } = await admin.rpc('attendance_session_counts', {
      p_session_ids: ids,
    })
    if (countErr) {
      console.error('Error fetching session counts:', countErr)
    }
    const countMap = new Map<string, { checkin_count: number; pending_count: number }>()
    for (const c of (counts ?? []) as { session_id: string; checkin_count: number; pending_count: number }[]) {
      countMap.set(c.session_id, {
        checkin_count: Number(c.checkin_count),
        pending_count: Number(c.pending_count),
      })
    }
    const today = churchToday()
    return rows.map((r) => ({
      ...r,
      checkin_count: countMap.get(r.id)?.checkin_count ?? 0,
      pending_count: countMap.get(r.id)?.pending_count ?? 0,
      is_overdue: r.is_open && isSessionOverdue(r.session_date, today),
    }))
  })

export const getSessionDetail = createServerFn({ method: 'POST' })
  .inputValidator((input: { accessToken: string; sessionId: string }) =>
    z.object({ accessToken: z.string(), sessionId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data }): Promise<ServiceSessionWithRelations | null> => {
    await requirePermission(data.accessToken, 'registration.read')
    const admin = createServerAdminClient()
    const { data: session, error } = await admin
      .from('service_sessions')
      .select(
        '*, service_type:service_types!service_sessions_service_type_id_fkey(id, name, slug, default_day, default_time, sort_order, is_active, created_at, updated_at), satellite:satellites!service_sessions_satellite_id_fkey(id, name)',
      )
      .eq('id', data.sessionId)
      .single()
    if (error) {
      if (error.code === 'PGRST116') return null
      console.error('Error fetching session detail:', error)
      throw new Error('Failed to fetch session')
    }

    // Attach live check-in / pending counts (used by the QR display + header).
    const { data: counts } = await admin.rpc('attendance_session_counts', {
      p_session_ids: [data.sessionId],
    })
    const c = ((counts ?? []) as { checkin_count: number; pending_count: number }[])[0]
    const row = session as ServiceSessionWithRelations
    // The saved set the word list came from (title for the card). A failed
    // read only hides the title.
    let wordSet: { id: string; title: string } | null = null
    if (row.prophetic_set_id) {
      const { data: set } = await admin
        .from('prophetic_word_sets')
        .select('id, title')
        .eq('id', row.prophetic_set_id)
        .maybeSingle()
      wordSet = (set as { id: string; title: string } | null) ?? null
    }
    return {
      word_set: wordSet,
      ...row,
      checkin_count: Number(c?.checkin_count ?? 0),
      pending_count: Number(c?.pending_count ?? 0),
      is_overdue: row.is_open && isSessionOverdue(row.session_date),
      prophetic_set: propheticSetSummary(row.prophetic_prompt),
    }
  })

// Which verse list a prompt matches, for the admin hint on the Manage page.
function propheticSetSummary(
  prompt: string | null | undefined,
): { topic: string; verse_count: number } | null {
  const set = findPropheticSet(prompt, PROPHETIC_LIBRARY)
  return set ? { topic: set.topic, verse_count: set.verses.length } : null
}

// Set or clear a session's prophetic prompt (the sermon topic).
export const setSessionPropheticPrompt = createServerFn({ method: 'POST' })
  .inputValidator(
    (input: { accessToken: string; sessionId: string; propheticPrompt: string | null }) =>
      z
        .object({
          accessToken: z.string(),
          sessionId: z.string().uuid(),
          propheticPrompt: optionalPropheticPrompt,
        })
        .parse(input),
  )
  .handler(async ({ data }): Promise<{ topic: string; verse_count: number } | null> => {
    await requirePermission(data.accessToken, 'registration.write')
    const admin = createServerAdminClient()
    const prompt = data.propheticPrompt || null
    const { error } = await admin
      .from('service_sessions')
      .update({ prophetic_prompt: prompt })
      .eq('id', data.sessionId)
    if (error) {
      console.error('Error saving prophetic prompt:', error)
      throw new Error('Prophetic prompt not saved. Retry.')
    }
    return propheticSetSummary(prompt)
  })

// Save or remove the word list imported for one service. While set, QR
// check-ins draw from it instead of the prompt's built-in list.
export const setSessionPropheticWords = createServerFn({ method: 'POST' })
  .inputValidator(
    (input: { accessToken: string; sessionId: string; list: PropheticWordList | null }) =>
      z
        .object({
          accessToken: z.string(),
          sessionId: z.string().uuid(),
          list: propheticWordListSchema.nullable(),
        })
        .parse(input),
  )
  .handler(async ({ data }): Promise<{ success: boolean }> => {
    await requirePermission(data.accessToken, 'registration.write')
    const admin = createServerAdminClient()
    const list = data.list ? storedWordList(data.list) : null
    // An edited or removed list no longer matches its saved set.
    const { error } = await admin
      .from('service_sessions')
      .update({ prophetic_words: list, prophetic_set_id: null })
      .eq('id', data.sessionId)
    if (error) {
      console.error('Error saving prophetic words:', error)
      throw new Error('Word list not saved. Retry.')
    }
    return { success: true }
  })

export const setSessionOpen = createServerFn({ method: 'POST' })
  .inputValidator((input: { accessToken: string; sessionId: string; isOpen: boolean }) =>
    z
      .object({ accessToken: z.string(), sessionId: z.string().uuid(), isOpen: z.boolean() })
      .parse(input),
  )
  .handler(async ({ data }): Promise<ServiceSession> => {
    await requirePermission(data.accessToken, 'registration.write')
    const admin = createServerAdminClient()
    const { data: session, error } = await admin
      .from('service_sessions')
      .update({
        is_open: data.isOpen,
        closed_at: data.isOpen ? null : new Date().toISOString(),
        // Reopening restarts the automatic-close clock (a past session reopened
        // to enter a paper list stays open AUTO_CLOSE_AFTER_DAYS days).
        ...(data.isOpen ? { opened_at: new Date().toISOString() } : {}),
      })
      .eq('id', data.sessionId)
      .select()
      .single()
    if (error) {
      console.error('Error updating session open state:', error)
      throw new Error('Failed to update session')
    }
    return session as ServiceSession
  })

export const deleteSession = createServerFn({ method: 'POST' })
  .inputValidator((input: { accessToken: string; sessionId: string }) =>
    z.object({ accessToken: z.string(), sessionId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data }): Promise<{ success: boolean }> => {
    await requirePermission(data.accessToken, 'registration.write')
    const admin = createServerAdminClient()
    // ON DELETE CASCADE removes the session's attendance records too.
    const { error } = await admin.from('service_sessions').delete().eq('id', data.sessionId)
    if (error) {
      console.error('Error deleting session:', error)
      throw new Error('Failed to delete session')
    }
    return { success: true }
  })

// Close every session that is still open after its date has passed (church
// time). QR check-in already refuses these; this clears them from the list.
export const closeOverdueSessions = createServerFn({ method: 'POST' })
  .inputValidator((input: { accessToken: string }) =>
    z.object({ accessToken: z.string() }).parse(input),
  )
  .handler(async ({ data }): Promise<{ closed: number }> => {
    await requirePermission(data.accessToken, 'registration.write')
    const admin = createServerAdminClient()
    const { data: rows, error } = await admin
      .from('service_sessions')
      .update({ is_open: false, closed_at: new Date().toISOString() })
      .eq('is_open', true)
      .lt('session_date', churchToday())
      .select('id')
    if (error) {
      console.error('Error closing overdue sessions:', error)
      throw new Error('Failed to close overdue sessions')
    }
    return { closed: rows?.length ?? 0 }
  })

// ============================================
// PUBLIC CHECK-IN  (no access token required)
// ============================================

// Public: resolve QR token -> minimal session info for the check-in page.
export const getCheckinSession = createServerFn({ method: 'POST' })
  .inputValidator((input: { qrToken: string }) =>
    z.object({ qrToken: z.string().min(1) }).parse(input),
  )
  .handler(
    async ({
      data,
    }): Promise<{
      sessionId: string
      serviceName: string
      sessionDate: string
      satelliteName: string | null
      title: string | null
      isOpen: boolean
    } | null> => {
      const admin = createServerAdminClient()
      const { data: session, error } = await admin
        .from('service_sessions')
        .select(
          'id, session_date, title, is_open, service_type:service_types!service_sessions_service_type_id_fkey(name), satellite:satellites!service_sessions_satellite_id_fkey(name)',
        )
        .eq('qr_token', data.qrToken)
        .single()
      // PGRST116: no session has this token. Any other error is a failed load,
      // which must not look like an invalid link.
      if (error && error.code !== 'PGRST116') {
        console.error('Error loading check-in session:', error)
        throw new Error('Check-in page failed to load. Retry.')
      }
      if (!session) return null

      const svc = session.service_type as { name: string } | null
      const sat = session.satellite as { name: string } | null
      return {
        sessionId: session.id as string,
        serviceName: svc?.name ?? 'Service',
        sessionDate: session.session_date as string,
        satelliteName: sat?.name ?? null,
        title: (session.title as string | null) ?? null,
        // An open session stops accepting QR check-ins once its date passes.
        isOpen: acceptsQrCheckin({
          is_open: session.is_open as boolean,
          session_date: session.session_date as string,
        }),
      }
    },
  )

// Public: display data for the projectable QR screen (/display/<token>). Keyed
// by the unguessable qr_token so a tech-booth screen can show it WITHOUT an
// admin login. Returns only non-sensitive display fields + the live counter.
export const getPublicSessionDisplay = createServerFn({ method: 'POST' })
  .inputValidator((input: { qrToken: string }) =>
    z.object({ qrToken: z.string().min(1) }).parse(input),
  )
  .handler(
    async ({
      data,
    }): Promise<{
      qrToken: string
      serviceName: string
      sessionDate: string
      satelliteName: string | null
      title: string | null
      isOpen: boolean
      checkinCount: number
    } | null> => {
      const admin = createServerAdminClient()
      const { data: session, error } = await admin
        .from('service_sessions')
        .select(
          'id, session_date, title, is_open, service_type:service_types!service_sessions_service_type_id_fkey(name), satellite:satellites!service_sessions_satellite_id_fkey(name)',
        )
        .eq('qr_token', data.qrToken)
        .single()
      if (error || !session) return null

      const { data: counts } = await admin.rpc('attendance_session_counts', {
        p_session_ids: [session.id as string],
      })
      const c = ((counts ?? []) as { checkin_count: number }[])[0]
      const svc = session.service_type as { name: string } | null
      const sat = session.satellite as { name: string } | null
      return {
        qrToken: data.qrToken,
        serviceName: svc?.name ?? 'Service',
        sessionDate: session.session_date as string,
        satelliteName: sat?.name ?? null,
        title: (session.title as string | null) ?? null,
        isOpen: acceptsQrCheckin({
          is_open: session.is_open as boolean,
          session_date: session.session_date as string,
        }),
        checkinCount: Number(c?.checkin_count ?? 0),
      }
    },
  )

const publicCheckInSchema = z.object({
  qrToken: z.string().min(1),
  name: z.string().max(100).optional().nullable(),
  phone: z.string().max(20).optional().nullable(),
  email: optionalEmail,
  invitedBy: z.string().max(100).optional().nullable(),
  accessToken: z.string().optional().nullable(),
  // The key this phone keeps; only its hash is stored.
  deviceKey: z.string().max(100).optional().nullable(),
  firstTimer: z.boolean().optional(),
  // Check in the member this phone is linked to, with no typed details.
  oneTap: z.boolean().optional(),
})

// Public: record a check-in for an open session, running the matching engine.
export const publicCheckIn = createServerFn({ method: 'POST' })
  .inputValidator((data: z.infer<typeof publicCheckInSchema>) => publicCheckInSchema.parse(data))
  .handler(async ({ data }): Promise<CheckinResult> => {
    const admin = createServerAdminClient()

    // Validate the session via the token (not RLS) and require it to be open.
    // select('*') keeps check-in working whether or not the prophetic_prompt
    // column exists yet.
    const { data: session, error: sErr } = await admin
      .from('service_sessions')
      .select('*')
      .eq('qr_token', data.qrToken)
      .single()
    if (sErr && sErr.code !== 'PGRST116') {
      console.error('Error loading check-in session:', sErr)
      throw new Error('Check-in failed. Retry.')
    }
    if (!session) throw new Error('This check-in link is invalid.')
    // Closed, or still open but past its date (a stale QR code).
    if (!acceptsQrCheckin({ is_open: session.is_open as boolean, session_date: session.session_date as string })) {
      throw new Error('Check-in for this service is closed.')
    }
    const sessionId = session.id as string
    // One prophetic word per check-in: from the list imported for this
    // service, else from the built-in list the sermon prompt matches.
    const withWord = (result: CheckinResult): CheckinResult => {
      const row = session as { prophetic_words?: unknown; prophetic_prompt?: string | null }
      return {
        ...result,
        propheticWord:
          pickFromWordList(row.prophetic_words) ?? pickPropheticWord(row.prophetic_prompt, PROPHETIC_LIBRARY),
      }
    }

    // Remembered phone: the member comes from the device row, never the client.
    if (data.oneTap) {
      const device = await touchDevice(admin, data.deviceKey, { create: false })
      const firstName = device?.member_id ? await memberFirstName(admin, device.member_id) : null
      if (!device?.member_id || !firstName) throw new Error('Phone not recognised. Reload the page.')
      const own = await linkCheckIn(admin, {
        sessionId,
        memberId: device.member_id,
        method: 'qr_self',
        matchStatus: 'auto_matched',
        rawName: null,
        rawPhone: null,
        displayName: firstName,
        isFirstTimer: false,
        deviceId: device.id,
      })
      return withWord({ ...own, matched: false, recordId: '' })
    }

    // Self check-in: a logged-in user with a linked member profile.
    let selfMemberId: string | null = null
    if (data.accessToken) {
      try {
        const caller = await getCaller(data.accessToken)
        const { data: profile } = await admin
          .from('user_profiles')
          .select('member_id')
          .eq('id', caller.userId)
          .single()
        selfMemberId = profile?.member_id ?? null
      } catch {
        // Ignore an invalid/expired token on the public path; fall through to guest.
        selfMemberId = null
      }
    }

    if (selfMemberId) {
      const own = await linkCheckIn(admin, {
        sessionId,
        memberId: selfMemberId,
        method: 'qr_self',
        matchStatus: 'auto_matched',
        rawName: null,
        rawPhone: null,
        isFirstTimer: false,
        deviceId: (await touchDevice(admin, data.deviceKey, { create: false }))?.id,
      })
      return withWord({ ...own, recordId: '' })
    }

    // Guest flow requires a typed name.
    const rawName = (data.name ?? '').trim()
    if (rawName.length < 2) throw new Error('Please enter your name.')
    const rawPhone = data.phone?.trim() || null
    const rawEmail = normalizeEmail(data.email)
    const { is_first_timer: isFirstTimer, invited_by: invitedBy } = checkInAnswers(data.firstTimer, data.invitedBy)
    const deviceId = (await touchDevice(admin, data.deviceKey))?.id

    const directory = await loadDirectory(admin)
    const nameMatched = resolveMemberMatch(rawName, rawPhone, directory)
    // No confident name match: an informal name staff linked before ("SJ").
    // Only when no other member fits the typed name; otherwise a person
    // decides in the review queue. Archived members are not in the directory,
    // so they never auto-link.
    const learnedId = nameMatched ? null : await learnedMemberIdForName(admin, rawName)
    const learned =
      learnedId && learnedNameIsUnambiguous(rawName, learnedId, directory)
        ? directory.find((m) => m.id === learnedId) ?? null
        : null
    const matched = nameMatched ?? learned
    // The typed email belongs to a different member than the name match: a
    // human decides (review queue) instead of auto-linking.
    const emailOwners = findEmailMatches(rawEmail, directory)
    const emailConflict =
      matched !== null && emailOwners.length > 0 && !emailOwners.some((m) => m.id === matched.id)

    if (matched && !emailConflict) {
      const linked = await linkCheckIn(admin, {
        sessionId,
        memberId: matched.id,
        method: 'qr_guest',
        matchStatus: 'auto_matched',
        rawName,
        rawPhone,
        rawEmail,
        invitedBy,
        isFirstTimer,
        deviceId,
        // Skips the member-record name lookup: a guest only sees the typed name.
        displayName: rawName,
      })
      // A learned name whose member is already checked in may be another
      // person: keep this check-in for the review queue instead of dropping it.
      if (nameMatched || linked.status !== 'already_checked_in') {
        return withWord(toGuestCheckInResult(linked, rawName))
      }
    }

    // The same details again within minutes (a double tap): no second row.
    // An email conflict or a learned name always goes to the review queue.
    const repeat =
      !emailConflict &&
      !learned &&
      (await hasRepeatCheckIn(admin, sessionId, {
        raw_name: rawName,
        raw_phone: rawPhone,
        raw_email: rawEmail,
        invited_by: invitedBy,
      }))
    if (repeat) {
      return withWord(
        toGuestCheckInResult(
          { status: 'already_checked_in', matched: false, displayName: rawName, recordId: '' },
          rawName,
        ),
      )
    }

    // No confident match -> pending for the admin queue.
    const { data: record, error } = await admin
      .from('attendance_records')
      .insert({
        session_id: sessionId,
        member_id: null,
        raw_name: rawName,
        raw_phone: rawPhone,
        raw_email: rawEmail,
        invited_by: invitedBy,
        checkin_method: 'qr_guest',
        match_status: 'pending',
        is_first_timer: isFirstTimer,
        ...(deviceId ? { device_id: deviceId } : {}),
      })
      .select('id')
      .single()
    if (error) {
      console.error('Error recording pending check-in:', error)
      throw new Error('Could not record your check-in. Please try again.')
    }
    return withWord(
      toGuestCheckInResult(
        { status: 'checked_in', matched: false, displayName: rawName, recordId: record.id as string },
        rawName,
      ),
    )
  })

// Insert a member-linked check-in, tolerating the "already checked in" unique
// violation (partial unique index on session_id + member_id).
async function linkCheckIn(
  admin: ReturnType<typeof createServerAdminClient>,
  args: {
    sessionId: string
    memberId: string
    method: CheckinMethod
    matchStatus: 'auto_matched' | 'confirmed' | 'new_member'
    rawName: string | null
    rawPhone: string | null
    rawEmail?: string | null
    invitedBy?: string | null
    matchedBy?: string | null
    displayName?: string | null
    // The first-timer answer; left out stores null.
    isFirstTimer?: boolean
    // The phone that made a QR check-in.
    deviceId?: string
  },
): Promise<CheckinResult> {
  const { data: record, error } = await admin
    .from('attendance_records')
    .insert({
      session_id: args.sessionId,
      member_id: args.memberId,
      raw_name: args.rawName,
      raw_phone: args.rawPhone,
      raw_email: args.rawEmail ?? null,
      invited_by: args.invitedBy ?? null,
      checkin_method: args.method,
      match_status: args.matchStatus,
      matched_by: args.matchedBy ?? null,
      ...(args.isFirstTimer === undefined ? {} : { is_first_timer: args.isFirstTimer }),
      ...(args.deviceId ? { device_id: args.deviceId } : {}),
    })
    .select('id')
    .single()

  if (error) {
    // 23505 = unique_violation -> this member is already checked in.
    if (error.code === '23505') {
      const { data: name } = await admin
        .from('members')
        .select('name')
        .eq('id', args.memberId)
        .single()
      return {
        status: 'already_checked_in',
        matched: true,
        displayName: args.displayName ?? name?.name ?? null,
        recordId: '',
      }
    }
    console.error('Error linking check-in:', error)
    throw new Error('Could not record your check-in. Please try again.')
  }

  let displayName = args.displayName ?? null
  if (!displayName) {
    const { data: name } = await admin
      .from('members')
      .select('name')
      .eq('id', args.memberId)
      .single()
    displayName = name?.name ?? null
  }
  return {
    status: 'checked_in',
    matched: true,
    displayName,
    recordId: record.id as string,
  }
}

// ============================================
// MANUAL CHECK-IN  (staff)
// ============================================

// Staff directory search for manual check-in. Uses the service-role client:
// members RLS only allows signed-in sessions, and a server function has no
// user session, so the anon client silently returns zero rows.
export const searchMembersForCheckin = createServerFn({ method: 'POST' })
  .inputValidator((input: { accessToken: string; query: string }) =>
    z
      .object({ accessToken: z.string(), query: z.string().trim().min(2).max(100) })
      .parse(input),
  )
  .handler(async ({ data }): Promise<CheckinMemberOption[]> => {
    await requirePermission(data.accessToken, 'registration.write')
    const admin = createServerAdminClient()
    const hits = searchDirectoryByName(data.query, await loadDirectory(admin), 15)
    return withSatelliteNames(admin, hits)
  })

// Staff search companion: when the plain name search finds few members, suggest
// likely ones by initials, surname, similar spelling, or an exact email or
// phone, re-ranked by Jev when configured. Read-only.
export const suggestMembersForCheckin = createServerFn({ method: 'POST' })
  .inputValidator((input: { accessToken: string; query: string }) =>
    z
      .object({ accessToken: z.string(), query: z.string().trim().min(2).max(100) })
      .parse(input),
  )
  .handler(async ({ data }): Promise<MemberSuggestion[]> => {
    await requirePermission(data.accessToken, 'registration.write')
    const admin = createServerAdminClient()
    const directory = await loadDirectory(admin)
    const hits = searchDirectoryByName(data.query, directory, SUGGEST_BELOW_SEARCH_HITS)
    if (hits.length >= SUGGEST_BELOW_SEARCH_HITS) return []

    const candidates = buildMemberSuggestions(
      data.query,
      directory,
      await fuzzyCandidates(admin, data.query),
      new Set(hits.map((m) => m.id)),
      MAX_MATCH_CANDIDATES,
    )
    if (candidates.length === 0) return []

    const jev = (
      await jevMatchProbabilities([
        {
          recordId: 'staff-search',
          typedName: data.query,
          candidates: candidates.map((c) => ({ id: c.person.id, name: c.person.name })),
        },
      ])
    ).get('staff-search')

    const options = await withSatelliteNames(
      admin,
      candidates.map((c) => c.person),
    )
    const suggestions = candidates.map((c, i) => ({
      ...options[i],
      reasons: c.reasons,
      jev_probability: jev ? jev.get(c.person.id) ?? 0 : null,
    }))
    if (!jev) return suggestions
    // Contact matches stay first; the rest follow Jev's ranking.
    const contact = (s: MemberSuggestion) => (s.reasons.includes('email') || s.reasons.includes('phone') ? 0 : 1)
    return [...suggestions].sort(
      (a, b) => contact(a) - contact(b) || (b.jev_probability ?? 0) - (a.jev_probability ?? 0),
    )
  })

const registerWalkInSchema = z.object({
  accessToken: z.string(),
  sessionId: z.string().uuid(),
  name: z.string().trim().min(2, 'Name required. At least 2 characters.').max(100),
  phone: z.string().trim().max(20).optional().nullable(),
  email: optionalEmail,
  gender: z.enum(['male', 'female']).optional().nullable(),
  age: z.number().int().min(1, 'Age: 1 to 120.').max(120, 'Age: 1 to 120.').optional().nullable(),
  city: z.string().trim().max(50).optional().nullable(),
  satelliteId: z.string().uuid().optional().nullable(),
  invitedBy: z.string().trim().max(100).optional().nullable(),
  // "First timer" checkbox. Unticked files a known attendee as Schooling, not
  // New Friends. Omitted (an older page) keeps the New Friends default.
  isFirstTimer: z.boolean().optional(),
  // Set after staff chose "Register anyway" on the similar-name warning.
  force: z.boolean().optional(),
})

// Staff registration at the booth for someone not in the directory (e.g. a
// guest without a phone): creates a visitor member and checks them in. Unless
// `force` is set, it first returns directory members with a confidently similar
// name, so staff can check one of them in instead of adding a duplicate.
export const registerWalkIn = createServerFn({ method: 'POST' })
  .inputValidator((data: z.input<typeof registerWalkInSchema>) => registerWalkInSchema.parse(data))
  .handler(async ({ data }): Promise<WalkInResult> => {
    const caller = await requirePermission(data.accessToken, 'registration.write')
    const admin = createServerAdminClient()

    const { data: session, error: sErr } = await admin
      .from('service_sessions')
      .select('id, is_open, satellite_id')
      .eq('id', data.sessionId)
      .single()
    if (sErr || !session) throw new Error('Session not found')
    if (!session.is_open) throw new Error('This session is closed.')

    const email = normalizeEmail(data.email)
    if (!data.force) {
      const similar = await similarDirectoryMembers(admin, data.name, email)
      if (similar.length > 0) {
        return { status: 'possible_duplicate', matches: await withSatelliteNames(admin, similar) }
      }
    }

    const memberId = await insertVisitorMember(admin, {
      name: data.name,
      phone: data.phone || null,
      email,
      gender: data.gender ?? null,
      age: data.age ?? null,
      city: data.city || null,
      stage: walkInStage(data.isFirstTimer),
      // null is an explicit "Unassigned"; only an omitted value falls back.
      satelliteId:
        data.satelliteId === undefined
          ? ((session.satellite_id as string | null) ?? null)
          : data.satelliteId,
    })
    try {
      await linkCheckIn(admin, {
        sessionId: data.sessionId,
        memberId,
        method: 'manual',
        matchStatus: 'new_member',
        rawName: data.name,
        rawPhone: data.phone || null,
        rawEmail: email,
        invitedBy: data.invitedBy || null,
        matchedBy: caller.userId,
        displayName: data.name,
        isFirstTimer: data.isFirstTimer,
      })
    } catch {
      throw new Error('Member created. Check-in not recorded: search the name and check in.')
    }
    return { status: 'registered', memberId, displayName: data.name }
  })

// Staff check-in of a directory member. A member already in the directory is a
// known attendee, so the check-in is recorded as not a first visit unless the
// caller says otherwise (the walk-in dialog passes its "First timer" box).
export const manualCheckIn = createServerFn({ method: 'POST' })
  .inputValidator(
    (input: { accessToken: string; sessionId: string; memberId: string; isFirstTimer?: boolean }) =>
      z
        .object({
          accessToken: z.string(),
          sessionId: z.string().uuid(),
          memberId: z.string().uuid(),
          isFirstTimer: z.boolean().optional(),
        })
        .parse(input),
  )
  .handler(async ({ data }): Promise<CheckinResult> => {
    const caller = await requirePermission(data.accessToken, 'registration.write')
    const admin = createServerAdminClient()

    const { data: session, error: sErr } = await admin
      .from('service_sessions')
      .select('id, is_open')
      .eq('id', data.sessionId)
      .single()
    if (sErr || !session) throw new Error('Session not found')
    if (!session.is_open) throw new Error('This session is closed.')

    return linkCheckIn(admin, {
      sessionId: data.sessionId,
      memberId: data.memberId,
      method: 'manual',
      matchStatus: 'confirmed',
      rawName: null,
      rawPhone: null,
      matchedBy: caller.userId,
      isFirstTimer: data.isFirstTimer ?? false,
    })
  })

// ============================================
// SESSION CHECK-INS LIST
// ============================================

export const getSessionCheckins = createServerFn({ method: 'POST' })
  .inputValidator((input: { accessToken: string; sessionId: string }) =>
    z.object({ accessToken: z.string(), sessionId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data }): Promise<AttendanceRecordWithMember[]> => {
    await requirePermission(data.accessToken, 'registration.read')
    const admin = createServerAdminClient()
    const { data: records, error } = await admin
      .from('attendance_records')
      .select(
        '*, member:members!attendance_records_member_id_fkey(id, name, satellite_id)',
      )
      .eq('session_id', data.sessionId)
      .order('checked_in_at', { ascending: false })
    if (error) {
      console.error('Error fetching session check-ins:', error)
      throw new Error('Failed to fetch check-ins')
    }
    return (records ?? []) as AttendanceRecordWithMember[]
  })

// ============================================
// MATCH QUEUE
// ============================================

export const getPendingMatches = createServerFn({ method: 'POST' })
  .inputValidator((input: { accessToken: string; sessionId?: string }) =>
    z.object({ accessToken: z.string(), sessionId: z.string().uuid().optional() }).parse(input),
  )
  .handler(async ({ data }): Promise<PendingMatch[]> => {
    await requirePermission(data.accessToken, 'registration.write')
    const admin = createServerAdminClient()

    let query = admin
      .from('attendance_records')
      .select('*')
      .eq('match_status', 'pending')
      .order('checked_in_at', { ascending: true })
    if (data.sessionId) query = query.eq('session_id', data.sessionId)

    const { data: records, error } = await query
    if (error) {
      console.error('Error fetching pending matches:', error)
      throw new Error('Failed to fetch pending matches')
    }
    const rows = (records ?? []) as AttendanceRecord[]
    if (rows.length === 0) return []

    // Recompute suggestions per pending record (no candidate table needed):
    // trigram look-alikes (the RPC), same-surname members (nicknames and
    // initials: "JC Lagdameo" -> "Joshua Lagdameo") and owners of the typed email.
    // Trigram similarity under-scores middle-name cases, so each suggestion
    // keeps the higher of its trigram and token scores.
    const directory = await loadDirectory(admin)
    const { data: sats } = await admin.from('satellites').select('id, name')
    const satName = new Map((sats ?? []).map((s) => [s.id as string, s.name as string]))
    const merged = await Promise.all(
      rows.map(async (rec) =>
        mergeMatchCandidates(
          rec.raw_name,
          {
            fuzzy: await fuzzyCandidates(admin, rec.raw_name),
            surname: findSurnameCandidates(rec.raw_name ?? '', directory),
            email: findEmailMatches(rec.raw_email, directory),
          },
          MAX_MATCH_CANDIDATES,
        ),
      ),
    )

    // Jev re-ranks and tags likely matches (suggest-only; off without a key).
    const jev = await jevMatchProbabilities(
      rows.map((rec, i) => ({
        recordId: rec.id,
        typedName: rec.raw_name ?? '',
        candidates: merged[i].map((c) => ({ id: c.id, name: c.name })),
      })),
    )

    return rows.map((rec, i) => ({
      record: rec as AttendanceRecordWithMember,
      candidates: applyJevProbabilities(merged[i], jev.get(rec.id)).map((c) => ({
        ...c,
        satellite_name: c.satellite_id ? satName.get(c.satellite_id) ?? null : null,
      })),
    }))
  })

// Tables that can point at a member, by "schema.table.column". A visitor record
// referenced from any of them (other than the check-in being re-linked) is
// never archived by the duplicate cleanup.
const MEMBER_REFERENCES: readonly { schema?: 'discipleship'; table: string; column: string }[] = [
  { table: 'attendance_records', column: 'member_id' },
  { table: 'cell_groups', column: 'leader_id' },
  { table: 'cell_groups', column: 'co_leader_id' },
  { table: 'expense_report_requests', column: 'member_id' },
  { table: 'financial_transactions', column: 'member_id' },
  { table: 'inventory_borrow_requests', column: 'borrower_member_id' },
  { table: 'member_cell_groups', column: 'member_id' },
  { table: 'member_claim_requests', column: 'matched_member_id' },
  { table: 'member_ministries', column: 'member_id' },
  { table: 'members', column: 'discipler_id' },
  { table: 'ministries', column: 'head_id' },
  { table: 'satellites', column: 'pastor_id' },
  { table: 'user_profiles', column: 'member_id' },
  { schema: 'discipleship', table: 'disciple_profiles', column: 'member_id' },
]

// Archive the visitor record a mistaken "new member" registration created, once
// its check-in points at the right member. Only a plain visitor that this
// check-in's registration created, with no other footprint, qualifies; any
// unreadable count keeps it. Returns whether archived.
async function archiveDuplicateVisitor(
  admin: ReturnType<typeof createServerAdminClient>,
  memberId: string,
  relinked: { id: string; checkedInAt: string | null },
): Promise<boolean> {
  const { data: member, error } = await admin
    .from('members')
    .select('id, membership_status, is_archived, created_at')
    .eq('id', memberId)
    .maybeSingle()
  if (error || !member) return false

  const referenceCounts: Record<string, number | null> = {}
  await Promise.all(
    MEMBER_REFERENCES.map(async (ref) => {
      // The hand-written Database type only describes the public schema.
      const base = ref.schema
        ? admin.schema(ref.schema as 'public').from(ref.table as never)
        : admin.from(ref.table as never)
      let q = base.select('*', { count: 'exact', head: true }).eq(ref.column, memberId)
      if (ref.table === 'attendance_records') q = q.neq('id', relinked.id)
      const { count, error: countErr } = await q
      referenceCounts[`${ref.schema ?? 'public'}.${ref.table}.${ref.column}`] = countErr ? null : count ?? null
    }),
  )

  const facts = {
    membershipStatus: (member.membership_status as string | null) ?? null,
    isArchived: member.is_archived === true,
    createdByCheckin: createdByCheckin(member.created_at as string | null, relinked.checkedInAt),
    referenceCounts,
  }
  if (!canArchiveDuplicateVisitor(facts)) return false

  const { data: archived, error: archErr } = await admin
    .from('members')
    .update({ is_archived: true })
    .eq('id', memberId)
    .eq('membership_status', 'visitor')
    .not('is_archived', 'is', true)
    .select('id')
  if (archErr) {
    console.error('Error archiving duplicate visitor:', archErr)
    return false
  }
  return (archived ?? []).length === 1
}

// Save the email typed at check-in to a member that has none. Never replaces an
// existing email; a unique-email clash with another member just skips it.
async function fillMemberEmail(
  admin: ReturnType<typeof createServerAdminClient>,
  memberId: string,
  email: string,
): Promise<boolean> {
  const { data: member } = await admin.from('members').select('email').eq('id', memberId).maybeSingle()
  if (!member) return false
  const current = (member.email as string | null) ?? null
  if (current && current.trim()) return false
  let q = admin.from('members').update({ email }).eq('id', memberId)
  q = current === null ? q.is('email', null) : q.eq('email', current)
  const { data: updated, error } = await q.select('id')
  if (error) {
    if (error.code !== '23505') console.error('Error saving check-in email to member:', error)
    return false
  }
  return (updated ?? []).length === 1
}

const confirmMatchSchema = z.object({
  accessToken: z.string(),
  recordId: z.string().uuid(),
  memberId: z.string().uuid(),
  // Re-linking a "new member" check-in: archive the visitor record that
  // registration created, when it has no other footprint.
  archiveDuplicate: z.boolean().optional(),
  // Save the check-in's typed email to the member when the member has none.
  // Needs members.write as well; skipped without it.
  saveEmail: z.boolean().optional(),
})

// Link a check-in (any status) to a member. Used by the review queue and by
// "Link member" / "Change" on the check-ins list.
export const confirmMatch = createServerFn({ method: 'POST' })
  .inputValidator((input: z.input<typeof confirmMatchSchema>) => confirmMatchSchema.parse(input))
  .handler(async ({ data }): Promise<ConfirmMatchResult> => {
    const caller = await requirePermission(data.accessToken, 'registration.write')
    const admin = createServerAdminClient()

    const { data: rec, error: recErr } = await admin
      .from('attendance_records')
      .select('id, session_id, member_id, match_status, raw_email, checked_in_at')
      .eq('id', data.recordId)
      .single()
    if (recErr || !rec) throw new Error('Check-in record not found')

    const afterLink = async (result: ConfirmMatchResult): Promise<ConfirmMatchResult> => {
      const previousMemberId = rec.member_id as string | null
      const archive =
        data.archiveDuplicate === true &&
        rec.match_status === 'new_member' &&
        previousMemberId !== null &&
        previousMemberId !== data.memberId
      const email = normalizeEmail(rec.raw_email as string | null)
      const saveEmail =
        data.saveEmail === true && email !== null && (await callerHasPermission(caller, 'members.write'))
      return {
        ...result,
        ...(archive && previousMemberId
          ? {
              duplicateVisitorArchived: await archiveDuplicateVisitor(admin, previousMemberId, {
                id: data.recordId,
                checkedInAt: rec.checked_in_at as string | null,
              }),
            }
          : {}),
        ...(saveEmail && email ? { emailSaved: await fillMemberEmail(admin, data.memberId, email) } : {}),
      }
    }

    // Guard against linking a member already checked in to this session.
    const { data: existing } = await admin
      .from('attendance_records')
      .select('id')
      .eq('session_id', rec.session_id)
      .eq('member_id', data.memberId)
      .maybeSingle()
    if (existing && existing.id !== data.recordId) {
      // Fold this duplicate into the existing record: mark it ignored and drop
      // its old link. A kept link would still block that member from this
      // session (unique session + member index).
      const { error: foldErr } = await admin
        .from('attendance_records')
        .update({
          match_status: 'ignored',
          member_id: null,
          note: 'Duplicate of an existing check-in',
          matched_by: caller.userId,
        })
        .eq('id', data.recordId)
      if (foldErr) {
        console.error('Error folding duplicate check-in:', foldErr)
        throw new Error('Failed to confirm match')
      }
      return afterLink({ success: true, alreadyCheckedIn: true })
    }

    const { error } = await admin
      .from('attendance_records')
      .update({
        member_id: data.memberId,
        match_status: 'confirmed',
        matched_by: caller.userId,
      })
      .eq('id', data.recordId)
    if (error) {
      console.error('Error confirming match:', error)
      throw new Error('Failed to confirm match')
    }
    return afterLink({ success: true })
  })

const createMemberFromCheckinSchema = z.object({
  accessToken: z.string(),
  recordId: z.string().uuid(),
  name: z.string().trim().min(2, 'Name required. At least 2 characters.').max(100),
  phone: z.string().trim().max(20).optional().nullable(),
  email: optionalEmail,
  // null is an explicit "Unassigned"; omitted falls back to the session's.
  satelliteId: z.string().uuid().optional().nullable(),
  // Set after staff chose "Create anyway" on the similar-name warning.
  force: z.boolean().optional(),
})

export const createMemberFromCheckin = createServerFn({ method: 'POST' })
  .inputValidator((data: z.input<typeof createMemberFromCheckinSchema>) =>
    createMemberFromCheckinSchema.parse(data),
  )
  .handler(async ({ data }): Promise<CreateFromCheckinResult> => {
    const caller = await requirePermission(data.accessToken, 'registration.write')
    const admin = createServerAdminClient()

    const { data: rec, error: recErr } = await admin
      .from('attendance_records')
      .select('id, session_id, member_id')
      .eq('id', data.recordId)
      .single()
    if (recErr || !rec) throw new Error('Check-in record not found')
    // Never replace a link another staff member already made.
    if (rec.member_id) throw new Error('Check-in already linked. Reload the page.')

    const email = normalizeEmail(data.email)
    if (!data.force) {
      const similar = await similarDirectoryMembers(admin, data.name, email)
      if (similar.length > 0) {
        return { status: 'possible_duplicate', matches: await withSatelliteNames(admin, similar) }
      }
    }

    let satelliteId: string | null
    if (data.satelliteId === undefined) {
      const { data: session } = await admin
        .from('service_sessions')
        .select('satellite_id')
        .eq('id', rec.session_id)
        .single()
      satelliteId = (session?.satellite_id as string | null) ?? null
    } else {
      satelliteId = data.satelliteId
    }

    const memberId = await insertVisitorMember(admin, {
      name: data.name,
      phone: data.phone || null,
      email,
      satelliteId,
    })

    const { data: linked, error: updErr } = await admin
      .from('attendance_records')
      .update({
        member_id: memberId,
        match_status: 'new_member',
        matched_by: caller.userId,
      })
      .eq('id', data.recordId)
      .is('member_id', null)
      .select('id')
    if (updErr || (linked ?? []).length !== 1) {
      // Another staff member linked this check-in first. Remove the member row
      // this request just inserted; nothing else references it yet.
      if (updErr) console.error('Error linking new member to check-in:', updErr)
      const { error: undoErr } = await admin.from('members').delete().eq('id', memberId)
      if (undoErr) {
        console.error('Error removing unlinked new member:', undoErr)
        throw new Error('Member created. Check-in not linked: use Link member on the check-in.')
      }
      throw new Error('Check-in already linked. Reload the page.')
    }
    return { status: 'created', memberId }
  })

export const ignoreCheckin = createServerFn({ method: 'POST' })
  .inputValidator((input: { accessToken: string; recordId: string; note?: string | null }) =>
    z
      .object({
        accessToken: z.string(),
        recordId: z.string().uuid(),
        note: z.string().max(200).optional().nullable(),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<{ success: boolean }> => {
    const caller = await requirePermission(data.accessToken, 'registration.write')
    const admin = createServerAdminClient()
    const { error } = await admin
      .from('attendance_records')
      .update({ match_status: 'ignored', note: data.note ?? null, matched_by: caller.userId })
      .eq('id', data.recordId)
    if (error) {
      console.error('Error ignoring check-in:', error)
      throw new Error('Failed to update check-in')
    }
    return { success: true }
  })

export const deleteCheckin = createServerFn({ method: 'POST' })
  .inputValidator((input: { accessToken: string; recordId: string }) =>
    z.object({ accessToken: z.string(), recordId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data }): Promise<{ success: boolean }> => {
    await requirePermission(data.accessToken, 'registration.write')
    const admin = createServerAdminClient()
    const { error } = await admin.from('attendance_records').delete().eq('id', data.recordId)
    if (error) {
      console.error('Error deleting check-in:', error)
      throw new Error('Failed to delete check-in')
    }
    return { success: true }
  })

// ============================================
// ANALYTICS
// ============================================

// Raw joined row used to compute analytics in JS.
interface AnalyticsRow {
  id: string
  session_id: string
  member_id: string | null
  raw_name: string | null
  match_status: string
  checked_in_at: string
  checkin_method: string
  is_first_timer: boolean | null
  session: {
    session_date: string
    satellite_id: string | null
    service_type_id?: string | null
    service_type: { name: string; slug: string } | null
    satellite: { name: string } | null
  } | null
}

const statsSchema = z.object({
  accessToken: z.string(),
  serviceTypeId: z.string().uuid().optional(),
  satelliteId: z.string().uuid().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
})

export const getAttendanceStats = createServerFn({ method: 'POST' })
  .inputValidator((data: z.infer<typeof statsSchema>) => statsSchema.parse(data))
  .handler(async ({ data }): Promise<AttendanceStats> => {
    await requirePermission(data.accessToken, 'registration.read')
    const admin = createServerAdminClient()

    // Pull counted (non-ignored) records joined to session/service/satellite.
    // Paged: a plain select stops at 1000 rows and the totals would be short.
    const { rows: rowsRaw, error } = await fetchAllPages<AnalyticsRow>((from, to) =>
      admin
        .from('attendance_records')
        .select(
          'id, session_id, member_id, raw_name, match_status, checked_in_at, is_first_timer, session:service_sessions!attendance_records_session_id_fkey(session_date, satellite_id, service_type_id, service_type:service_types!service_sessions_service_type_id_fkey(name, slug), satellite:satellites!service_sessions_satellite_id_fkey(name))',
        )
        .neq('match_status', 'ignored')
        .order('id')
        .range(from, to) as unknown as PromiseLike<{ data: AnalyticsRow[] | null; error: unknown }>,
    )
    if (error) {
      console.error('Error fetching attendance stats:', error)
      throw new Error('Failed to fetch attendance stats')
    }

    let rows = rowsRaw

    // Apply filters in JS (keeps the joined query simple and index-friendly).
    if (data.from) rows = rows.filter((r) => (r.session?.session_date ?? '') >= data.from!)
    if (data.to) rows = rows.filter((r) => (r.session?.session_date ?? '') <= data.to!)
    if (data.satelliteId) rows = rows.filter((r) => r.session?.satellite_id === data.satelliteId)
    if (data.serviceTypeId) rows = rows.filter((r) => r.session?.service_type_id === data.serviceTypeId)

    // Aggregations over the filtered rows.
    const byServiceMap = new Map<string, { service_name: string; count: number }>()
    const bySatelliteMap = new Map<string, { satellite_name: string; count: number; satellite_id: string | null }>()
    const trendMap = new Map<
      string,
      { session_date: string; service_slug: string; service_name: string; count: number; first_timers: number }
    >()
    const memberCount = new Map<string, number>()
    const uniqueMembers = new Set<string>()
    const unmatchedNames = new Set<string>()
    let matchedCheckins = 0
    let pendingCount = 0

    for (const r of rows) {
      const svcName = r.session?.service_type?.name ?? 'Unknown'
      const svcSlug = r.session?.service_type?.slug ?? 'unknown'
      const satName = r.session?.satellite?.name ?? 'Unassigned'
      const satId = r.session?.satellite_id ?? null

      const svc = byServiceMap.get(svcSlug) ?? { service_name: svcName, count: 0 }
      svc.count += 1
      byServiceMap.set(svcSlug, svc)

      const satKey = satId ?? 'none'
      const sat = bySatelliteMap.get(satKey) ?? { satellite_name: satName, count: 0, satellite_id: satId }
      sat.count += 1
      bySatelliteMap.set(satKey, sat)

      // Only the answer recorded at check-in counts, as in the Excel export.
      const isFirstTimer = r.is_first_timer === true
      const tr =
        trendMap.get(r.session_id) ??
        {
          session_date: r.session?.session_date ?? '',
          service_slug: svcSlug,
          service_name: svcName,
          count: 0,
          first_timers: 0,
        }
      tr.count += 1
      if (isFirstTimer) tr.first_timers += 1
      trendMap.set(r.session_id, tr)

      if (r.member_id) {
        uniqueMembers.add(r.member_id)
        memberCount.set(r.member_id, (memberCount.get(r.member_id) ?? 0) + 1)
        matchedCheckins += 1
      }
      if (r.match_status === 'pending') {
        pendingCount += 1
        const key = normalizeName(r.raw_name)
        if (key) unmatchedNames.add(key)
      }
    }

    // Top attendees need member names.
    const topEntries = [...memberCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)
    let topAttendees: { member_id: string; name: string; count: number }[] = []
    if (topEntries.length > 0) {
      const { data: names } = await admin
        .from('members')
        .select('id, name')
        .in(
          'id',
          topEntries.map(([id]) => id),
        )
      const nameMap = new Map((names ?? []).map((m) => [m.id as string, m.name as string]))
      topAttendees = topEntries.map(([id, count]) => ({
        member_id: id,
        name: nameMap.get(id) ?? 'Unknown',
        count,
      }))
    }

    const trend = [...trendMap.entries()]
      .map(([session_id, v]) => ({ session_id, ...v }))
      .sort((a, b) => (a.session_date < b.session_date ? -1 : 1))

    return {
      totalCheckins: rows.length,
      matchedCheckins,
      pendingCount,
      unmatchedNames: unmatchedNames.size,
      servicesHeld: trendMap.size,
      uniqueMembers: uniqueMembers.size,
      byService: [...byServiceMap.entries()].map(([slug, v]) => ({
        service_slug: slug,
        service_name: v.service_name,
        count: v.count,
      })),
      bySatellite: [...bySatelliteMap.values()].map((v) => ({
        satellite_id: v.satellite_id,
        satellite_name: v.satellite_name,
        count: v.count,
      })),
      trend,
      topAttendees,
    }
  })

// ============================================
// MEMBER ATTENDANCE HISTORY
// ============================================

async function loadMemberAttendance(
  admin: ReturnType<typeof createServerAdminClient>,
  memberId: string,
): Promise<MemberAttendanceSummary> {
  const { data, error } = await admin
    .from('attendance_records')
    .select(
      'id, session_id, checked_in_at, checkin_method, match_status, session:service_sessions!attendance_records_session_id_fkey(session_date, service_type:service_types!service_sessions_service_type_id_fkey(name, slug), satellite:satellites!service_sessions_satellite_id_fkey(name))',
    )
    .eq('member_id', memberId)
    .neq('match_status', 'ignored')
    .order('checked_in_at', { ascending: false })
  if (error) {
    console.error('Error loading member attendance:', error)
    throw new Error('Failed to load attendance history')
  }

  const rows = (data ?? []) as unknown as AnalyticsRow[]
  const byServiceMap = new Map<string, { service_name: string; count: number }>()
  const recent: MemberAttendanceEntry[] = []
  for (const r of rows) {
    const svcName = r.session?.service_type?.name ?? 'Service'
    const svcSlug = r.session?.service_type?.slug ?? 'unknown'
    const svc = byServiceMap.get(svcSlug) ?? { service_name: svcName, count: 0 }
    svc.count += 1
    byServiceMap.set(svcSlug, svc)
    recent.push({
      record_id: r.id,
      session_id: r.session_id,
      session_date: r.session?.session_date ?? '',
      service_name: svcName,
      service_slug: svcSlug,
      satellite_name: r.session?.satellite?.name ?? null,
      checked_in_at: r.checked_in_at,
      checkin_method: r.checkin_method as CheckinMethod,
    })
  }

  return {
    totalCheckins: rows.length,
    byService: [...byServiceMap.entries()].map(([slug, v]) => ({
      service_slug: slug,
      service_name: v.service_name,
      count: v.count,
    })),
    recent: recent.slice(0, 25),
  }
}

// Staff-facing: attendance history for any member (registration.read).
export const getMemberAttendance = createServerFn({ method: 'POST' })
  .inputValidator((input: { accessToken: string; memberId: string }) =>
    z.object({ accessToken: z.string(), memberId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data }): Promise<MemberAttendanceSummary> => {
    await requirePermission(data.accessToken, 'registration.read')
    const admin = createServerAdminClient()
    return loadMemberAttendance(admin, data.memberId)
  })

// Member self-view: attendance for the caller's own linked member profile.
export const getMyAttendance = createServerFn({ method: 'POST' })
  .inputValidator((input: { accessToken: string }) =>
    z.object({ accessToken: z.string() }).parse(input),
  )
  .handler(async ({ data }): Promise<MemberAttendanceSummary | null> => {
    const caller = await getCaller(data.accessToken)
    const admin = createServerAdminClient()
    const { data: profile } = await admin
      .from('user_profiles')
      .select('member_id')
      .eq('id', caller.userId)
      .single()
    if (!profile?.member_id) return null
    return loadMemberAttendance(admin, profile.member_id)
  })
