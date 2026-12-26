import { describe, it, expect } from 'vitest'
import {
  learnedNameLinks,
  learnedNameMember,
  learnedNameIsUnambiguous,
  typedNameKey,
  groupPendingNames,
  suggestMembersForName,
  buildAttendanceSheets,
  type PendingNameRow,
  type ExportRecord,
  type ExportSession,
} from '../../lib/attendanceReport'

const directory = [
  { id: 'm1', name: 'Sarah Jane Romero', phone: null, satellite_id: null, email: 'sj@example.com' },
  { id: 'm2', name: 'Wilfredo Santos', phone: null, satellite_id: null, email: null },
  { id: 'm3', name: 'Maria Santos', phone: null, satellite_id: null, email: null },
]

describe('learned names', () => {
  const history = [
    { raw_name: 'SJ', member_id: 'm1' },
    { raw_name: ' sj. ', member_id: 'm1' },
    { raw_name: 'Wil', member_id: 'm2' },
    { raw_name: 'Jay', member_id: 'm2' },
    { raw_name: 'Jay', member_id: 'm3' },
    { raw_name: 'Jay', member_id: 'm3' },
    { raw_name: 'Nobody', member_id: null },
  ]

  it('counts links per member after normalization', () => {
    expect([...learnedNameLinks('sj', history)]).toEqual([['m1', 2]])
    expect(learnedNameLinks('', history).size).toBe(0)
  })

  it('returns the member once linked enough times', () => {
    expect(learnedNameMember('SJ', history)).toBe('m1')
  })

  it('needs the minimum number of links', () => {
    expect(learnedNameMember('wil', history)).toBeNull()
    expect(learnedNameMember('wil', history, 1)).toBe('m2')
  })

  it('refuses a name linked to several members', () => {
    expect(learnedNameMember('jay', history)).toBeNull()
  })

  it('ignores rows without a member', () => {
    expect(learnedNameMember('nobody', history, 1)).toBeNull()
  })
})

describe('learnedNameIsUnambiguous', () => {
  it('allows a name no other member fits', () => {
    expect(learnedNameIsUnambiguous('Karlo the Mixer', 'm2', directory)).toBe(true)
    expect(learnedNameIsUnambiguous('SJ', 'm1', directory)).toBe(true)
  })

  it('refuses a name another member contains', () => {
    expect(learnedNameIsUnambiguous('Santos', 'm2', directory)).toBe(false)
  })

  it('refuses initials another member fits', () => {
    const more = [...directory, { id: 'm4', name: 'Samuel Jose Cruz', phone: null, satellite_id: null, email: null }]
    expect(learnedNameIsUnambiguous('SJ', 'm1', more)).toBe(false)
  })

  it('refuses a name another member confidently matches', () => {
    const more = [...directory, { id: 'm5', name: 'Maria Luisa Santos', phone: null, satellite_id: null, email: null }]
    expect(learnedNameIsUnambiguous('Maria Santos', 'm3', more)).toBe(false)
  })
})

describe('typedNameKey', () => {
  it('normalizes Latin names and keeps other scripts', () => {
    expect(typedNameKey(' S.J. ')).toBe('s j')
    expect(typedNameKey(' 김민수 ')).toBe('김민수')
    expect(typedNameKey('  ')).toBe('')
  })
})

describe('groupPendingNames', () => {
  const row = (id: string, raw_name: string | null, session_date: string, raw_email: string | null = null): PendingNameRow => ({
    id,
    session_id: `s-${session_date}`,
    raw_name,
    raw_email,
    session_date,
    service_name: 'Family Sunday Service',
  })

  it('groups spellings of one name and sorts by count', () => {
    const groups = groupPendingNames([
      row('1', 'Wil', '2026-10-04'),
      row('2', 'SJ', '2026-10-04'),
      row('3', 'sj', '2026-10-11', 'SJ@Example.com'),
      row('4', 'sj', '2026-11-01'),
      row('5', '  ', '2026-11-01'),
      row('6', null, '2026-11-01'),
    ])
    expect(groups.map((g) => g.key)).toEqual(['sj', 'wil'])
    expect(groups[0]).toMatchObject({
      displayName: 'sj',
      spellings: ['SJ', 'sj'],
      recordIds: ['2', '3', '4'],
      count: 3,
      firstDate: '2026-10-04',
      lastDate: '2026-11-01',
      emails: ['sj@example.com'],
      repeatedSessions: 0,
    })
  })

  it('flags a name typed more than once at one service', () => {
    const groups = groupPendingNames([row('1', 'Jay', '2026-10-04'), row('2', 'jay', '2026-10-04'), row('3', 'Jay', '2026-10-11')])
    expect(groups[0].repeatedSessions).toBe(1)
  })

  it('keeps names in other scripts', () => {
    expect(groupPendingNames([row('1', '김민수', '2026-10-04')]).map((g) => g.displayName)).toEqual(['김민수'])
  })
})

describe('suggestMembersForName', () => {
  it('puts a member linked before first', () => {
    const out = suggestMembersForName(
      { displayName: 'Wil', emails: [] },
      directory,
      [{ raw_name: 'wil', member_id: 'm3' }],
      [],
    )
    expect(out[0].person.id).toBe('m3')
    expect(out[0].reasons).toContain('linked_before')
    expect(out.map((s) => s.person.id)).toContain('m2')
  })

  it('suggests initials and email owners', () => {
    const byInitials = suggestMembersForName({ displayName: 'SJ', emails: [] }, directory, [], [])
    expect(byInitials[0].person.id).toBe('m1')
    const byEmail = suggestMembersForName({ displayName: 'Ate S', emails: ['sj@example.com'] }, directory, [], [])
    expect(byEmail[0].person.id).toBe('m1')
    expect(byEmail[0].reasons).toContain('email')
  })

  it('returns nothing for a name with no evidence', () => {
    expect(suggestMembersForName({ displayName: 'Zed Quark', emails: [] }, directory, [], [])).toEqual([])
  })
})

describe('buildAttendanceSheets', () => {
  const sessions: ExportSession[] = [
    { id: 's2', session_date: '2026-11-01', service_name: 'Youth Service', satellite_name: null, title: null },
    { id: 's1', session_date: '2026-10-04', service_name: 'Family Sunday Service', satellite_name: 'Main', title: 'Launch' },
    { id: 's0', session_date: '2026-09-01', service_name: 'Test Service', satellite_name: null, title: null },
  ]
  const rec = (over: Partial<ExportRecord> & Pick<ExportRecord, 'id' | 'session_id'>): ExportRecord => ({
    member_id: null,
    member_name: null,
    member_satellite: null,
    raw_name: null,
    match_status: 'pending',
    checkin_method: 'qr_guest',
    is_first_timer: false,
    invited_by: null,
    checked_in_at: '2026-10-04T01:30:00.000Z',
    ...over,
  })
  const records: ExportRecord[] = [
    rec({ id: 'a', session_id: 's1', member_id: 'm1', member_name: 'Sarah Jane Romero', member_satellite: 'Main', raw_name: 'SJ', match_status: 'confirmed' }),
    rec({ id: 'b', session_id: 's2', member_id: 'm1', member_name: 'Sarah Jane Romero', member_satellite: 'Main', match_status: 'auto_matched', checkin_method: 'manual' }),
    rec({ id: 'c', session_id: 's1', raw_name: 'Karlo the Mixer', is_first_timer: true }),
    rec({ id: 'd', session_id: 's1', raw_name: 'karlo  the mixer' }),
    rec({ id: 'e', session_id: 's1', raw_name: 'Ignored Person', match_status: 'ignored' }),
    rec({ id: 'f', session_id: 'other', raw_name: 'Out Of Range' }),
  ]
  const sheets = buildAttendanceSheets({ from: '2026-10-01', to: '2026-11-30', sessions, records })
  const sheet = (name: string) => sheets.find((s) => s.name === name)!.rows

  it('returns one attendance sheet per service, between People and Check-ins', () => {
    expect(sheets.map((s) => s.name)).toEqual([
      'Summary',
      'Services',
      'People',
      'Family Sunday Service',
      'Youth Service',
      'Check-ins',
    ])
  })

  it('counts a person once per service', () => {
    expect(sheet('Services').slice(1)).toEqual([
      ['2026-10-04', 'Family Sunday Service', 'Main', 'Launch', 2, 1, 1, 1],
      ['2026-11-01', 'Youth Service', '', '', 1, 1, 0, 0],
    ])
  })

  it('summarizes the period', () => {
    const summary = sheet('Summary')
    expect(summary).toContainEqual(['Services held', 2])
    expect(summary).toContainEqual(['Total attendance', 3])
    expect(summary).toContainEqual(['Average per service', 1.5])
    expect(summary).toContainEqual(['People in records', 1])
    expect(summary).toContainEqual(['Names not in records', 1])
    expect(summary).toContainEqual(['First-timers (recorded by staff)', 1])
    expect(summary.flat()).not.toContain('Test Service')
    expect(summary).toContainEqual(['Oct 2026', 1, 2, 2])
  })

  it('lists people with the record name, most attended first', () => {
    expect(sheet('People')).toEqual([
      ['Name', 'In records', 'Satellite', 'Services attended', 'Check-ins', 'Family Sunday Service', 'Youth Service', 'First date', 'Last date'],
      ['Sarah Jane Romero', 'Yes', 'Main', 2, 2, 1, 1, '2026-10-04', '2026-11-01'],
      ['Karlo the Mixer', 'No', '', 1, 2, 1, 0, '2026-10-04', '2026-10-04'],
    ])
  })

  it('marks each service a person attended', () => {
    expect(sheet('Family Sunday Service')).toEqual([
      ['', '', 'Oct', ''],
      ['Name', 'In records', 4, 'Total'],
      ['Karlo the Mixer', 'No', '✓', 1],
      ['Sarah Jane Romero', 'Yes', '✓', 1],
      ['Attendance', '', 2, 2],
    ])
    expect(sheet('Youth Service')).toEqual([
      ['', '', 'Nov', ''],
      ['Name', 'In records', 1, 'Total'],
      ['Sarah Jane Romero', 'Yes', '✓', 1],
      ['Attendance', '', 1, 1],
    ])
  })

  it('gives each sheet a layout for the Excel file', () => {
    const layout = (name: string) => sheets.find((s) => s.name === name)!.layout!
    expect(layout('People')).toMatchObject({ headerRows: [0], freezeRows: 1, freezeColumns: 1, filterRow: 0 })
    expect(layout('Family Sunday Service')).toMatchObject({ headerRows: [0, 1], freezeRows: 2, totalRow: true })
    const summary = sheet('Summary')
    for (const r of layout('Summary').sectionRows!) expect(['By service', 'By month']).toContain(summary[r][0])
  })

  it('shows a month once and keeps sheet names valid and unique', () => {
    const many = buildAttendanceSheets({
      from: null,
      to: null,
      sessions: [
        { id: 'a', session_date: '2026-10-04', service_name: 'Check-ins', satellite_name: null, title: null },
        { id: 'b', session_date: '2026-10-11', service_name: 'Check-ins', satellite_name: null, title: null },
        { id: 'c', session_date: '2026-11-01', service_name: 'Check-ins', satellite_name: null, title: null },
        { id: 'd', session_date: '2026-11-01', service_name: 'Retreat: Day 1 / A very long service name here', satellite_name: null, title: null },
      ],
      records: ['a', 'b', 'c', 'd'].map((id) => rec({ id, session_id: id, raw_name: 'Jay' })),
    })
    const names = many.map((s) => s.name)
    expect(names).toContain('Check-ins 2')
    expect(names).toContain('Retreat Day 1 A very long servi')
    expect(new Set(names).size).toBe(names.length)
    expect(many.find((s) => s.name === 'Check-ins 2')!.rows.slice(0, 2)).toEqual([
      ['', '', 'Oct', '', 'Nov', ''],
      ['Name', 'In records', 4, 11, 1, 'Total'],
    ])
    // Oct covers two date columns and is merged; Nov has one column.
    expect(many.find((s) => s.name === 'Check-ins 2')!.layout!.merges).toEqual([{ row: 0, from: 2, to: 3 }])
  })

  it('lists counted check-ins with church time and labels', () => {
    const rows = sheet('Check-ins')
    expect(rows).toHaveLength(5)
    expect(rows[1]).toEqual([
      '2026-10-04', 'Family Sunday Service', 'Main', 'Sarah Jane Romero', 'SJ', 'Matched by staff', 'QR', 'No', '', '09:30',
    ])
    expect(rows[4].slice(5, 7)).toEqual(['Matched', 'Staff'])
  })
})
