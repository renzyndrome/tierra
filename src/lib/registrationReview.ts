// Pure rules for reviewing member self-registrations (/admin/claims,
// Registrations tab). No database access, so every rule is unit-testable.

import {
  CLAIM_MAX_CANDIDATES,
  CLAIM_SHOW_THRESHOLD,
  scoreClaimCandidate,
  type ClaimCandidateMember,
  type ClaimContext,
} from './memberClaim'
import { AUTO_MATCH_CONFIDENCE, nameMatchConfidence, normalizeEmail, normalizePhone } from './nameMatch'
import { cleanPart, composeName } from './nameParts'
import { checkInsOfRegistrant, isoDate } from './registration'
import type { MemberRegistration, RegistrationCandidate } from './registrationTypes'

export const REGISTRATION_ALREADY_RESOLVED = 'Registration already resolved. Reload the list.'
export const ACCOUNT_EXISTS = 'Account exists for this email address.'
export const RECORD_HAS_ACCOUNT = 'Record already has an account.'
export const LOGIN_ACTIVE = 'Login already active.'
export const LOGIN_LIMIT_REACHED = 'Login limit reached. Retry tomorrow.'
export const LOGIN_EMAILS_PER_DAY = 3
export const DISCIPLER_NOT_SELECTED = 'Discipler not selected.'
export const DISCIPLER_IS_SELF = 'Discipler not saved. Pick another record.'
export const REGISTRATION_PAGE_SIZE = 10

export const REGISTRATION_FIELDS = [
  'phone', 'email', 'birthday', 'satellite', 'cellGroup', 'discipler', 'ministries', 'yearJoined',
] as const
export type RegistrationField = (typeof REGISTRATION_FIELDS)[number]

export const REGISTRATION_FIELD_LABELS: Record<RegistrationField, string> = {
  phone: 'Mobile',
  email: 'Email',
  birthday: 'Birthday',
  satellite: 'Satellite',
  cellGroup: 'Quest Circle',
  discipler: 'Discipler',
  ministries: 'Ministries',
  yearJoined: 'Year joined',
}

/** The parts of a member record that a registration can change. */
export interface MemberSnapshot {
  id: string
  phone: string | null
  email: string | null
  birthday: string | null
  satellite_id: string | null
  discipler_id: string | null
  joined_date: string | null
  /** Circles the member is active in or leads. */
  circleIds: string[]
  ministryIds: string[]
}

export interface NameLookups {
  satellites: ReadonlyMap<string, string>
  circles: ReadonlyMap<string, string>
  ministries: ReadonlyMap<string, string>
  members: ReadonlyMap<string, string>
}

export interface RegistrationFieldDiff {
  field: RegistrationField
  submitted: string
  current: string
  defaultTicked: boolean
}

export interface MemberPatch {
  phone?: string
  email?: string
  birthday?: string
  satellite_id?: string
  discipler_id?: string
  joined_date?: string
}

export interface LinkPlan {
  patch: MemberPatch
  cellGroupId: string | null
  ministryIds: string[]
}

/** YYYY-MM-DD from the answers; null for a date that does not exist. */
export function registrationBirthday(reg: MemberRegistration): string | null {
  return isoDate(reg.birth_year, reg.birthday_month, reg.birthday_day)
}

/** The answered birthday, when it differs from the record. */
function birthdayToWrite(reg: MemberRegistration, current: string | null): string | null {
  const next = registrationBirthday(reg)
  return next && next !== current?.slice(0, 10) ? next : null
}

/** Ministries answered that the record does not have. */
function addedMinistries(reg: MemberRegistration, record: MemberSnapshot): string[] {
  return reg.ministry_ids.filter((id) => !record.ministryIds.includes(id))
}

/**
 * Answers that differ from the record. Only fields empty on the record start
 * ticked; mobile and email also need the full birthday to equal the record.
 */
export function fieldDiffs(
  reg: MemberRegistration,
  record: MemberSnapshot,
  names: NameLookups,
): RegistrationFieldDiff[] {
  const out: RegistrationFieldDiff[] = []
  const add = (field: RegistrationField, submitted: string, current: string, emptyOnRecord: boolean) =>
    out.push({ field, submitted, current, defaultTicked: emptyOnRecord })
  const name = (map: ReadonlyMap<string, string>, id: string) => map.get(id) ?? 'Unknown'
  const birthdayProven = Boolean(record.birthday) && record.birthday?.slice(0, 10) === registrationBirthday(reg)

  if (cleanPart(reg.phone) && normalizePhone(reg.phone) !== normalizePhone(record.phone)) {
    add('phone', reg.phone, record.phone ?? '', birthdayProven && !cleanPart(record.phone))
  }
  if (cleanPart(reg.email) && normalizeEmail(reg.email) !== normalizeEmail(record.email)) {
    add('email', reg.email, record.email ?? '', birthdayProven && !cleanPart(record.email))
  }
  const birthday = birthdayToWrite(reg, record.birthday)
  if (birthday) add('birthday', birthday, record.birthday ?? '', !record.birthday)
  if (reg.satellite_id && reg.satellite_id !== record.satellite_id) {
    add(
      'satellite',
      name(names.satellites, reg.satellite_id),
      record.satellite_id ? name(names.satellites, record.satellite_id) : '',
      !record.satellite_id,
    )
  }
  if (reg.cell_group_id && !record.circleIds.includes(reg.cell_group_id)) {
    add(
      'cellGroup',
      name(names.circles, reg.cell_group_id),
      record.circleIds.map((id) => name(names.circles, id)).join(', '),
      record.circleIds.length === 0,
    )
  }
  const typed = cleanPart(reg.discipler_name)
  if (typed) {
    const current = record.discipler_id ? name(names.members, record.discipler_id) : ''
    // The typed name is a hint: never ticked until a discipler record is picked.
    if (!current || nameMatchConfidence(typed, current) < 0.9) add('discipler', typed, current, false)
  }
  const ministries = addedMinistries(reg, record)
  if (ministries.length > 0) {
    add(
      'ministries',
      ministries.map((id) => name(names.ministries, id)).join(', '),
      record.ministryIds.map((id) => name(names.ministries, id)).join(', '),
      record.ministryIds.length === 0,
    )
  }
  const joinedYear = record.joined_date?.slice(0, 4) ?? ''
  if (reg.year_joined && String(reg.year_joined) !== joinedYear) {
    add('yearJoined', String(reg.year_joined), joinedYear, !joinedYear)
  }
  return out
}

/**
 * What a link writes: ticked fields that differ, nothing else. The discipler is
 * the record the admin picked, never the typed name.
 */
export function buildLinkPlan(
  reg: MemberRegistration,
  record: MemberSnapshot,
  ticked: readonly RegistrationField[],
  disciplerId: string | null,
): LinkPlan {
  const has = (field: RegistrationField) => ticked.includes(field)
  const patch: MemberPatch = {}

  if (has('phone') && cleanPart(reg.phone) && normalizePhone(reg.phone) !== normalizePhone(record.phone)) {
    patch.phone = reg.phone.trim()
  }
  const email = normalizeEmail(reg.email)
  if (has('email') && email && email !== normalizeEmail(record.email)) patch.email = email
  const birthday = birthdayToWrite(reg, record.birthday)
  if (has('birthday') && birthday) patch.birthday = birthday
  if (has('satellite') && reg.satellite_id && reg.satellite_id !== record.satellite_id) {
    patch.satellite_id = reg.satellite_id
  }
  if (has('discipler')) {
    if (!disciplerId) throw new Error(DISCIPLER_NOT_SELECTED)
    if (disciplerId === record.id) throw new Error(DISCIPLER_IS_SELF)
    if (disciplerId !== record.discipler_id) patch.discipler_id = disciplerId
  }
  if (has('yearJoined') && reg.year_joined && String(reg.year_joined) !== record.joined_date?.slice(0, 4)) {
    patch.joined_date = `${reg.year_joined}-01-01`
  }

  const circle = reg.cell_group_id
  return {
    patch,
    cellGroupId: has('cellGroup') && circle && !record.circleIds.includes(circle) ? circle : null,
    ministryIds: has('ministries') ? addedMinistries(reg, record) : [],
  }
}

/** The member fields for a New member decision. */
export function newMemberFields(reg: MemberRegistration, disciplerId: string | null) {
  const first_name = cleanPart(reg.first_name)
  const last_name = cleanPart(reg.last_name)
  return {
    name: composeName({ first_name, last_name }),
    first_name,
    last_name,
    email: normalizeEmail(reg.email),
    phone: cleanPart(reg.phone),
    birthday: registrationBirthday(reg),
    satellite_id: reg.satellite_id,
    discipler_id: disciplerId,
    joined_date: reg.year_joined ? `${reg.year_joined}-01-01` : null,
    // city is NOT NULL and not collected at registration.
    city: '',
  }
}

/** Top candidate records for a registration, best first. */
export function rankCandidates(
  reg: MemberRegistration,
  directory: readonly ClaimCandidateMember[],
  ctx: ClaimContext,
  satelliteNames: ReadonlyMap<string, string>,
): RegistrationCandidate[] {
  const name = composeName({ first_name: reg.first_name, last_name: reg.last_name })
  return directory
    .map((member) => {
      const submission = { name, email: reg.email, phone: reg.phone, birthday: registrationBirthday(reg) }
      return { member, ...scoreClaimCandidate(submission, member, ctx) }
    })
    .filter((c) => c.score >= CLAIM_SHOW_THRESHOLD)
    .sort((a, b) => b.score - a.score || a.member.name.localeCompare(b.member.name))
    .slice(0, CLAIM_MAX_CANDIDATES)
    .map(({ member, score, reasons }) => ({
      id: member.id,
      name: member.name,
      satellite_name: member.satellite_id ? satelliteNames.get(member.satellite_id) ?? null : null,
      score: Number(score.toFixed(3)),
      reasons,
      already_linked: ctx.linkedMemberIds.has(member.id),
    }))
}

export interface DisciplerCandidate {
  id: string
  name: string
  satellite_name: string | null
  score: number
}

const DISCIPLER_SHOW_SCORE = 0.5
const DISCIPLER_MAX_CANDIDATES = 3

/** Records whose name is close to the typed discipler name, best first. Admin side only. */
export function rankDisciplers(
  typed: string | null,
  directory: readonly ClaimCandidateMember[],
  satelliteNames: ReadonlyMap<string, string>,
): DisciplerCandidate[] {
  return directory
    .map((member) => ({ member, score: nameMatchConfidence(typed, member.name) }))
    .filter((c) => c.score >= DISCIPLER_SHOW_SCORE)
    .sort((a, b) => b.score - a.score || a.member.name.localeCompare(b.member.name))
    .slice(0, DISCIPLER_MAX_CANDIDATES)
    .map(({ member, score }) => ({
      id: member.id,
      name: member.name,
      satellite_name: member.satellite_id ? satelliteNames.get(member.satellite_id) ?? null : null,
      score: Number(score.toFixed(3)),
    }))
}

/** The only confident candidate, unless it is the record being linked. */
export function disciplerPrefill(
  candidates: readonly DisciplerCandidate[],
  memberId?: string,
): { id: string; name: string } | null {
  const strong = candidates.filter((c) => c.score >= AUTO_MATCH_CONFIDENCE)
  if (strong.length !== 1 || strong[0].id === memberId) return null
  return { id: strong[0].id, name: strong[0].name }
}

/** Fields ticked when the Link dialog opens. */
export function defaultTicks(diffs: readonly RegistrationFieldDiff[], hasDiscipler: boolean): RegistrationField[] {
  return diffs
    .filter((d) => d.defaultTicked || (d.field === 'discipler' && hasDiscipler && d.current === ''))
    .map((d) => d.field)
}

export interface DeviceCheckin {
  id: string
  session_id: string
  match_status: string
  raw_name: string | null
}

/**
 * Which check-ins of a phone move to the member: only rows under the
 * registrant's name. One per service: a service the member already has (or
 * gets from an earlier row) folds the row as a duplicate. Rows staff ignored
 * and rows of other names stay as they are.
 */
export function planAttendanceMoves(
  rows: readonly DeviceCheckin[],
  memberSessionIds: ReadonlySet<string>,
  registrant: Pick<MemberRegistration, 'first_name' | 'last_name'>,
): { link: string[]; duplicate: string[] } {
  const taken = new Set(memberSessionIds)
  const link: string[] = []
  const duplicate: string[] = []
  for (const row of checkInsOfRegistrant(rows, registrant.first_name, registrant.last_name)) {
    if (row.match_status === 'ignored') continue
    if (taken.has(row.session_id)) duplicate.push(row.id)
    else {
      taken.add(row.session_id)
      link.push(row.id)
    }
  }
  return { link, duplicate }
}

export function canSendLogin(
  reg: Pick<MemberRegistration, 'status' | 'matched_member_id'>,
  hasAccount: boolean,
): boolean {
  return reg.status === 'linked' && Boolean(reg.matched_member_id) && !hasAccount
}

/** A login email goes only to the address on the member record. */
export function loginSendError(
  addresses: readonly (string | null | undefined)[],
  recordEmail: string | null | undefined,
  phoneRemoved: boolean,
): string | null {
  if (phoneRemoved) return 'Phone removed. Review the registration first.'
  const record = normalizeEmail(recordEmail)
  const proven = record !== null && addresses.every((a) => normalizeEmail(a) === record)
  return proven ? null : 'Email address not on the record. Save it on the record first.'
}

/** The account linked to a member record, as far as a login email goes. */
export interface LoginAccount {
  role: string
  isActive: boolean
  signedIn: boolean
  createdAt: string | null
}

/** 'other' is an account a member login email is not sent to. */
export type LoginState =
  | { state: 'none' | 'active' | 'other' }
  | { state: 'sent'; sentAt: string | null }

export function loginState(account: LoginAccount | null, lastSentAt: string | null): LoginState {
  if (!account) return { state: 'none' }
  if (account.signedIn) return { state: 'active' }
  if (account.role !== 'member' || !account.isActive) return { state: 'other' }
  return { state: 'sent', sentAt: lastSentAt ?? account.createdAt }
}

/**
 * Member logins are off until the login site is decided (the member app will
 * sit on its own address). Registration, matching and approval work without it.
 */
export const MEMBER_LOGIN_ENABLED = false
export const MEMBER_LOGIN_DISABLED = 'Member login not open yet.'

// ============================================
// EXPORT
// ============================================

export const REGISTRATION_EXPORT_HEADERS = [
  'First name',
  'Last name',
  'Email',
  'Mobile',
  'Status',
  'Linked by',
  'Member record',
  'Satellite',
  'Quest Circle',
  'Registered',
] as const

export interface RegistrationExportSource {
  first_name: string
  last_name: string
  email: string
  phone: string
  status: 'pending' | 'linked' | 'rejected'
  auto_linked: boolean
  matched_member_id: string | null
  satellite_id: string | null
  cell_group_id: string | null
  created_at: string
}

export interface RegistrationExportNames {
  members: ReadonlyMap<string, string>
  satellites: ReadonlyMap<string, string>
  circles: ReadonlyMap<string, string>
}

const EXPORT_STATUS: Record<RegistrationExportSource['status'], string> = {
  pending: 'Under review',
  linked: 'Linked',
  rejected: 'Rejected',
}

/** Manila calendar date of a timestamp, as YYYY-MM-DD. */
function manilaDate(timestamp: string): string {
  const time = new Date(timestamp).getTime()
  return Number.isNaN(time) ? '' : new Date(time + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

/** One sheet row per registration, in the order of REGISTRATION_EXPORT_HEADERS. */
export function registrationExportRows(
  registrations: readonly RegistrationExportSource[],
  names: RegistrationExportNames,
): string[][] {
  return registrations.map((reg) => [
    reg.first_name,
    reg.last_name,
    reg.email,
    reg.phone,
    EXPORT_STATUS[reg.status],
    reg.status !== 'linked' ? '' : reg.auto_linked ? 'Automatic' : 'Admin',
    names.members.get(reg.matched_member_id ?? '') ?? '',
    names.satellites.get(reg.satellite_id ?? '') ?? '',
    names.circles.get(reg.cell_group_id ?? '') ?? '',
    manilaDate(reg.created_at),
  ])
}
