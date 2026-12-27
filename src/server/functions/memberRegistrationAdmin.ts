// Admin review of member self-registrations and remembered phones.
import { MEMBER_LOGIN_DISABLED, registrationExportRows } from '../../lib/registrationReview'
//
// Reading the queue needs cell_groups.write (the church-wide permission of the
// claim queue). Every decision needs members.write. Sending a login needs
// users.manage and records an account invitation.

import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { createServerAdminClient } from '../../lib/supabase'
import { fetchAllPages } from '../../lib/fetchAllPages'
import { getPermissionMatrix, requirePermission, type CallerContext } from './_authGuard'
import { emailMemberLogin, findAuthUserByEmail, setPasswordLink } from '../authInvite'
import { placeMemberInCircle } from '../circlePlacement'
import { enrollInAgapayIfEligible } from '../agapayEnroll'
import { createMember } from './members'
import { INVITE_EMAIL_FAILED, accountChangeError, shareableInviteLink } from '../../lib/accountRules'
import { permissionsForRole } from '../../lib/auth'
import { claimCircleMemberIds } from '../../lib/claimRules'
import { leadsCircle } from '../../lib/circleRules'
import { AGAPAY_ENROLL_FAILED_RETRY_ON_EDIT } from '../../lib/agapay'
import { composeName } from '../../lib/nameParts'
import { normalizeEmail } from '../../lib/nameMatch'
import { MATCH_SIMILARITY_THRESHOLD } from '../../lib/constants'
import type { ClaimCandidateMember } from '../../lib/memberClaim'
import {
  ACCOUNT_EXISTS,
  REGISTRATION_ALREADY_RESOLVED,
  REGISTRATION_FIELDS,
  REGISTRATION_PAGE_SIZE,
  DISCIPLER_IS_SELF,
  LOGIN_ACTIVE,
  LOGIN_EMAILS_PER_DAY,
  LOGIN_LIMIT_REACHED,
  RECORD_HAS_ACCOUNT,
  buildLinkPlan,
  loginSendError,
  loginState,
  type LoginState,
  canSendLogin,
  fieldDiffs,
  newMemberFields,
  planAttendanceMoves,
  rankCandidates,
  rankDisciplers,
  type DeviceCheckin,
  type DisciplerCandidate,
  type LinkPlan,
  type MemberSnapshot,
  type NameLookups,
  type RegistrationFieldDiff,
} from '../../lib/registrationReview'
import { PHONE_ALREADY_LINKED, phoneLinkFilter } from '../../lib/registration'
import type {
  MemberDevice,
  MemberRegistration,
  RegistrationCandidate,
  RegistrationStatus,
} from '../../lib/registrationTypes'

type AdminClient = ReturnType<typeof createServerAdminClient>

const LOAD_FAILED = 'Registrations failed to load. Retry.'
const LINK_FAILED = 'Registration not linked. Retry.'
const DEVICES_FAILED = 'Phones failed to load. Retry.'

export interface RegistrationItem {
  registration: MemberRegistration
  satellite_name: string | null
  circle_name: string | null
  ministry_names: string[]
  /** Service where the form was submitted. */
  service_label: string | null
  matched_member_name: string | null
  has_account: boolean
  /** Linked rows with a member record only. */
  login: LoginState | null
  candidates: RegistrationCandidate[]
  /** Records close to the typed discipler name. Pending rows only. */
  discipler_candidates: DisciplerCandidate[]
}

export interface RegistrationPage {
  items: RegistrationItem[]
  total: number
  pendingCount: number
}

export interface LinkResult {
  memberId: string
  /** Steps after the link that did not happen, or null. */
  notice: string | null
}

function fail(message: string, error: unknown): never {
  console.error(message, error)
  throw new Error(message)
}

const unique = (values: (string | null | undefined)[]) => [...new Set(values.filter((v): v is string => Boolean(v)))]

/** id -> name for the listed rows of a table. */
async function namesById(admin: AdminClient, table: string, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map()
  const { data, error } = await (admin.from(table as 'members') as any).select('id, name').in('id', ids)
  if (error) fail(LOAD_FAILED, error)
  return new Map(((data ?? []) as { id: string; name: string }[]).map((r) => [r.id, r.name]))
}

async function loadRegistration(admin: AdminClient, id: string): Promise<MemberRegistration> {
  const { data, error } = await admin.from('member_registrations' as 'members').select('*').eq('id', id).maybeSingle()
  if (error) fail(LOAD_FAILED, error)
  if (!data) throw new Error(REGISTRATION_ALREADY_RESOLVED)
  return data as unknown as MemberRegistration
}

async function loadPending(admin: AdminClient, id: string): Promise<MemberRegistration> {
  const reg = await loadRegistration(admin, id)
  if (reg.status !== 'pending') throw new Error(REGISTRATION_ALREADY_RESOLVED)
  return reg
}

/** Move a registration out of pending. Exactly one of two concurrent decisions wins. */
async function resolvePending(
  admin: AdminClient,
  id: string,
  fields: { status: RegistrationStatus; matched_member_id: string | null; resolved_by: string; note?: string | null },
) {
  const now = new Date().toISOString()
  const { data, error } = await admin
    .from('member_registrations' as 'members')
    .update({ ...fields, resolved_at: now, updated_at: now } as never)
    .eq('id', id)
    .eq('status' as 'id', 'pending')
    .select('id')
  if (error) fail('Registration update failed. Retry.', error)
  if ((data ?? []).length !== 1) throw new Error(REGISTRATION_ALREADY_RESOLVED)
}

/** Back to the queue after a failed step. Logged only. */
async function reopen(admin: AdminClient, reg: MemberRegistration) {
  const { error } = await admin
    .from('member_registrations' as 'members')
    .update({ status: 'pending', matched_member_id: null, resolved_by: null, resolved_at: null } as never)
    .eq('id', reg.id)
  if (error) console.error('Error reopening registration:', error)
}

async function loadSnapshot(admin: AdminClient, memberId: string): Promise<MemberSnapshot & { name: string }> {
  const [memberRes, circleRes, ledRes, ministryRes] = await Promise.all([
    admin
      .from('members')
      .select('id, name, phone, email, birthday, satellite_id, discipler_id, joined_date, is_archived')
      .eq('id', memberId)
      .maybeSingle(),
    admin.from('member_cell_groups').select('cell_group_id').eq('member_id', memberId).eq('is_active', true),
    admin.from('cell_groups').select('id').eq('leader_id', memberId).eq('is_active', true),
    admin.from('member_ministries').select('ministry_id').eq('member_id', memberId).eq('is_active', true),
  ])
  const error = memberRes.error ?? circleRes.error ?? ledRes.error ?? ministryRes.error
  if (error) fail('Member record failed to load. Retry.', error)
  const member = memberRes.data as unknown as (MemberSnapshot & { name: string; is_archived: boolean | null }) | null
  if (!member || member.is_archived) throw new Error('Member record not found.')

  return {
    ...member,
    circleIds: unique([
      ...((circleRes.data ?? []) as unknown as { cell_group_id: string }[]).map((r) => r.cell_group_id),
      ...((ledRes.data ?? []) as unknown as { id: string }[]).map((r) => r.id),
    ]),
    ministryIds: unique(
      ((ministryRes.data ?? []) as unknown as { ministry_id: string }[]).map((r) => r.ministry_id),
    ),
  }
}

// ============================================
// LOGIN
// ============================================

const LOGIN_FAILED = 'Login not sent. Retry.'

interface AccountRow {
  id: string
  member_id: string
  role: string
  is_active: boolean | null
  last_login_at: string | null
}

async function accountsOf(admin: AdminClient, memberIds: string[], failure: string): Promise<AccountRow[]> {
  if (memberIds.length === 0) return []
  const { data, error } = await admin
    .from('user_profiles')
    .select('id, member_id, role, is_active, last_login_at')
    .in('member_id', memberIds)
  if (error) fail(failure, error)
  return (data ?? []) as unknown as AccountRow[]
}

async function authUser(admin: AdminClient, id: string, failure: string) {
  const { data, error } = await admin.auth.admin.getUserById(id)
  if (error || !data?.user) fail(failure, error)
  return data.user
}

/** member id -> login state, from the account and its invitation rows. */
async function loginStates(admin: AdminClient, memberIds: string[]): Promise<Map<string, LoginState>> {
  const accounts = await accountsOf(admin, memberIds, LOAD_FAILED)
  const states = new Map<string, LoginState>(memberIds.map((id) => [id, loginState(null, null)]))
  if (accounts.length === 0) return states

  const { data, error } = await admin
    .from('user_invitations')
    .select('invited_user_id, created_at')
    .in('invited_user_id', accounts.map((a) => a.id))
    .order('created_at', { ascending: false })
  if (error) fail(LOAD_FAILED, error)
  const sent = (data ?? []) as unknown as { invited_user_id: string; created_at: string }[]

  for (const account of accounts) {
    const user = await authUser(admin, account.id, LOAD_FAILED)
    states.set(
      account.member_id,
      loginState(
        {
          role: account.role,
          isActive: account.is_active !== false,
          signedIn: Boolean(user.last_sign_in_at || account.last_login_at),
          createdAt: user.created_at ?? null,
        },
        sent.find((row) => row.invited_user_id === account.id)?.created_at ?? null,
      ),
    )
  }
  return states
}

/** Counts every invitation row of the address, so resends from Accounts count too. */
async function assertLoginLimit(admin: AdminClient, email: string) {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const { count, error } = await admin
    .from('user_invitations')
    .select('id', { count: 'exact', head: true })
    .eq('email', email)
    .gte('created_at', since)
  if (error) fail(LOGIN_FAILED, error)
  if ((count ?? 0) >= LOGIN_EMAILS_PER_DAY) throw new Error(LOGIN_LIMIT_REACHED)
}

/** A non-admin grants no role stronger than their own. */
async function assertMayGrantMember(admin: AdminClient, caller: CallerContext) {
  if (caller.role === 'admin') return
  const matrix = await getPermissionMatrix(admin)
  const refusal = accountChangeError({
    action: 'invite',
    callerId: caller.userId,
    callerRole: caller.role,
    targetId: null,
    target: null,
    nextRole: 'member',
    activeAdminCount: 0,
    callerPermissions: permissionsForRole(caller.role, matrix),
    nextRolePermissions: permissionsForRole('member', matrix),
  })
  if (refusal) throw new Error(refusal)
}

/** Invitation row of one send: dates the card and feeds the daily limit. */
async function recordLoginSend(admin: AdminClient, email: string, userId: string, callerId: string) {
  const { error: supersedeErr } = await admin
    .from('user_invitations')
    .update({ status: 'revoked' })
    .eq('email', email)
    .eq('status', 'pending')
  if (supersedeErr) console.error('Error superseding invitations:', supersedeErr)
  const { error } = await admin.from('user_invitations').insert({
    email,
    role: 'member',
    satellite_id: null,
    invited_by: callerId,
    invited_user_id: userId,
    status: 'pending',
  })
  if (error) fail(LOGIN_FAILED, error)
}

/** New member account linked to the record. A half-made account is removed. */
async function createMemberLogin(admin: AdminClient, email: string, memberId: string, callerId: string) {
  // generateLink would reuse an existing account: refuse first.
  if (await findAuthUserByEmail(admin, email)) throw new Error(ACCOUNT_EXISTS)
  await assertLoginLimit(admin, email)

  const { userId, link } = await setPasswordLink(admin, 'invite', email, { invited_role: 'member' })
  try {
    // The signup trigger created the profile.
    const { data, error } = await admin
      .from('user_profiles')
      .update({ role: 'member', member_id: memberId, satellite_id: null })
      .eq('id', userId)
      .select('id')
    if (error || (data ?? []).length !== 1) fail(LOGIN_FAILED, error)
    await recordLoginSend(admin, email, userId, callerId)
  } catch (err) {
    const { error } = await admin.auth.admin.deleteUser(userId)
    if (error) console.error('Error removing unfinished account:', error)
    throw err
  }
  return { email, link }
}

/** The address must be on the record, and the registering phone not removed. */
async function assertLoginAllowed(admin: AdminClient, reg: MemberRegistration, memberId: string, sendTo: string) {
  const [member, device] = await Promise.all([
    admin.from('members').select('email').eq('id', memberId).maybeSingle(),
    reg.device_id
      ? admin.from('member_devices' as 'members').select('revoked_at').eq('id', reg.device_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ])
  if (member.error || device.error) fail(LOGIN_FAILED, member.error ?? device.error)
  const refusal = loginSendError(
    [reg.email, sendTo],
    (member.data as unknown as { email: string | null } | null)?.email,
    Boolean((device.data as unknown as { revoked_at: string | null } | null)?.revoked_at),
  )
  if (refusal) throw new Error(refusal)
}

/** Fresh link for a member account that has never signed in. */
async function renewMemberLogin(admin: AdminClient, account: AccountRow, reg: MemberRegistration, callerId: string) {
  const user = await authUser(admin, account.id, LOGIN_FAILED)
  if (user.last_sign_in_at || account.last_login_at) throw new Error(LOGIN_ACTIVE)
  if (account.role !== 'member' || account.is_active === false) throw new Error(RECORD_HAS_ACCOUNT)
  const email = normalizeEmail(user.email)
  if (!email) fail(LOGIN_FAILED, 'account without email')
  await assertLoginAllowed(admin, reg, account.member_id, email)
  await assertLoginLimit(admin, email)

  const { link } = await setPasswordLink(admin, 'recovery', email)
  await recordLoginSend(admin, email, account.id, callerId)
  return { email, link }
}

// ============================================
// QUEUE
// ============================================

async function allSatelliteNames(admin: AdminClient): Promise<Map<string, string>> {
  const { data, error } = await admin.from('satellites').select('id, name')
  if (error) fail(LOAD_FAILED, error)
  return new Map(((data ?? []) as unknown as { id: string; name: string }[]).map((r) => [r.id, r.name]))
}

/** Members with an account or another remembered phone. */
async function loadUsedRecords(admin: AdminClient) {
  const [accounts, devices] = await Promise.all([
    admin.from('user_profiles').select('member_id').not('member_id', 'is', null),
    admin
      .from('member_devices' as 'members')
      .select('id, member_id')
      .not('member_id' as 'id', 'is', null)
      .is('revoked_at' as 'id', null),
  ])
  if (accounts.error || devices.error) fail(LOAD_FAILED, accounts.error ?? devices.error)
  return {
    accounts: new Set(((accounts.data ?? []) as unknown as { member_id: string }[]).map((r) => r.member_id)),
    devices: (devices.data ?? []) as unknown as { id: string; member_id: string }[],
  }
}

async function circleMemberIds(admin: AdminClient, cellGroupId: string | null): Promise<Set<string>> {
  if (!cellGroupId) return new Set()
  const [membership, group] = await Promise.all([
    admin.from('member_cell_groups').select('member_id').eq('cell_group_id', cellGroupId).eq('is_active', true),
    admin.from('cell_groups').select('leader_id').eq('id', cellGroupId).maybeSingle(),
  ])
  const circle = group.data as unknown as { leader_id: string | null } | null
  let disciples: string[] = []
  if (circle?.leader_id) {
    const { data } = await admin
      .from('members')
      .select('id')
      .eq('discipler_id', circle.leader_id)
      .eq('is_archived', false)
    disciples = ((data ?? []) as unknown as { id: string }[]).map((r) => r.id)
  }
  const members = ((membership.data ?? []) as unknown as { member_id: string }[]).map((r) => r.member_id)
  return claimCircleMemberIds(circle, members, disciples)
}

/** Typo tolerance from the database; a failure falls back to token scoring. */
async function trigramSimilarity(admin: AdminClient, name: string): Promise<Map<string, number>> {
  const { data, error } = await admin.rpc(
    'search_members_similar' as never,
    { q: name, threshold: MATCH_SIMILARITY_THRESHOLD, max_results: 10 } as never,
  )
  if (error) console.error('Error fetching registration candidates:', error)
  return new Map(((data ?? []) as unknown as { id: string; sim: number }[]).map((r) => [r.id, Number(r.sim)]))
}

/** session id -> "title or service type, date". */
async function serviceLabels(admin: AdminClient, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map()
  const { data, error } = await admin
    .from('service_sessions' as 'members')
    .select('id, title, session_date, service_type_id')
    .in('id', ids)
  if (error) fail(LOAD_FAILED, error)
  const rows = (data ?? []) as unknown as {
    id: string
    title: string | null
    session_date: string
    service_type_id: string | null
  }[]
  const types = await namesById(admin, 'service_types', unique(rows.map((r) => r.service_type_id)))
  return new Map(
    rows.map((r) => [
      r.id,
      [r.title || types.get(r.service_type_id ?? '') || 'Service', r.session_date].join(', '),
    ]),
  )
}

export const getRegistrations = createServerFn({ method: 'POST' })
  .inputValidator((input: { accessToken: string; status: RegistrationStatus; page: number }) =>
    z
      .object({
        accessToken: z.string(),
        status: z.enum(['pending', 'linked', 'rejected']),
        page: z.number().int().min(0),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<RegistrationPage> => {
    await requirePermission(data.accessToken, 'cell_groups.write')
    const admin = createServerAdminClient()

    const from = data.page * REGISTRATION_PAGE_SIZE
    const [pageRes, pendingRes] = await Promise.all([
      admin
        .from('member_registrations' as 'members')
        .select('*', { count: 'exact' })
        .eq('status' as 'id', data.status)
        // Oldest first while waiting, newest first once resolved.
        .order('created_at', { ascending: data.status === 'pending' })
        .range(from, from + REGISTRATION_PAGE_SIZE - 1),
      admin
        .from('member_registrations' as 'members')
        .select('id', { count: 'exact', head: true })
        .eq('status' as 'id', 'pending'),
    ])
    if (pageRes.error || pendingRes.error) fail(LOAD_FAILED, pageRes.error ?? pendingRes.error)

    const regs = (pageRes.data ?? []) as unknown as MemberRegistration[]
    const [satellites, circles, ministries, matched, services, used] = await Promise.all([
      allSatelliteNames(admin),
      namesById(admin, 'cell_groups', unique(regs.map((r) => r.cell_group_id))),
      namesById(admin, 'ministries', unique(regs.flatMap((r) => r.ministry_ids))),
      namesById(admin, 'members', unique(regs.map((r) => r.matched_member_id))),
      serviceLabels(admin, unique(regs.map((r) => r.session_id))),
      loadUsedRecords(admin),
    ])

    let directory: ClaimCandidateMember[] = []
    if (regs.some((r) => r.status === 'pending')) {
      const all = await fetchAllPages((pageFrom, to) =>
        admin
          .from('members')
          .select('id, name, email, phone, birthday, satellite_id')
          .eq('is_archived', false)
          .order('id')
          .range(pageFrom, to),
      )
      if (all.error) fail(LOAD_FAILED, all.error)
      directory = all.rows as unknown as ClaimCandidateMember[]
    }

    const logins = await loginStates(
      admin,
      unique(regs.filter((r) => r.status === 'linked').map((r) => r.matched_member_id)),
    )

    const items: RegistrationItem[] = []
    for (const reg of regs) {
      let candidates: RegistrationCandidate[] = []
      if (reg.status === 'pending') {
        const [groupMemberIds, trigramSim] = await Promise.all([
          circleMemberIds(admin, reg.cell_group_id),
          trigramSimilarity(admin, composeName(reg)),
        ])
        const linkedMemberIds = new Set([
          ...used.accounts,
          ...used.devices.filter((d) => d.id !== reg.device_id).map((d) => d.member_id),
        ])
        candidates = rankCandidates(reg, directory, { groupMemberIds, trigramSim, linkedMemberIds }, satellites)
      }
      items.push({
        registration: reg,
        satellite_name: reg.satellite_id ? satellites.get(reg.satellite_id) ?? null : null,
        circle_name: reg.cell_group_id ? circles.get(reg.cell_group_id) ?? null : null,
        ministry_names: reg.ministry_ids.map((id) => ministries.get(id) ?? 'Unknown'),
        service_label: reg.session_id ? services.get(reg.session_id) ?? null : null,
        matched_member_name: reg.matched_member_id ? matched.get(reg.matched_member_id) ?? null : null,
        has_account: Boolean(reg.matched_member_id && used.accounts.has(reg.matched_member_id)),
        login: reg.status === 'linked' && reg.matched_member_id ? logins.get(reg.matched_member_id) ?? null : null,
        candidates,
        discipler_candidates:
          reg.status === 'pending' ? rankDisciplers(reg.discipler_name, directory, satellites) : [],
      })
    }

    return { items, total: pageRes.count ?? 0, pendingCount: pendingRes.count ?? 0 }
  })

/**
 * Every pending and linked registration, for the login planning sheet. The
 * sheet carries contact details, so it needs the member write permission.
 */
export const exportRegistrations = createServerFn({ method: 'POST' })
  .inputValidator((input: { accessToken: string }) => z.object({ accessToken: z.string() }).parse(input))
  .handler(async ({ data }): Promise<{ rows: string[][] }> => {
    await requirePermission(data.accessToken, 'members.write')
    const admin = createServerAdminClient()

    const read = await fetchAllPages<MemberRegistration>(
      (from, to) =>
        admin
          .from('member_registrations' as 'members')
          .select('*')
          .in('status' as 'id', ['pending', 'linked'])
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to) as never,
    )
    if (read.error) fail(LOAD_FAILED, read.error)

    const regs = read.rows
    const [satellites, circles, members] = await Promise.all([
      allSatelliteNames(admin),
      namesById(admin, 'cell_groups', unique(regs.map((r) => r.cell_group_id))),
      namesById(admin, 'members', unique(regs.map((r) => r.matched_member_id))),
    ])
    return { rows: registrationExportRows(regs, { members, satellites, circles }) }
  })

export const getPendingRegistrationCount = createServerFn({ method: 'POST' })
  .inputValidator((input: { accessToken: string }) => z.object({ accessToken: z.string() }).parse(input))
  .handler(async ({ data }): Promise<number> => {
    await requirePermission(data.accessToken, 'cell_groups.write')
    const admin = createServerAdminClient()
    const { count, error } = await admin
      .from('member_registrations' as 'members')
      .select('id', { count: 'exact', head: true })
      .eq('status' as 'id', 'pending')
    if (error) fail(LOAD_FAILED, error)
    return count ?? 0
  })

// ============================================
// DECISIONS
// ============================================

export interface LinkPreview {
  memberName: string
  diffs: RegistrationFieldDiff[]
}

/** The answers that differ from one record, for the Link dialog. */
export const getRegistrationDiff = createServerFn({ method: 'POST' })
  .inputValidator((input: { accessToken: string; registrationId: string; memberId: string }) =>
    z
      .object({ accessToken: z.string(), registrationId: z.string().uuid(), memberId: z.string().uuid() })
      .parse(input),
  )
  .handler(async ({ data }): Promise<LinkPreview> => {
    await requirePermission(data.accessToken, 'members.write')
    const admin = createServerAdminClient()
    const reg = await loadPending(admin, data.registrationId)
    const record = await loadSnapshot(admin, data.memberId)

    const [satellites, circles, ministries, members] = await Promise.all([
      namesById(admin, 'satellites', unique([reg.satellite_id, record.satellite_id])),
      namesById(admin, 'cell_groups', unique([reg.cell_group_id, ...record.circleIds])),
      namesById(admin, 'ministries', unique([...reg.ministry_ids, ...record.ministryIds])),
      namesById(admin, 'members', unique([record.discipler_id])),
    ])
    const names: NameLookups = { satellites, circles, ministries, members }
    return { memberName: record.name, diffs: fieldDiffs(reg, record, names) }
  })

/** Join a ministry as volunteer, reactivating an earlier row. */
async function addMinistry(admin: AdminClient, memberId: string, ministryId: string): Promise<boolean> {
  const { data: existing, error: readErr } = await admin
    .from('member_ministries')
    .select('id')
    .eq('member_id', memberId)
    .eq('ministry_id', ministryId)
    .maybeSingle()
  if (readErr) {
    console.error('Error checking ministry membership:', readErr)
    return false
  }
  const row = existing as unknown as { id: string } | null
  const { error } = row
    ? await admin.from('member_ministries').update({ is_active: true, left_at: null } as never).eq('id', row.id)
    : await admin
        .from('member_ministries')
        .insert({ member_id: memberId, ministry_id: ministryId, role: 'volunteer', is_active: true } as never)
  if (error) console.error('Error adding ministry from registration:', error)
  return !error
}

/**
 * Move the phone's unlinked check-ins to the member, with the values
 * confirmMatch writes. Returns false when a row was not moved.
 */
async function moveCheckins(
  admin: AdminClient,
  reg: MemberRegistration,
  deviceId: string,
  memberId: string,
  userId: string,
) {
  const [deviceRes, memberRes] = await Promise.all([
    admin
      .from('attendance_records' as 'members')
      .select('id, session_id, match_status, raw_name')
      .eq('device_id' as 'id', deviceId)
      .is('member_id' as 'id', null),
    fetchAllPages((from, to) =>
      admin
        .from('attendance_records' as 'members')
        .select('id, session_id')
        .eq('member_id' as 'id', memberId)
        .order('id')
        .range(from, to),
    ),
  ])
  if (deviceRes.error || memberRes.error) {
    console.error('Error loading phone check-ins:', deviceRes.error ?? memberRes.error)
    return false
  }
  const plan = planAttendanceMoves(
    (deviceRes.data ?? []) as unknown as DeviceCheckin[],
    new Set((memberRes.rows as unknown as { session_id: string }[]).map((r) => r.session_id)),
    reg,
  )

  let ok = true
  const write = async (ids: string[], fields: Record<string, unknown>) => {
    if (ids.length === 0) return
    const { error } = await admin
      .from('attendance_records' as 'members')
      .update(fields as never)
      .in('id', ids)
      .is('member_id' as 'id', null)
    if (error) {
      console.error('Error moving phone check-ins:', error)
      ok = false
    }
  }
  // One row at a time: one clash must not block the others.
  for (const id of plan.link) {
    await write([id], { member_id: memberId, match_status: 'confirmed', matched_by: userId })
  }
  await write(plan.duplicate, {
    match_status: 'ignored',
    note: 'Duplicate of an existing check-in',
    matched_by: userId,
  })
  return ok
}

/** Everything after the registration is claimed: phone, check-ins, circle, ministries. */
async function completeLink(
  admin: AdminClient,
  reg: MemberRegistration,
  memberId: string,
  plan: LinkPlan,
  userId: string,
): Promise<LinkResult> {
  const notes: string[] = []

  if (reg.device_id) {
    const { data: claimed, error } = await admin
      .from('member_devices' as 'members')
      .update({ member_id: memberId } as never)
      .eq('id', reg.device_id)
      .or(phoneLinkFilter(memberId))
      .select('id')
    if (error) {
      await reopen(admin, reg)
      fail(LINK_FAILED, error)
    }
    if ((claimed ?? []).length !== 1) {
      await reopen(admin, reg)
      throw new Error(PHONE_ALREADY_LINKED)
    }
    if (!(await moveCheckins(admin, reg, reg.device_id, memberId, userId))) notes.push('Some check-ins not moved.')
  }

  let enrollFailed = false
  if (plan.cellGroupId) {
    const { data: circle } = await admin
      .from('cell_groups')
      .select('leader_id, co_leader_id')
      .eq('id', plan.cellGroupId)
      .maybeSingle()
    if (!leadsCircle(memberId, circle as unknown as { leader_id: string | null; co_leader_id: string | null } | null)) {
      const placed = await placeMemberInCircle(admin, {
        memberId,
        cellGroupId: plan.cellGroupId,
        role: 'member',
        actorUserId: userId,
        source: 'registration',
      })
      if (!placed.ok) notes.push(`Quest Circle not added. ${placed.reason}`)
      else enrollFailed = placed.agapayEnroll === 'failed'
    }
  }

  let ministryFailed = false
  for (const ministryId of plan.ministryIds) {
    if (!(await addMinistry(admin, memberId, ministryId))) ministryFailed = true
  }
  if (ministryFailed) notes.push('Some ministries not added.')

  if (plan.patch.discipler_id) {
    enrollFailed = (await enrollInAgapayIfEligible(admin, memberId, userId, 'registration')) === 'failed'
  }
  if (enrollFailed) notes.push(AGAPAY_ENROLL_FAILED_RETRY_ON_EDIT)

  const notice = notes.join(' ') || null
  if (notice) {
    const { error } = await admin
      .from('member_registrations' as 'members')
      .update({ note: notice } as never)
      .eq('id', reg.id)
    if (error) console.error('Error saving registration note:', error)
  }
  return { memberId, notice }
}

async function assertDiscipler(admin: AdminClient, disciplerId: string) {
  const { data, error } = await admin
    .from('members')
    .select('id')
    .eq('id', disciplerId)
    .eq('is_archived', false)
    .maybeSingle()
  if (error) fail(LINK_FAILED, error)
  if (!data) throw new Error('Discipler record not found.')
}

/** Refuse before any write when the phone is on another record. */
async function assertPhoneFree(admin: AdminClient, deviceId: string | null, memberId: string | null) {
  if (!deviceId) return
  const { data, error } = await admin
    .from('member_devices' as 'members')
    .select('member_id')
    .eq('id', deviceId)
    .maybeSingle()
  if (error) fail(LINK_FAILED, error)
  const linked = (data as unknown as { member_id: string | null } | null)?.member_id
  if (linked && linked !== memberId) throw new Error(PHONE_ALREADY_LINKED)
}

export const linkRegistration = createServerFn({ method: 'POST' })
  .inputValidator(
    (input: {
      accessToken: string
      registrationId: string
      memberId: string
      fields: (typeof REGISTRATION_FIELDS)[number][]
      disciplerId?: string | null
    }) =>
      z
        .object({
          accessToken: z.string(),
          registrationId: z.string().uuid(),
          memberId: z.string().uuid(),
          fields: z.array(z.enum(REGISTRATION_FIELDS)),
          disciplerId: z.string().uuid().optional().nullable(),
        })
        .parse(input),
  )
  .handler(async ({ data }): Promise<LinkResult> => {
    const caller = await requirePermission(data.accessToken, 'members.write')
    const admin = createServerAdminClient()
    const reg = await loadPending(admin, data.registrationId)
    const record = await loadSnapshot(admin, data.memberId)
    if (data.disciplerId === data.memberId) throw new Error(DISCIPLER_IS_SELF)
    const plan = buildLinkPlan(reg, record, data.fields, data.disciplerId ?? null)
    if (plan.patch.discipler_id) await assertDiscipler(admin, plan.patch.discipler_id)
    await assertPhoneFree(admin, reg.device_id, data.memberId)

    await resolvePending(admin, reg.id, {
      status: 'linked',
      matched_member_id: data.memberId,
      resolved_by: caller.userId,
    })

    if (Object.keys(plan.patch).length > 0) {
      const { error } = await admin.from('members').update(plan.patch as never).eq('id', data.memberId)
      if (error) {
        await reopen(admin, reg)
        if (error.code === '23505') throw new Error('Email already on another record. Untick Email.')
        fail(LINK_FAILED, error)
      }
    }

    return completeLink(admin, reg, data.memberId, plan, caller.userId)
  })

export const createMemberFromRegistration = createServerFn({ method: 'POST' })
  .inputValidator((input: { accessToken: string; registrationId: string; disciplerId?: string | null }) =>
    z
      .object({
        accessToken: z.string(),
        registrationId: z.string().uuid(),
        disciplerId: z.string().uuid().optional().nullable(),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<LinkResult> => {
    const caller = await requirePermission(data.accessToken, 'members.write')
    const admin = createServerAdminClient()
    const reg = await loadPending(admin, data.registrationId)
    if (data.disciplerId) await assertDiscipler(admin, data.disciplerId)
    await assertPhoneFree(admin, reg.device_id, null)

    // Claimed before the insert, so a concurrent decision creates no record.
    await resolvePending(admin, reg.id, { status: 'linked', matched_member_id: null, resolved_by: caller.userId })

    let memberId: string
    try {
      // createMember carries the validation, name-part review and Agapay enrollment.
      const member = await createMember({
        data: { accessToken: data.accessToken, ...newMemberFields(reg, data.disciplerId ?? null) } as never,
      })
      memberId = member.id
    } catch (err) {
      await reopen(admin, reg)
      throw err
    }

    const { error } = await admin
      .from('member_registrations' as 'members')
      .update({ matched_member_id: memberId } as never)
      .eq('id', reg.id)
    if (error) console.error('Error saving new member on registration:', error)

    return completeLink(
      admin,
      reg,
      memberId,
      { patch: {}, cellGroupId: reg.cell_group_id, ministryIds: reg.ministry_ids },
      caller.userId,
    )
  })

export const rejectRegistration = createServerFn({ method: 'POST' })
  .inputValidator((input: { accessToken: string; registrationId: string; note?: string | null }) =>
    z
      .object({
        accessToken: z.string(),
        registrationId: z.string().uuid(),
        note: z.string().trim().max(200).optional().nullable(),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<{ success: boolean }> => {
    const caller = await requirePermission(data.accessToken, 'members.write')
    const admin = createServerAdminClient()
    const reg = await loadPending(admin, data.registrationId)
    await resolvePending(admin, reg.id, {
      status: 'rejected',
      matched_member_id: null,
      resolved_by: caller.userId,
      note: data.note || null,
    })
    return { success: true }
  })

export interface SendLoginResult {
  emailed: boolean
  actionLink: string | null
  notice: string | null
}

export const sendRegistrationLogin = createServerFn({ method: 'POST' })
  .inputValidator((input: { accessToken: string; registrationId: string; resend?: boolean }) =>
    z.object({ accessToken: z.string(), registrationId: z.string().uuid(), resend: z.boolean().optional() }).parse(input),
  )
  .handler(async ({ data }): Promise<SendLoginResult> => {
    const caller = await requirePermission(data.accessToken, 'users.manage')
    // Off on the server too, until MEMBER_LOGIN_ENABLED=true is set in the environment.
    if (process.env.MEMBER_LOGIN_ENABLED !== 'true') throw new Error(MEMBER_LOGIN_DISABLED)
    const admin = createServerAdminClient()
    const reg = await loadRegistration(admin, data.registrationId)
    const memberId = reg.matched_member_id
    if (!memberId || !canSendLogin(reg, false)) throw new Error('Login not sent. Link the registration first.')
    await assertMayGrantMember(admin, caller)

    const [account] = await accountsOf(admin, [memberId], LOGIN_FAILED)
    let login: { email: string; link: string | null }
    if (data.resend) {
      if (!account) throw new Error('Login not sent. Reload the list.')
      login = await renewMemberLogin(admin, account, reg, caller.userId)
    } else {
      if (account) throw new Error(RECORD_HAS_ACCOUNT)
      const email = normalizeEmail(reg.email)
      if (!email) throw new Error('Email address invalid.')
      await assertLoginAllowed(admin, reg, memberId, email)
      login = await createMemberLogin(admin, email, memberId, caller.userId)
    }

    const emailed = login.link ? await emailMemberLogin(login.email, reg.first_name, login.link) : false
    // Only an admin receives the raw link, and only when no email went out.
    const actionLink = emailed ? null : shareableInviteLink(caller.role, login.link)
    return { emailed, actionLink, notice: !emailed && !actionLink ? INVITE_EMAIL_FAILED : null }
  })

// ============================================
// REMEMBERED PHONES
// ============================================

export type RememberedPhone = Pick<MemberDevice, 'id' | 'label' | 'created_at' | 'last_seen_at'>

export const getMemberDevices = createServerFn({ method: 'POST' })
  .inputValidator((input: { accessToken: string; memberId: string }) =>
    z.object({ accessToken: z.string(), memberId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data }): Promise<RememberedPhone[]> => {
    await requirePermission(data.accessToken, 'members.write')
    const admin = createServerAdminClient()
    // Never the key hash.
    const { data: rows, error } = await admin
      .from('member_devices' as 'members')
      .select('id, label, created_at, last_seen_at')
      .eq('member_id' as 'id', data.memberId)
      .is('revoked_at' as 'id', null)
      .order('created_at', { ascending: false })
    if (error) fail(DEVICES_FAILED, error)
    return (rows ?? []) as unknown as RememberedPhone[]
  })

export const removeMemberDevice = createServerFn({ method: 'POST' })
  .inputValidator((input: { accessToken: string; memberId: string; deviceId: string }) =>
    z.object({ accessToken: z.string(), memberId: z.string().uuid(), deviceId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data }): Promise<{ success: boolean }> => {
    await requirePermission(data.accessToken, 'members.write')
    const admin = createServerAdminClient()
    const { data: rows, error } = await admin
      .from('member_devices' as 'members')
      .update({ revoked_at: new Date().toISOString() } as never)
      .eq('id', data.deviceId)
      .eq('member_id' as 'id', data.memberId)
      .is('revoked_at' as 'id', null)
      .select('id')
    if (error) fail('Phone not removed. Retry.', error)
    if ((rows ?? []).length !== 1) throw new Error('Phone already removed. Reload the page.')
    return { success: true }
  })
