import { describe, it, expect } from 'vitest'
import {
  absentWindow,
  buildAbsent,
  buildFirstTimers,
  defaultRange,
  searchRows,
  sortRows,
  toCsv,
  type FollowUpMember,
  type FollowUpRecord,
} from '../../lib/followUp'

let n = 0
function rec(over: Partial<FollowUpRecord> & { session_date: string }): FollowUpRecord {
  n += 1
  return {
    id: `r${n}`,
    session_id: `s-${over.session_date}`,
    member_id: 'm1',
    raw_name: null,
    raw_phone: null,
    raw_email: null,
    invited_by: null,
    is_first_timer: false,
    match_status: 'confirmed',
    ...over,
  }
}

const member: FollowUpMember = { id: 'm1', name: 'Test Alpha', phone: '0900', email: 'a@example.test', is_archived: false }

describe('ranges', () => {
  it('defaults to the last 8 weeks, today included', () => {
    expect(defaultRange('2026-03-01')).toEqual({ from: '2026-01-05', to: '2026-03-01' })
  })

  it('puts the cut-off N weeks back and 12 weeks before it', () => {
    expect(absentWindow('2026-06-29', 3)).toEqual({ from: '2026-03-16', cutoff: '2026-06-08' })
  })
})

describe('buildFirstTimers', () => {
  const range = { from: '2026-01-01', to: '2026-01-31' }

  it('lists only yes answers in the range, ignored records excluded', () => {
    const rows = buildFirstTimers(
      [
        rec({ session_date: '2026-01-04', is_first_timer: true, invited_by: 'Friend' }),
        rec({ session_date: '2026-01-04', is_first_timer: null }),
        rec({ session_date: '2025-12-28', is_first_timer: true }),
        rec({ session_date: '2026-01-11', is_first_timer: true, match_status: 'ignored' }),
      ],
      [member],
      range,
      true,
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      name: 'Test Alpha',
      service_date: '2026-01-04',
      invited_by: 'Friend',
      member_id: 'm1',
      phone: '0900',
    })
  })

  it('counts later services once each, past the range end', () => {
    const rows = buildFirstTimers(
      [
        rec({ session_date: '2026-01-04', is_first_timer: true }),
        rec({ session_date: '2026-01-04', session_id: 'other-same-day' }),
        rec({ session_date: '2026-01-11' }),
        rec({ session_date: '2026-01-11' }),
        rec({ session_date: '2026-02-08' }),
      ],
      [member],
      range,
      true,
    )
    expect(rows[0].times_since).toBe(2)
  })

  it('follows an unmatched visitor by typed name', () => {
    const visitor = { member_id: null, match_status: 'pending' as const }
    const rows = buildFirstTimers(
      [
        rec({ session_date: '2026-01-04', ...visitor, raw_name: 'Sample  Visitor', raw_phone: '0911', is_first_timer: true }),
        rec({ session_date: '2026-01-11', ...visitor, raw_name: 'sample visitor' }),
      ],
      [],
      range,
      true,
    )
    expect(rows[0]).toMatchObject({ name: 'Sample  Visitor', member_id: null, times_since: 1, phone: '0911' })
  })

  it('leaves contact details out without members.read', () => {
    const rows = buildFirstTimers([rec({ session_date: '2026-01-04', is_first_timer: true })], [member], range, false)
    expect(rows[0]).not.toHaveProperty('phone')
    expect(rows[0]).not.toHaveProperty('email')
  })
})

describe('buildAbsent', () => {
  const today = '2026-06-29' // 3 weeks: cut-off 2026-06-08, window from 2026-03-16
  const three = ['2026-05-24', '2026-05-31', '2026-06-08'].map((d) => rec({ session_date: d }))
  const circles = [
    { member_id: 'm1', cell_group: { name: 'Circle One', is_active: true, is_team: false, leader: { name: 'Leader One' } } },
    { member_id: 'm1', cell_group: { name: 'Team', is_active: true, is_team: true, leader: null } },
  ]
  const run = (records: FollowUpRecord[], members = [member]) =>
    buildAbsent(records, members, circles, today, 3, true)

  it('lists a regular with no visit after the cut-off', () => {
    expect(run(three)).toEqual([
      {
        id: 'm1',
        member_id: 'm1',
        name: 'Test Alpha',
        last_seen: '2026-06-08',
        services: 3,
        circle: 'Circle One',
        leader: 'Leader One',
        phone: '0900',
        email: 'a@example.test',
      },
    ])
  })

  it('drops anyone seen in the last N weeks', () => {
    expect(run([...three, rec({ session_date: '2026-06-09' })])).toEqual([])
  })

  it('needs 3 distinct services inside the 12 weeks', () => {
    expect(run([three[0], three[0], three[1], rec({ session_date: '2026-03-16' })])).toEqual([])
    expect(run([three[0], three[1], rec({ session_date: '2026-03-17' })])).toHaveLength(1)
  })

  it('skips archived members, unmatched and ignored records', () => {
    expect(run(three, [{ ...member, is_archived: true }])).toEqual([])
    expect(run(three.map((r) => ({ ...r, member_id: null })))).toEqual([])
    expect(run(three.map((r) => ({ ...r, match_status: 'ignored' as const })))).toEqual([])
  })
})

describe('table helpers', () => {
  const rows = [
    { name: 'Beta', count: 2, note: null as string | null },
    { name: 'alpha', count: 10, note: 'x' },
  ]

  it('searches the given fields', () => {
    expect(searchRows(rows, 'ALP', ['name'])).toEqual([rows[1]])
    expect(searchRows(rows, '  ', ['name'])).toEqual(rows)
  })

  it('sorts without changing the input, blanks last', () => {
    expect(sortRows(rows, 'count', 'desc').map((r) => r.count)).toEqual([10, 2])
    expect(sortRows(rows, 'name', 'asc').map((r) => r.name)).toEqual(['alpha', 'Beta'])
    expect(sortRows(rows, 'note', 'desc').map((r) => r.note)).toEqual(['x', null])
    expect(rows[0].name).toBe('Beta')
  })

  it('quotes CSV cells and defuses formulas', () => {
    expect(toCsv(['A', 'B'], [['say "hi"', '=1+1'], [3, null]])).toBe('"A","B"\n"say ""hi""","\'=1+1"\n"3",""')
  })
})
