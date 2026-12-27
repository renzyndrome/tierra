import { describe, it, expect } from 'vitest'
import {
  buildLinkPlan,
  canSendLogin,
  loginSendError,
  defaultTicks,
  disciplerPrefill,
  rankDisciplers,
  fieldDiffs,
  newMemberFields,
  planAttendanceMoves,
  rankCandidates,
  registrationBirthday,
  type MemberSnapshot,
  type NameLookups,
} from '../../lib/registrationReview'
import type { MemberRegistration } from '../../lib/registrationTypes'
import type { ClaimCandidateMember } from '../../lib/memberClaim'

const reg = (over: Partial<MemberRegistration> = {}): MemberRegistration => ({
  id: 'r1',
  device_id: 'd1',
  session_id: null,
  first_name: 'Testa',
  last_name: 'Sample',
  birthday_month: 3,
  birthday_day: 5,
  birth_year: 1990,
  phone: '0917 000 0000',
  email: 'testa@example.com',
  satellite_id: 'sat-new',
  cell_group_id: 'circle-new',
  discipler_name: 'Typed Hint',
  ministry_ids: ['min-a', 'min-b'],
  year_joined: 2020,
  status: 'pending',
  matched_member_id: null,
  top_score: null,
  auto_linked: false,
  resolved_by: null,
  resolved_at: null,
  note: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  ...over,
})

const record = (over: Partial<MemberSnapshot> = {}): MemberSnapshot => ({
  id: 'm1',
  phone: '+63 917 000 0000',
  email: 'TESTA@example.com',
  birthday: '1990-03-05',
  satellite_id: 'sat-new',
  discipler_id: 'm9',
  joined_date: '2020-06-01',
  circleIds: ['circle-new'],
  ministryIds: ['min-a', 'min-b'],
  ...over,
})

const empty: Partial<MemberSnapshot> = {
  phone: null,
  email: null,
  birthday: null,
  satellite_id: null,
  discipler_id: null,
  joined_date: null,
  circleIds: [],
  ministryIds: [],
}

const names: NameLookups = {
  satellites: new Map([['sat-new', 'North'], ['sat-old', 'South']]),
  circles: new Map([['circle-new', 'Alpha']]),
  ministries: new Map([['min-a', 'Music'], ['min-b', 'Media']]),
  members: new Map([['m9', 'Leader Nine']]),
}

const fields = (r: MemberRegistration, m: MemberSnapshot) => fieldDiffs(r, m, names).map((d) => d.field)

describe('registrationBirthday', () => {
  it('builds a date only from a full valid answer', () => {
    expect(registrationBirthday(reg())).toBe('1990-03-05')
    expect(registrationBirthday(reg({ birthday_month: 2, birthday_day: 30 }))).toBeNull()
  })
})

describe('fieldDiffs', () => {
  it('lists nothing for matching values, ignoring phone and email format', () => {
    // The typed discipler name stays a hint while the record has a discipler with another name.
    expect(fields(reg({ discipler_name: null }), record())).toEqual([])
  })

  it('leaves mobile and email unticked without a birthday proof', () => {
    const unticked = (birthday: string | null) =>
      fieldDiffs(reg(), record({ ...empty, birthday }), names)
        .filter((d) => ['phone', 'email'].includes(d.field))
        .map((d) => d.defaultTicked)
    expect(unticked(null)).toEqual([false, false])
    expect(unticked('1985-03-05')).toEqual([false, false])
    expect(unticked('1990-03-05')).toEqual([true, true])
  })

  it('ticks by default only fields empty on the record', () => {
    const diffs = fieldDiffs(reg(), record(empty), names)
    expect(diffs.map((d) => d.field)).toEqual([
      'phone', 'email', 'birthday', 'satellite', 'cellGroup', 'discipler', 'ministries', 'yearJoined',
    ])
    expect(diffs.filter((d) => !['discipler', 'phone', 'email'].includes(d.field)).every((d) => d.defaultTicked)).toBe(true)
    // The discipler needs a picked record first.
    expect(diffs.find((d) => d.field === 'discipler')?.defaultTicked).toBe(false)
  })

  it('leaves differing filled fields unticked', () => {
    const diffs = fieldDiffs(reg(), record({
      phone: '0999 111 1111', email: 'old@example.com', birthday: '1991-01-01', satellite_id: 'sat-old',
      circleIds: ['circle-old'], ministryIds: ['min-a'], joined_date: '2001-01-01',
    }), names)
    expect(diffs).toHaveLength(8)
    expect(diffs.some((d) => d.defaultTicked)).toBe(false)
    expect(diffs.find((d) => d.field === 'satellite')).toMatchObject({ submitted: 'North', current: 'South' })
    expect(diffs.find((d) => d.field === 'ministries')?.submitted).toBe('Media')
  })

  it('offers the full birthday when only the year differs', () => {
    const diff = fieldDiffs(reg(), record({ birthday: '1985-03-05' }), names).find((d) => d.field === 'birthday')
    expect(diff).toMatchObject({ submitted: '1990-03-05', current: '1985-03-05' })
  })

  it('hides the discipler when the typed name is the current discipler', () => {
    expect(fields(reg({ discipler_name: 'leader nine' }), record())).not.toContain('discipler')
  })
})

describe('buildLinkPlan', () => {
  it('writes nothing without ticks', () => {
    expect(buildLinkPlan(reg(), record(empty), [], null)).toEqual({ patch: {}, cellGroupId: null, ministryIds: [] })
  })

  it('writes only ticked fields', () => {
    const plan = buildLinkPlan(reg(), record(empty), ['phone', 'yearJoined', 'ministries', 'cellGroup'], null)
    expect(plan.patch).toEqual({ phone: '0917 000 0000', joined_date: '2020-01-01' })
    expect(plan.cellGroupId).toBe('circle-new')
    expect(plan.ministryIds).toEqual(['min-a', 'min-b'])
  })

  it('ignores a ticked field that does not differ', () => {
    expect(buildLinkPlan(reg(), record(), ['phone', 'email'], null).patch).toEqual({})
  })

  it('writes the picked discipler', () => {
    expect(buildLinkPlan(reg(), record(), ['discipler'], 'm2').patch).toEqual({ discipler_id: 'm2' })
  })

  it('refuses a ticked discipler without a pick, or the record itself', () => {
    expect(() => buildLinkPlan(reg(), record(), ['discipler'], null)).toThrow('Discipler not selected.')
    expect(() => buildLinkPlan(reg(), record(), ['discipler'], 'm1')).toThrow('Discipler not saved.')
  })
})

describe('newMemberFields', () => {
  it('maps the answers to a member', () => {
    expect(newMemberFields(reg({ first_name: ' Testa ', email: 'Testa@Example.com' }), 'm2')).toEqual({
      name: 'Testa Sample', first_name: 'Testa', last_name: 'Sample', email: 'testa@example.com',
      phone: '0917 000 0000', birthday: '1990-03-05', satellite_id: 'sat-new', discipler_id: 'm2',
      joined_date: '2020-01-01', city: '',
    })
  })

  it('leaves an unknown joined date and discipler empty', () => {
    expect(newMemberFields(reg({ year_joined: null }), null)).toMatchObject({
      joined_date: null, discipler_id: null,
    })
  })
})

describe('rankCandidates', () => {
  const member = (id: string, name: string, over: Partial<ClaimCandidateMember> = {}): ClaimCandidateMember => ({
    id, name, email: null, phone: null, birthday: null, satellite_id: null, ...over,
  })
  const ctx = { groupMemberIds: new Set<string>(), linkedMemberIds: new Set(['m2']) }

  it('returns at most 5, best first, with reasons and the linked flag', () => {
    const directory = [
      ...Array.from({ length: 7 }, (_, i) => member(`x${i}`, `Testa Other${i}`)),
      member('m2', 'Testa Sample', { email: 'testa@example.com', satellite_id: 'sat-new' }),
      member('m3', 'Nobody Else'),
    ]
    const result = rankCandidates(reg(), directory, ctx, names.satellites)
    expect(result).toHaveLength(5)
    expect(result[0]).toMatchObject({ id: 'm2', already_linked: true, satellite_name: 'North' })
    expect(result[0].reasons).toContain('exact_email')
    expect(result.map((c) => c.id)).not.toContain('m3')
  })

  it('counts a birthday only for the full date', () => {
    const reasons = (birthday: string) =>
      rankCandidates(reg(), [member('m1', 'Testa Sample', { birthday })], ctx, names.satellites)[0].reasons
    expect(reasons('1990-03-05')).toContain('birthday_match')
    expect(reasons('1970-03-05')).not.toContain('birthday_match')
  })
})

describe('rankDisciplers', () => {
  const person = (id: string, name: string, satellite_id: string | null = null): ClaimCandidateMember => ({
    id, name, email: null, phone: null, birthday: null, satellite_id,
  })

  it('returns at most 3 records scoring 0.5 or more, best first', () => {
    const directory = [
      person('a', 'Guide Other'),
      person('b', 'Guide Person', 'sat-new'),
      person('c', 'Guide Middle Person'),
      person('d', 'Guide Third'),
      person('e', 'Nobody Else'),
    ]
    const result = rankDisciplers('guide person', directory, names.satellites)
    expect(result.map((c) => c.id)).toEqual(['b', 'c', 'a'])
    expect(result[0]).toEqual({ id: 'b', name: 'Guide Person', satellite_name: 'North', score: 1 })
  })

  it('returns nothing for a blank or unknown name', () => {
    expect(rankDisciplers(null, [person('a', 'Guide Person')], names.satellites)).toEqual([])
    expect(rankDisciplers('Zed', [person('a', 'Guide Person')], names.satellites)).toEqual([])
  })
})

describe('disciplerPrefill', () => {
  const cand = (id: string, score: number) => ({ id, name: `Record ${id}`, satellite_name: null, score })

  it('picks the only candidate at 0.9 or more', () => {
    expect(disciplerPrefill([cand('a', 0.9), cand('b', 0.5)])).toEqual({ id: 'a', name: 'Record a' })
  })

  it('picks nothing for two strong, none strong, or the linked record itself', () => {
    expect(disciplerPrefill([cand('a', 1), cand('b', 0.9)])).toBeNull()
    expect(disciplerPrefill([cand('a', 0.89)])).toBeNull()
    expect(disciplerPrefill([cand('a', 1)], 'a')).toBeNull()
  })
})

describe('defaultTicks', () => {
  const discipler = (current: string) => ({ field: 'discipler' as const, submitted: 'x', current, defaultTicked: false })

  it('ticks a picked discipler only when the record has none', () => {
    expect(defaultTicks([discipler('')], true)).toEqual(['discipler'])
    expect(defaultTicks([discipler('Leader Nine')], true)).toEqual([])
    expect(defaultTicks([discipler('')], false)).toEqual([])
  })
})

describe('planAttendanceMoves', () => {
  it('leaves rows of another name untouched', () => {
    const rows = [
      { id: 'a', session_id: 's1', match_status: 'pending', raw_name: 'Other Person' },
      { id: 'b', session_id: 's2', match_status: 'pending', raw_name: 'Testa Sample' },
    ]
    expect(planAttendanceMoves(rows, new Set(['s1']), reg())).toEqual({ link: ['b'], duplicate: [] })
  })

  it('links one record per session and folds the rest', () => {
    const plan = planAttendanceMoves(
      [
        { id: 'a', session_id: 's1', match_status: 'pending', raw_name: 'Testa Sample' },
        { id: 'b', session_id: 's2', match_status: 'pending', raw_name: 'Testa Sample' },
        { id: 'c', session_id: 's2', match_status: 'pending', raw_name: 'Testa Sample' },
        { id: 'd', session_id: 's3', match_status: 'ignored', raw_name: 'Testa Sample' },
      ],
      new Set(['s1']),
      reg(),
    )
    expect(plan).toEqual({ link: ['b'], duplicate: ['a', 'c'] })
  })
})

describe('canSendLogin', () => {
  it('requires a linked registration with no account', () => {
    const linked = { status: 'linked' as const, matched_member_id: 'm1' }
    expect(canSendLogin(linked, false)).toBe(true)
    expect(canSendLogin(linked, true)).toBe(false)
    expect(canSendLogin({ status: 'pending', matched_member_id: null }, false)).toBe(false)
    expect(canSendLogin({ status: 'linked', matched_member_id: null }, false)).toBe(false)
  })
})

describe('loginSendError', () => {
  const refused = 'Email address not on the record. Save it on the record first.'

  it('allows only the address on the record', () => {
    expect(loginSendError(['Testa@example.com'], 'testa@example.com', false)).toBeNull()
    expect(loginSendError(['testa@example.com'], null, false)).toBe(refused)
    expect(loginSendError(['testa@example.com', 'old@example.com'], 'testa@example.com', false)).toBe(refused)
    expect(loginSendError([null], null, false)).toBe(refused)
  })

  it('refuses a removed phone', () => {
    expect(loginSendError(['testa@example.com'], 'testa@example.com', true)).toBe(
      'Phone removed. Review the registration first.',
    )
  })
})
