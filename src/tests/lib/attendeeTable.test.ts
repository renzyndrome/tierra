import { describe, it, expect } from 'vitest'
import {
  attendeeCsvRows,
  filterAttendees,
  formatCheckinTime,
  sortAttendees,
  type AttendeeRow,
  type AttendeeSortKey,
} from '../../lib/attendeeTable'

function row(over: Partial<AttendeeRow> & Pick<AttendeeRow, 'id' | 'name'>): AttendeeRow {
  return {
    member_id: null,
    typed_name: null,
    in_records: false,
    satellite_name: null,
    status: 'pending',
    method: 'qr_guest',
    is_first_timer: false,
    invited_by: null,
    checked_in_at: '2026-03-01T01:30:00Z',
    ...over,
  }
}

const rows: AttendeeRow[] = [
  row({
    id: 'a',
    name: 'José Peña',
    member_id: 'm1',
    typed_name: 'Joey',
    in_records: true,
    satellite_name: 'Quest Biñan',
    status: 'auto_matched',
    method: 'qr_self',
    checked_in_at: '2026-03-01T01:45:00Z',
  }),
  row({
    id: 'b',
    name: 'Ana Cruz',
    typed_name: 'Ana Cruz',
    is_first_timer: true,
    invited_by: 'Maria Santos',
    checked_in_at: '2026-03-01T01:30:00Z',
  }),
  row({
    id: 'c',
    name: 'Carlo Reyes',
    member_id: 'm3',
    in_records: true,
    satellite_name: 'Quest Laguna Main',
    status: 'confirmed',
    method: 'manual',
    checked_in_at: '2026-03-01T01:30:00Z',
  }),
]

const ids = (list: readonly AttendeeRow[]): string[] => list.map((r) => r.id)

describe('filterAttendees', () => {
  it('matches all on an empty query', () => {
    expect(ids(filterAttendees(rows, '   ', 'all'))).toEqual(['a', 'b', 'c'])
  })

  it('ignores diacritics and case', () => {
    expect(ids(filterAttendees(rows, 'JOSE pena', 'all'))).toEqual(['a'])
    expect(ids(filterAttendees(rows, 'Péña', 'all'))).toEqual(['a'])
  })

  it('searches the typed name and the inviter', () => {
    expect(ids(filterAttendees(rows, 'joey', 'all'))).toEqual(['a'])
    expect(ids(filterAttendees(rows, 'santos', 'all'))).toEqual(['b'])
  })

  it('requires every token', () => {
    expect(ids(filterAttendees(rows, 'ana santos', 'all'))).toEqual(['b'])
    expect(ids(filterAttendees(rows, 'ana reyes', 'all'))).toEqual([])
  })

  it('applies each filter', () => {
    expect(ids(filterAttendees(rows, '', 'in_records'))).toEqual(['a', 'c'])
    expect(ids(filterAttendees(rows, '', 'not_in_records'))).toEqual(['b'])
    expect(ids(filterAttendees(rows, '', 'first_timers'))).toEqual(['b'])
    expect(ids(filterAttendees(rows, 'carlo', 'not_in_records'))).toEqual([])
  })
})

describe('sortAttendees', () => {
  const cases: [AttendeeSortKey, string[], string[]][] = [
    ['name', ['b', 'c', 'a'], ['a', 'c', 'b']],
    // b and c share a time: name ascending in both directions.
    ['time', ['b', 'c', 'a'], ['a', 'b', 'c']],
    // Matched, Matched by staff, Not in records.
    ['status', ['a', 'c', 'b'], ['b', 'c', 'a']],
    // b has no satellite: last in both directions.
    ['satellite', ['a', 'c', 'b'], ['c', 'a', 'b']],
    // QR, QR (signed in), Staff.
    ['method', ['b', 'a', 'c'], ['c', 'a', 'b']],
  ]

  it.each(cases)('sorts by %s both directions', (key, asc, desc) => {
    expect(ids(sortAttendees(rows, key, 'asc'))).toEqual(asc)
    expect(ids(sortAttendees(rows, key, 'desc'))).toEqual(desc)
  })

  it('returns a new array and leaves the input unchanged', () => {
    const sorted = sortAttendees(rows, 'name', 'asc')
    expect(sorted).not.toBe(rows)
    expect(ids(rows)).toEqual(['a', 'b', 'c'])
  })
})

describe('formatCheckinTime', () => {
  it('uses 24-hour church time', () => {
    expect(formatCheckinTime('2026-03-01T01:30:00Z')).toBe('09:30')
    expect(formatCheckinTime('2026-03-01T10:05:00Z')).toBe('18:05')
    expect(formatCheckinTime('2026-03-01T16:00:00Z')).toBe('00:00')
  })

  it('returns an empty string for an invalid date', () => {
    expect(formatCheckinTime('nope')).toBe('')
  })
})

describe('attendeeCsvRows', () => {
  it('builds a header and one row per attendee', () => {
    expect(attendeeCsvRows(rows)).toEqual([
      ['Name', 'Name typed', 'In records', 'Satellite', 'Status', 'Check-in by', 'First-timer', 'Invited by', 'Time'],
      ['José Peña', 'Joey', 'Yes', 'Quest Biñan', 'Matched', 'QR (signed in)', 'No', '', '09:45'],
      ['Ana Cruz', 'Ana Cruz', 'No', '', 'Not in records', 'QR', 'Yes', 'Maria Santos', '09:30'],
      ['Carlo Reyes', '', 'Yes', 'Quest Laguna Main', 'Matched by staff', 'Staff', 'No', '', '09:30'],
    ])
  })

  it('labels a new member', () => {
    expect(attendeeCsvRows([row({ id: 'n', name: 'New One', status: 'new_member' })])[1][4]).toBe('New member')
  })
})
