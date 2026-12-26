// Attendance reporting helpers: group unmatched check-in names for church-wide
// review, learn informal names from links staff already made, and build the
// spreadsheet sheets for an attendance export. Pure and dependency-free so the
// rules are unit-testable without Supabase.

import {
  normalizeName,
  nameMatchConfidence,
  findEmailMatches,
  findInitialsMatches,
  searchDirectoryByName,
  AUTO_MATCH_CONFIDENCE,
  type NamedRecord,
} from './nameMatch'
import { buildMemberSuggestions, type DirectoryPerson } from './attendanceResolve'
import { CHURCH_TIME_ZONE } from './sessionSchedule'
import type { MatchStatus, CheckinMethod } from './types'

// ============================================
// LEARNED NAMES
// ============================================

// A typed name auto-links at check-in once staff linked that same name to one
// member this many times (and never to another member).
export const LEARNED_NAME_MIN_LINKS = 2

export interface NameLinkRow {
  raw_name: string | null
  member_id: string | null
}

/**
 * Members a typed name was linked to by staff before, with the number of
 * links each. Names compare after normalization ("SJ", "sj." are the same).
 */
export function learnedNameLinks(typed: string | null | undefined, history: readonly NameLinkRow[]): Map<string, number> {
  const key = normalizeName(typed)
  const counts = new Map<string, number>()
  if (!key) return counts
  for (const row of history) {
    if (!row.member_id || normalizeName(row.raw_name) !== key) continue
    counts.set(row.member_id, (counts.get(row.member_id) ?? 0) + 1)
  }
  return counts
}

/**
 * The member a typed name stands for, learned from staff links: exactly one
 * member, linked at least `minLinks` times. Null when the name was linked to
 * several members (ambiguous) or too few times.
 */
export function learnedNameMember(
  typed: string | null | undefined,
  history: readonly NameLinkRow[],
  minLinks: number = LEARNED_NAME_MIN_LINKS,
): string | null {
  const counts = learnedNameLinks(typed, history)
  if (counts.size !== 1) return null
  const [[memberId, count]] = [...counts.entries()]
  return count >= minLinks ? memberId : null
}

/**
 * Whether a learned name may link by itself at check-in. It may not when any
 * other member also fits the typed name: a confident name match (the review
 * queue decides between them), a name containing the typed words ("John"), or
 * matching initials ("SJ"). Then a different person may have typed it.
 */
export function learnedNameIsUnambiguous<T extends NamedRecord>(
  typed: string,
  memberId: string,
  directory: readonly T[],
): boolean {
  const others = directory.filter((m) => m.id !== memberId)
  return (
    !others.some((m) => nameMatchConfidence(typed, m.name) >= AUTO_MATCH_CONFIDENCE) &&
    searchDirectoryByName(typed, others, 1).length === 0 &&
    findInitialsMatches(typed, others, 1).length === 0
  )
}

/**
 * Key that groups spellings of one typed name. Names with no Latin letters or
 * digits normalize to nothing, so they fall back to the trimmed lowercase text.
 */
export function typedNameKey(raw: string | null | undefined): string {
  return normalizeName(raw) || (raw ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
}

// ============================================
// NAME GROUPS (church-wide review of unmatched names)
// ============================================

export interface PendingNameRow {
  id: string
  session_id: string
  raw_name: string | null
  raw_email: string | null
  session_date: string
  service_name: string
}

export interface NameGroup {
  key: string
  // The spelling typed most often (ties: the first seen).
  displayName: string
  spellings: string[]
  recordIds: string[]
  count: number
  firstDate: string
  lastDate: string
  emails: string[]
  services: string[]
  // Services where this name was typed more than once: possibly different
  // people sharing an informal name.
  repeatedSessions: number
}

function mostCommon(values: readonly string[]): string {
  const counts = new Map<string, number>()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  let best = values[0] ?? ''
  for (const [v, n] of counts) if (n > (counts.get(best) ?? 0)) best = v
  return best
}

/**
 * Group unmatched check-ins by normalized typed name, so one decision links
 * every check-in of "SJ". Most frequent names first, then alphabetical. Rows
 * with no usable name are left out.
 */
export function groupPendingNames(rows: readonly PendingNameRow[]): NameGroup[] {
  const byKey = new Map<string, PendingNameRow[]>()
  for (const row of rows) {
    const key = typedNameKey(row.raw_name)
    if (!key) continue
    byKey.set(key, [...(byKey.get(key) ?? []), row])
  }
  return [...byKey.entries()]
    .map(([key, group]) => {
      const spellings = group.map((r) => (r.raw_name ?? '').trim().replace(/\s+/g, ' '))
      const dates = group.map((r) => r.session_date).sort()
      const perSession = new Map<string, number>()
      for (const r of group) perSession.set(r.session_id, (perSession.get(r.session_id) ?? 0) + 1)
      return {
        key,
        displayName: mostCommon(spellings),
        spellings: [...new Set(spellings)],
        recordIds: group.map((r) => r.id),
        count: group.length,
        firstDate: dates[0] ?? '',
        lastDate: dates[dates.length - 1] ?? '',
        emails: [...new Set(group.flatMap((r) => (r.raw_email ? [r.raw_email.toLowerCase()] : [])))],
        services: [...new Set(group.map((r) => r.service_name))],
        repeatedSessions: [...perSession.values()].filter((n) => n > 1).length,
      }
    })
    .sort((a, b) => b.count - a.count || a.displayName.localeCompare(b.displayName))
}

export type NameSuggestionReason = 'linked_before' | 'email' | 'phone' | 'initials' | 'surname' | 'similar' | 'contains'

export interface NameSuggestion<T> {
  person: T
  reasons: NameSuggestionReason[]
  score: number
}

// Lower ranks first: a link staff made before, then exact contact, then names.
const NAME_REASON_RANK: Record<NameSuggestionReason, number> = {
  linked_before: 0,
  email: 1,
  phone: 1,
  initials: 2,
  surname: 2,
  similar: 2,
  contains: 2,
}

/**
 * Members to suggest for one group of unmatched check-ins: members this name
 * was linked to before, owners of an email typed with it, then initials,
 * surname, look-alike and "name contains the typed words" matches.
 */
export function suggestMembersForName<T extends DirectoryPerson & { email?: string | null }>(
  group: Pick<NameGroup, 'displayName' | 'emails'>,
  directory: readonly T[],
  history: readonly NameLinkRow[],
  fuzzy: readonly { id: string; sim: number }[],
  limit: number = 6,
): NameSuggestion<T>[] {
  const byId = new Map(directory.map((m) => [m.id, m]))
  const found = new Map<string, NameSuggestion<T>>()
  const add = (person: T | undefined, reason: NameSuggestionReason, score = 0) => {
    if (!person) return
    const prev = found.get(person.id)
    found.set(person.id, {
      person,
      reasons: prev?.reasons.includes(reason) ? prev.reasons : [...(prev?.reasons ?? []), reason],
      score: Math.max(score, nameMatchConfidence(group.displayName, person.name), prev?.score ?? 0),
    })
  }
  for (const [memberId] of learnedNameLinks(group.displayName, history)) add(byId.get(memberId), 'linked_before', 1)
  for (const email of group.emails) for (const m of findEmailMatches(email, directory)) add(m, 'email')
  for (const s of buildMemberSuggestions(group.displayName, directory, fuzzy, new Set(), limit)) {
    for (const reason of s.reasons) add(s.person, reason, s.score)
  }
  for (const m of searchDirectoryByName(group.displayName, directory, limit)) add(m, 'contains')

  const rank = (s: NameSuggestion<T>) => Math.min(...s.reasons.map((r) => NAME_REASON_RANK[r]))
  return [...found.values()]
    .sort((a, b) => rank(a) - rank(b) || b.score - a.score || a.person.name.localeCompare(b.person.name))
    .slice(0, limit)
}

// ============================================
// SPREADSHEET EXPORT
// ============================================

export interface ExportSession {
  id: string
  session_date: string
  service_name: string
  satellite_name: string | null
  title: string | null
}

export interface ExportRecord {
  id: string
  session_id: string
  member_id: string | null
  // The name on the member record, when linked.
  member_name: string | null
  member_satellite: string | null
  raw_name: string | null
  match_status: MatchStatus
  checkin_method: CheckinMethod
  // Staff recorded this person as a first-time visitor at the booth.
  is_first_timer: boolean
  invited_by: string | null
  checked_in_at: string
}

export interface AttendanceExportData {
  from: string | null
  to: string | null
  sessions: ExportSession[]
  records: ExportRecord[]
}

export type SheetCell = string | number

// How a sheet is styled in the Excel file. Row and column numbers start at 0.
export interface SheetLayout {
  titleRows?: number[]
  sectionRows?: number[]
  headerRows?: number[]
  freezeRows?: number
  freezeColumns?: number
  filterRow?: number
  centerFromColumn?: number
  merges?: { row: number; from: number; to: number }[]
  totalRow?: boolean
}

export interface ReportSheet {
  name: string
  rows: SheetCell[][]
  layout?: SheetLayout
}

const TABLE_LAYOUT: SheetLayout = { headerRows: [0], freezeRows: 1, filterRow: 0 }

// '2026-10' to 'Oct 2026'.
function monthLabel(month: string): string {
  return `${MONTH_LABELS[Number(month.slice(5, 7)) - 1] ?? ''} ${month.slice(0, 4)}`
}

const STATUS_LABELS: Record<MatchStatus, string> = {
  auto_matched: 'Matched',
  confirmed: 'Matched by staff',
  new_member: 'New member',
  pending: 'Not in records',
  ignored: 'Ignored',
}

const METHOD_LABELS: Record<CheckinMethod, string> = {
  qr_self: 'QR (signed in)',
  qr_guest: 'QR',
  manual: 'Staff',
}

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// Cell mark for "attended" on the per-service attendance sheets.
const ATTENDED_MARK = '✓'

// Excel sheet names: at most 31 characters, none of : \ / ? * [ ], and unique
// within the file. A taken name gets " 2", " 3" and so on.
function uniqueSheetName(label: string, used: Set<string>): string {
  const clean = label.replace(/[:\\/?*[\]]/g, ' ').replace(/\s+/g, ' ').trim() || 'Service'
  let name = clean.slice(0, 31)
  for (let n = 2; used.has(name); n++) {
    const suffix = ` ${n}`
    name = clean.slice(0, 31 - suffix.length) + suffix
  }
  used.add(name)
  return name
}

// One person across the export: a member, or an unmatched typed name.
function personKey(r: Pick<ExportRecord, 'member_id' | 'raw_name'>): string {
  return r.member_id ? `m:${r.member_id}` : `n:${typedNameKey(r.raw_name)}`
}

function churchTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: CHURCH_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d)
}

function average(total: number, count: number): number {
  return count === 0 ? 0 : Math.round((total / count) * 10) / 10
}

interface PersonRow {
  key: string
  name: string
  inRecords: boolean
  satellite: string
  sessionIds: Set<string>
  checkins: number
}

/**
 * Sheets for the attendance export: Summary, Services, People, one attendance
 * sheet per service type (people by service date) and Check-ins. A person counts once per
 * service, so a name typed twice at one service is one attendance.
 */
export function buildAttendanceSheets(data: AttendanceExportData): ReportSheet[] {
  const sessions = [...data.sessions].sort(
    (a, b) => a.session_date.localeCompare(b.session_date) || a.service_name.localeCompare(b.service_name),
  )
  const sessionById = new Map(sessions.map((s) => [s.id, s]))
  const records = data.records.filter((r) => sessionById.has(r.session_id) && r.match_status !== 'ignored')

  // People, and who attended each service.
  const people = new Map<string, PersonRow>()
  const typedSpellings = new Map<string, string[]>()
  const attendees = new Map<string, Set<string>>()
  const firstTimers = new Map<string, Set<string>>()
  for (const r of records) {
    const key = personKey(r)
    if (key === 'n:') continue
    const person =
      people.get(key) ??
      ({
        key,
        name: r.member_name ?? '',
        inRecords: r.member_id !== null,
        satellite: r.member_satellite ?? '',
        sessionIds: new Set<string>(),
        checkins: 0,
      } satisfies PersonRow)
    person.sessionIds.add(r.session_id)
    people.set(key, { ...person, checkins: person.checkins + 1 })
    if (!r.member_id) {
      typedSpellings.set(key, [...(typedSpellings.get(key) ?? []), (r.raw_name ?? '').trim().replace(/\s+/g, ' ')])
    }
    attendees.set(r.session_id, (attendees.get(r.session_id) ?? new Set<string>()).add(key))
    if (r.is_first_timer) firstTimers.set(r.session_id, (firstTimers.get(r.session_id) ?? new Set<string>()).add(key))
  }
  const peopleRows = [...people.values()]
    .map((p) => (p.inRecords ? p : { ...p, name: mostCommon(typedSpellings.get(p.key) ?? []) }))
    .sort((a, b) => b.sessionIds.size - a.sessionIds.size || a.name.localeCompare(b.name))

  // A service with no counted check-in (a test or an unused session) is left
  // out, so it does not pull the averages down.
  const heldSessions = sessions.filter((s) => (attendees.get(s.id)?.size ?? 0) > 0)
  const sessionStats = heldSessions.map((s) => {
    const keys = [...(attendees.get(s.id) ?? [])]
    const inRecords = keys.filter((k) => k.startsWith('m:')).length
    return {
      session: s,
      total: keys.length,
      inRecords,
      notInRecords: keys.length - inRecords,
      firstTimers: firstTimers.get(s.id)?.size ?? 0,
    }
  })
  const totalAttendance = sessionStats.reduce((sum, s) => sum + s.total, 0)
  const serviceNames = [...new Set(heldSessions.map((s) => s.service_name))]

  const groupStats = (keyOf: (s: ExportSession) => string): SheetCell[][] => {
    const groups = new Map<string, { held: number; total: number }>()
    for (const st of sessionStats) {
      const g = groups.get(keyOf(st.session)) ?? { held: 0, total: 0 }
      groups.set(keyOf(st.session), { held: g.held + 1, total: g.total + st.total })
    }
    return [...groups.entries()].map(([label, g]) => [label, g.held, g.total, average(g.total, g.held)])
  }

  const firstTimerPeople = new Set([...firstTimers.values()].flatMap((set) => [...set]))
  const summary: SheetCell[][] = [
    ['Attendance report'],
    ['Period', `${data.from ?? 'Start'} to ${data.to ?? 'Latest'}`],
    [],
    ['Services held', heldSessions.length],
    ['Total attendance', totalAttendance],
    ['Average per service', average(totalAttendance, heldSessions.length)],
    ['People in records', peopleRows.filter((p) => p.inRecords).length],
    ['Names not in records', peopleRows.filter((p) => !p.inRecords).length],
    ['First-timers (recorded by staff)', firstTimerPeople.size],
    [],
    ['By service'],
    ['Service', 'Services held', 'Total attendance', 'Average per service'],
    ...groupStats((s) => s.service_name),
    [],
    ['By month'],
    ['Month', 'Services held', 'Total attendance', 'Average per service'],
    ...groupStats((s) => monthLabel(s.session_date)),
  ]

  const sectionRows = [summary.indexOf(summary.find((r) => r[0] === 'By service')!), summary.indexOf(summary.find((r) => r[0] === 'By month')!)]
  const summaryLayout: SheetLayout = {
    titleRows: [0],
    sectionRows,
    headerRows: sectionRows.map((r) => r + 1),
  }

  const services: SheetCell[][] = [
    ['Date', 'Service', 'Satellite', 'Title', 'Attendance', 'In records', 'Not in records', 'First-timers'],
    ...sessionStats.map((st) => [
      st.session.session_date,
      st.session.service_name,
      st.session.satellite_name ?? '',
      st.session.title ?? '',
      st.total,
      st.inRecords,
      st.notInRecords,
      st.firstTimers,
    ]),
  ]

  const peopleSheet: SheetCell[][] = [
    // "Check-ins" above "Services attended" means a name typed more than once at
    // one service: a repeat scan, or different people sharing an informal name.
    ['Name', 'In records', 'Satellite', 'Services attended', 'Check-ins', ...serviceNames, 'First date', 'Last date'],
    ...peopleRows.map((p) => {
      const attended = heldSessions.filter((s) => p.sessionIds.has(s.id))
      return [
        p.name,
        p.inRecords ? 'Yes' : 'No',
        p.satellite,
        attended.length,
        p.checkins,
        ...serviceNames.map((name) => attended.filter((s) => s.service_name === name).length),
        attended[0]?.session_date ?? '',
        attended[attended.length - 1]?.session_date ?? '',
      ]
    }),
  ]

  // One attendance sheet per service type, so the columns are only dates:
  // a month row ("Oct", shown once per month) above a day row (4, 11, 18).
  // Only people who attended that service are listed, by name.
  const usedNames = new Set(['Summary', 'Services', 'People', 'Check-ins'])
  const attendanceSheets: ReportSheet[] = serviceNames.map((serviceName) => {
    const dates = heldSessions.filter((s) => s.service_name === serviceName)
    const months = dates.map((s) => MONTH_LABELS[Number(s.session_date.slice(5, 7)) - 1] ?? '')
    const rows = peopleRows
      .map((p) => ({ p, marks: dates.map((s): SheetCell => (p.sessionIds.has(s.id) ? ATTENDED_MARK : '')) }))
      .filter(({ marks }) => marks.some((m) => m !== ''))
      .sort((a, b) => a.p.name.localeCompare(b.p.name))
    // Month cells to merge: one run of columns for each month.
    const merges = months
      .map((m, i) => ({ m, i }))
      .filter(({ m, i }) => i === 0 || months[i - 1] !== m)
      .map(({ m, i }) => {
        const next = months.findIndex((other, j) => j > i && other !== m)
        return { row: 0, from: i + 2, to: (next === -1 ? months.length : next) + 1 }
      })
      .filter((merge) => merge.to > merge.from)
    const perDate = dates.map((s): SheetCell => attendees.get(s.id)?.size ?? 0)
    return {
      name: uniqueSheetName(serviceName, usedNames),
      rows: [
        ['', '', ...months.map((m, i) => (i > 0 && months[i - 1] === m ? '' : m)), ''],
        ['Name', 'In records', ...dates.map((s): SheetCell => Number(s.session_date.slice(8, 10))), 'Total'],
        ...rows.map(({ p, marks }) => [
          p.name,
          p.inRecords ? 'Yes' : 'No',
          ...marks,
          marks.filter((m) => m !== '').length,
        ]),
        ['Attendance', '', ...perDate, perDate.reduce<number>((sum, n) => sum + Number(n), 0)],
      ],
      layout: { headerRows: [0, 1], freezeRows: 2, freezeColumns: 1, centerFromColumn: 1, merges, totalRow: true },
    }
  })

  const checkins: SheetCell[][] = [
    ['Date', 'Service', 'Satellite', 'Name in records', 'Name typed', 'Status', 'Check-in by', 'First-timer', 'Invited by', 'Time'],
    ...[...records]
      .sort(
        (a, b) =>
          (sessionById.get(a.session_id)?.session_date ?? '').localeCompare(sessionById.get(b.session_id)?.session_date ?? '') ||
          a.checked_in_at.localeCompare(b.checked_in_at),
      )
      .map((r) => {
        const s = sessionById.get(r.session_id)
        return [
          s?.session_date ?? '',
          s?.service_name ?? '',
          s?.satellite_name ?? '',
          r.member_name ?? '',
          r.raw_name ?? '',
          STATUS_LABELS[r.match_status],
          METHOD_LABELS[r.checkin_method],
          r.is_first_timer ? 'Yes' : 'No',
          r.invited_by ?? '',
          churchTime(r.checked_in_at),
        ]
      }),
  ]

  return [
    { name: 'Summary', rows: summary, layout: summaryLayout },
    { name: 'Services', rows: services, layout: TABLE_LAYOUT },
    { name: 'People', rows: peopleSheet, layout: { ...TABLE_LAYOUT, freezeColumns: 1 } },
    ...attendanceSheets,
    { name: 'Check-ins', rows: checkins, layout: TABLE_LAYOUT },
  ]
}
