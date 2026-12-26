// Pure rules for reviewing member self-registrations (/admin/claims,
// Registrations tab). No database access, so every rule is unit-testable.

import {
  CLAIM_MAX_CANDIDATES,
  CLAIM_SHOW_THRESHOLD,
  scoreClaimCandidate,
  type ClaimCandidateMember,
  type ClaimContext,
} from './memberClaim'
import { nameMatchConfidence, normalizeEmail, normalizePhone } from './nameMatch'
import { cleanPart, composeName } from './nameParts'
import type { MemberRegistration, RegistrationCandidate } from './registrationTypes'

export const REGISTRATION_ALREADY_RESOLVED = 'Registration already resolved. Reload the list.'
export const ACCOUNT_EXISTS = 'Account exists for this email address.'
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

const pad = (n: number) => String(n).padStart(2, '0')

function validDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return `${year}-${pad(month)}-${pad(day)}`
}

/** YYYY-MM-DD from the answers; null without a year or for a date that does not exist. */
export function registrationBirthday(reg: MemberRegistration): string | null {
  return reg.birth_year ? validDate(reg.birth_year, reg.birthday_month, reg.birthday_day) : null
}

/** The birthday to write: the answered year, else the year already on the record. */
function birthdayToWrite(reg: MemberRegistration, current: string | null): string | null {
  const year = reg.birth_year ?? (current ? Number(current.slice(0, 4)) : null)
  if (!year) return null
  const next = validDate(year, reg.birthday_month, reg.birthday_day)
  return next && next !== current?.slice(0, 10) ? next : null
}

/** Ministries answered that the record does not have. */
function addedMinistries(reg: MemberRegistration, record: MemberSnapshot): string[] {
  return reg.ministry_ids.filter((id) => !record.ministryIds.includes(id))
}

/** Answers that differ from the record. Only fields empty on the record start ticked. */
export function fieldDiffs(
  reg: MemberRegistration,
  record: MemberSnapshot,
  names: NameLookups,
): RegistrationFieldDiff[] {
  const out: RegistrationFieldDiff[] = []
  const add = (field: RegistrationField, submitted: string, current: string, emptyOnRecord: boolean) =>
    out.push({ field, submitted, current, defaultTicked: emptyOnRecord })
  const name = (map: ReadonlyMap<string, string>, id: string) => map.get(id) ?? 'Unknown'

  if (cleanPart(reg.phone) && normalizePhone(reg.phone) !== normalizePhone(record.phone)) {
    add('phone', reg.phone, record.phone ?? '', !cleanPart(record.phone))
  }
  if (cleanPart(reg.email) && normalizeEmail(reg.email) !== normalizeEmail(record.email)) {
    add('email', reg.email, record.email ?? '', !cleanPart(record.email))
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
      // Without a year, month and day alone count as the same birthday.
      const birthday = reg.birth_year
        ? registrationBirthday(reg)
        : member.birthday && sameDay(reg, member.birthday)
      const submission = {
        name,
        email: reg.email,
        phone: reg.phone,
        birthday,
      }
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

/** The record's birthday when month and day match the answers, else null. */
function sameDay(reg: MemberRegistration, birthday: string): string | null {
  return birthday.slice(5, 10) === `${pad(reg.birthday_month)}-${pad(reg.birthday_day)}` ? birthday : null
}

export interface DeviceCheckin {
  id: string
  session_id: string
  match_status: string
}

/**
 * Which check-ins of a phone move to the member. One per service: a service the
 * member already has (or gets from an earlier row) folds the row as a
 * duplicate. Rows staff ignored stay as they are.
 */
export function planAttendanceMoves(
  rows: readonly DeviceCheckin[],
  memberSessionIds: ReadonlySet<string>,
): { link: string[]; duplicate: string[] } {
  const taken = new Set(memberSessionIds)
  const link: string[] = []
  const duplicate: string[] = []
  for (const row of rows) {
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
