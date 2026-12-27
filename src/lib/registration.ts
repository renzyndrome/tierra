// Rules for member self-registration at check-in. Pure, so each is unit-testable.

import { z } from 'zod'
import { CLAIM_SHOW_THRESHOLD, scoreClaimCandidate, type ClaimCandidateMember } from './memberClaim'
import { AUTO_MATCH_CONFIDENCE, nameMatchConfidence, normalizeEmail, normalizeName, normalizePhone } from './nameMatch'
import { cleanPart } from './nameParts'
import type { RegistrationStatus } from './registrationTypes'
import { churchToday } from './sessionSchedule'

export const REGISTRATIONS_PER_DAY = 3
export const AUTO_LINK_ATTEMPTS_PER_DAY = 3
export const SESSION_REGISTRATIONS_PER_DAY = 150
export const PHONE_ALREADY_LINKED = 'Phone already linked. Reload the list.'

/** What a phone is to the server, as the check-in page sees it. */
export type PhoneState = 'new' | 'pending' | 'linked' | 'revoked' | 'unavailable'

const EARLIEST_YEAR = 1900

const blankToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v)

const wholeNumber = (min: number, max: number, message: string) =>
  z.preprocess(blankToUndefined, z.coerce.number({ message }).int(message).min(min, message).max(max, message))

const optionalYear = (message: string) =>
  z.preprocess(
    blankToUndefined,
    z.coerce
      .number({ message })
      .int(message)
      .min(EARLIEST_YEAR, message)
      .refine((y) => y <= new Date().getFullYear(), message)
      .optional(),
  ).transform((v) => v ?? null)

// Exactly four digits, so "90" or "1.99e3" never passes as a year.
const birthYear = z.preprocess(
  (v) => (blankToUndefined(v) === undefined ? undefined : /^\d{4}$/.test(String(v).trim()) ? Number(v) : NaN),
  z
    .number({ error: (issue) => (issue.input === undefined ? 'Birth year required.' : 'Birth year invalid.') })
    .min(EARLIEST_YEAR, 'Birth year invalid.')
    .refine((y) => y <= Number(churchToday().slice(0, 4)), 'Birth year invalid.'),
)

const pad = (n: number) => String(n).padStart(2, '0')

/** YYYY-MM-DD, or null for a date that does not exist. */
export function isoDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return `${year}-${pad(month)}-${pad(day)}`
}

const requiredName = (message: string) => z.string({ message }).trim().min(1, message).max(60, message)

export const registrationSchema = z
  .object({
    firstName: requiredName('First name required.'),
    lastName: requiredName('Last name required.'),
    birthdayMonth: wholeNumber(1, 12, 'Birth month required.'),
    birthdayDay: wholeNumber(1, 31, 'Birth day required.'),
    birthYear,
    phone: z
      .string({ message: 'Mobile number required.' })
      .trim()
      .max(20, 'Mobile number invalid.')
      .refine((v) => /^\+?[\d\s()-]+$/.test(v) && v.replace(/\D/g, '').length >= 10, 'Mobile number invalid.'),
    email: z.string({ message: 'Email address required.' }).trim().max(254, 'Email address invalid.').pipe(
      z.email('Email address invalid.'),
    ),
    satelliteId: z.string({ message: 'Satellite required.' }).uuid('Satellite required.'),
    cellGroupId: z
      .preprocess(blankToUndefined, z.string().uuid('Quest Circle invalid.').nullish())
      .transform((v) => v ?? null),
    disciplerName: z
      .string()
      .trim()
      .max(100, 'Discipler name too long.')
      .nullish()
      .transform((v) => v || null),
    ministryIds: z.array(z.string().uuid()).max(30).default([]),
    yearJoined: optionalYear('Year joined invalid.'),
  })
  .superRefine((v, ctx) => {
    const birthday = isoDate(v.birthYear, v.birthdayMonth, v.birthdayDay)
    if (!birthday) {
      ctx.addIssue({ code: 'custom', path: ['birthdayDay'], message: 'Birth day invalid.' })
    } else if (birthday > churchToday()) {
      ctx.addIssue({ code: 'custom', path: ['birthdayDay'], message: 'Birthday in the future.' })
    }
  })

/** Days in the chosen month. An unchosen month or year allows the longest case. */
export function daysInMonth(year: string, month: string): number {
  return month ? new Date(Date.UTC(Number(year) || 2000, Number(month), 0)).getUTCDate() : 31
}

/** The form's steps and their fields, in screen order. */
export const REGISTRATION_STEPS = [
  { title: 'Name and birthday', fields: ['firstName', 'lastName', 'birthdayMonth', 'birthdayDay', 'birthYear'] },
  { title: 'Contact', fields: ['phone', 'email'] },
  { title: 'Church', fields: ['satelliteId', 'cellGroupId', 'disciplerName', 'ministryIds', 'yearJoined'] },
] as const

// A number typed with another country code keeps the schema rule only.
const isForeign = (phone: string) => phone.startsWith('+') && !phone.startsWith('+63')

/** Error per field for one step of the form, in screen order. Empty when the step passes. */
export function registrationStepErrors(
  step: number,
  form: Record<string, unknown> & { birthYear: string; birthdayMonth: string; birthdayDay: string; phone: string },
): Record<string, string> {
  const issues = registrationSchema.safeParse(form).error?.issues ?? []
  const found = new Map<string, string>()
  for (const issue of issues) {
    const name = String(issue.path[0])
    if (!found.has(name)) found.set(name, issue.message)
  }
  // The schema checks the whole date only once every other field passes.
  const { birthYear, birthdayMonth, birthdayDay } = form
  if (birthYear && birthdayMonth && birthdayDay && !found.has('birthdayDay')) {
    const birthday = isoDate(Number(birthYear), Number(birthdayMonth), Number(birthdayDay))
    if (!birthday) found.set('birthdayDay', 'Birth day invalid.')
    else if (birthday > churchToday()) found.set('birthdayDay', 'Birthday in the future.')
  }
  const phone = form.phone.trim()
  if (!phone) found.set('phone', 'Mobile number required.')
  else if (!isForeign(phone) && !/^639\d{9}$/.test(normalizePhone(phone) ?? '')) {
    found.set('phone', 'Mobile number invalid.')
  }
  if (!String(form.email ?? '').trim()) found.set('email', 'Email address required.')
  return Object.fromEntries(
    REGISTRATION_STEPS[step].fields.flatMap((name) => {
      const message = found.get(name)
      return message ? [[name, message]] : []
    }),
  )
}

export type RegistrationInput = z.input<typeof registrationSchema>
export type Registration = z.output<typeof registrationSchema>

export interface RegistrationMember extends ClaimCandidateMember {
  first_name?: string | null
  last_name?: string | null
  is_archived: boolean | null
}

const fullName = (r: Pick<Registration, 'firstName' | 'lastName'>) => `${r.firstName} ${r.lastName}`

const birthdayOf = (r: Registration) => isoDate(r.birthYear, r.birthdayMonth, r.birthdayDay)

type TypedName = Pick<Registration, 'firstName' | 'lastName'>
type RecordName = Pick<RegistrationMember, 'name' | 'first_name' | 'last_name'>

// Every typed word must be on the record, so added names never pass.
function partMatches(typed: string, actual: string | null): boolean {
  const words = new Set(normalizeName(actual).split(' '))
  return (
    nameMatchConfidence(typed, actual) >= AUTO_MATCH_CONFIDENCE &&
    normalizeName(typed).split(' ').every((w) => words.has(w))
  )
}

/** First and last name each match the record on their own. */
export function namesMatch(typed: TypedName, member: RecordName): boolean {
  const first = cleanPart(member.first_name)
  const last = cleanPart(member.last_name)
  if (first && last) return partMatches(typed.firstName, first) && partMatches(typed.lastName, last)
  return wholeNameMatches(typed, member.name)
}

/**
 * For a record with no saved name parts: a guessed split is not reliable, so
 * the whole name is compared. Every typed word must be on the record, and the
 * typed name must start and end like the record. A surname alone never passes.
 */
function wholeNameMatches(typed: TypedName, recordName: string): boolean {
  const record = normalizeName(recordName).split(' ').filter(Boolean)
  const firstWords = normalizeName(typed.firstName).split(' ').filter(Boolean)
  const lastWords = normalizeName(typed.lastName).split(' ').filter(Boolean)
  if (record.length < 2 || firstWords.length === 0 || lastWords.length === 0) return false
  const onRecord = new Set(record)
  return (
    [...firstWords, ...lastWords].every((w) => onRecord.has(w)) &&
    firstWords[0] === record[0] &&
    lastWords[lastWords.length - 1] === record[record.length - 1] &&
    nameMatchConfidence(`${typed.firstName} ${typed.lastName}`, recordName) >= AUTO_MATCH_CONFIDENCE
  )
}

/** Name and full birthday equal, plus a contact when the record has one. */
export function passesAutoLink(r: Registration, member: RegistrationMember): boolean {
  if (!namesMatch(r, member)) return false
  if (member.birthday?.slice(0, 10) !== birthdayOf(r)) return false
  if (!cleanPart(member.phone) && !cleanPart(member.email)) return true
  const phone = normalizePhone(r.phone)
  const email = normalizeEmail(r.email)
  return (
    (phone !== null && normalizePhone(member.phone) === phone) ||
    (email !== null && normalizeEmail(member.email) === email)
  )
}

/**
 * Whether a passing record still goes to review: it has an account or another
 * phone, or too many recent forms carried its name (any phone).
 */
export function autoLinkHeld(args: {
  match: RecordName
  hasAccount: boolean
  otherDevices: number
  recentNames: readonly TypedName[]
}): boolean {
  const attempts = args.recentNames.filter((n) => namesMatch(n, args.match)).length
  return args.hasAccount || args.otherDevices > 0 || attempts >= AUTO_LINK_ATTEMPTS_PER_DAY
}

/** Why a service takes no further registration today, or null. */
export function registrationSessionError(today: number): string | null {
  return today >= SESSION_REGISTRATIONS_PER_DAY ? 'Registration closed for this service. Retry later.' : null
}

/** The check-ins of a shared phone that carry the registrant's name. */
export function checkInsOfRegistrant<T extends { raw_name: string | null }>(
  rows: readonly T[],
  firstName: string,
  lastName: string,
): T[] {
  const name = `${firstName} ${lastName}`
  return rows.filter((row) => nameMatchConfidence(row.raw_name, name) >= AUTO_MATCH_CONFIDENCE)
}

/** PostgREST or() filter: the phone is unlinked or already on this member. */
export const phoneLinkFilter = (memberId: string) => `member_id.is.null,member_id.eq.${memberId}`

/** The only record that passes, when it is not archived. */
export function pickAutoLink<M extends RegistrationMember>(r: Registration, members: readonly M[]): M | null {
  const passing = members.filter((m) => passesAutoLink(r, m))
  return passing.length === 1 && !passing[0].is_archived ? passing[0] : null
}

/** Best claim score among un-archived records, null when none is worth showing. */
export function topRegistrationScore(
  r: Registration,
  members: readonly RegistrationMember[],
  trigramSim?: ReadonlyMap<string, number>,
): number | null {
  const ctx = { groupMemberIds: new Set<string>(), linkedMemberIds: new Set<string>(), trigramSim }
  const scores = members
    .filter((m) => !m.is_archived)
    .map((m) => {
      const submission = { name: fullName(r), email: r.email, phone: r.phone, birthday: birthdayOf(r) }
      return scoreClaimCandidate(submission, m, ctx).score
    })
    .filter((score) => score >= CLAIM_SHOW_THRESHOLD)
  return scores.length > 0 ? Math.max(...scores) : null
}

/** Why a phone may not submit another registration, or null. */
export function registrationLimitError(
  earlier: readonly { status: RegistrationStatus; created_at: string }[],
  now: Date = new Date(),
): string | null {
  if (earlier.some((r) => r.status === 'pending')) return 'Registration under review.'
  const since = now.getTime() - 24 * 60 * 60_000
  const today = earlier.filter((r) => Date.parse(r.created_at) > since)
  return today.length >= REGISTRATIONS_PER_DAY ? 'Daily limit reached. Retry tomorrow.' : null
}

/** The first-timer columns of a typed QR check-in. */
export function checkInAnswers(firstTimer: boolean | undefined, invitedBy: string | null | undefined) {
  const ticked = firstTimer === true
  return { is_first_timer: ticked, invited_by: ticked ? invitedBy?.trim() || null : null }
}

export function showSetupCard(phone: PhoneState, firstTimer: boolean): boolean {
  return phone === 'new' && !firstTimer
}

export function firstNameOf(member: { first_name: string | null; name: string }): string {
  return member.first_name?.trim() || member.name.trim().split(/\s+/)[0]
}
