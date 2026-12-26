// Service attendee table: types, search, filters, sorting and export rows.
// Pure: no database or browser access.

import { normalizeName } from './nameMatch'
import { CHURCH_TIME_ZONE } from './sessionSchedule'
import type { CheckinMethod, MatchStatus } from './types'

export interface ServiceListItem {
  id: string
  session_date: string
  service_name: string
  satellite_name: string | null
  title: string | null
  is_open: boolean
  attendance: number
  in_records: number
  not_in_records: number
}

export interface AttendeeRow {
  id: string
  member_id: string | null
  /** Member name when linked, else the typed name, else 'Unnamed'. */
  name: string
  typed_name: string | null
  in_records: boolean
  /** The member's satellite, not the service's. */
  satellite_name: string | null
  status: MatchStatus
  method: CheckinMethod
  is_first_timer: boolean
  invited_by: string | null
  checked_in_at: string
}

export type AttendeeSortKey = 'name' | 'time' | 'status' | 'satellite' | 'method'
export type SortDirection = 'asc' | 'desc'
export type AttendeeFilter = 'all' | 'in_records' | 'not_in_records' | 'first_timers'

export const STATUS_LABELS: Record<MatchStatus, string> = {
  auto_matched: 'Matched',
  confirmed: 'Matched by staff',
  new_member: 'New member',
  pending: 'Not in records',
  // Ignored check-ins are never listed; the label keeps the record complete.
  ignored: 'Ignored',
}

export const METHOD_LABELS: Record<CheckinMethod, string> = {
  qr_self: 'QR (signed in)',
  qr_guest: 'QR',
  manual: 'Staff',
}

const FILTERS: Record<AttendeeFilter, (row: AttendeeRow) => boolean> = {
  all: () => true,
  in_records: (row) => row.in_records,
  not_in_records: (row) => !row.in_records,
  first_timers: (row) => row.is_first_timer,
}

/** Rows in the filter where every typed word appears in a name or the inviter. */
export function filterAttendees(
  rows: readonly AttendeeRow[],
  query: string,
  filter: AttendeeFilter,
): AttendeeRow[] {
  const tokens = normalizeName(query).split(' ').filter(Boolean)
  return rows.filter((row) => {
    if (!FILTERS[filter](row)) return false
    const haystack = [row.name, row.typed_name, row.invited_by].map(normalizeName).join(' ')
    return tokens.every((token) => haystack.includes(token))
  })
}

function sortValue(row: AttendeeRow, key: AttendeeSortKey): string | number | null {
  switch (key) {
    case 'name':
      return row.name
    case 'time':
      return Date.parse(row.checked_in_at) || 0
    case 'status':
      return STATUS_LABELS[row.status]
    case 'satellite':
      return row.satellite_name
    case 'method':
      return METHOD_LABELS[row.method]
  }
}

/** New sorted array. Missing values go last; ties go by name, A to Z. */
export function sortAttendees(
  rows: readonly AttendeeRow[],
  key: AttendeeSortKey,
  direction: SortDirection,
): AttendeeRow[] {
  const sign = direction === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => {
    const x = sortValue(a, key)
    const y = sortValue(b, key)
    let order = 0
    if (x === null || y === null) {
      if (x !== y) return x === null ? 1 : -1
    } else if (typeof x === 'number' && typeof y === 'number') {
      order = x - y
    } else {
      order = String(x).localeCompare(String(y))
    }
    return order !== 0 ? order * sign : a.name.localeCompare(b.name)
  })
}

/** "09:30" in church time, or '' for an invalid date. */
export function formatCheckinTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: CHURCH_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date)
}

const yesNo = (value: boolean): string => (value ? 'Yes' : 'No')

/** Header row and one row per attendee, for the spreadsheet export. */
export function attendeeCsvRows(rows: readonly AttendeeRow[]): (string | number)[][] {
  return [
    ['Name', 'Name typed', 'In records', 'Satellite', 'Status', 'Check-in by', 'First-timer', 'Invited by', 'Time'],
    ...rows.map((row) => [
      row.name,
      row.typed_name ?? '',
      yesNo(row.in_records),
      row.satellite_name ?? '',
      STATUS_LABELS[row.status],
      METHOD_LABELS[row.method],
      yesNo(row.is_first_timer),
      row.invited_by ?? '',
      formatCheckinTime(row.checked_in_at),
    ]),
  ]
}
