import { describe, it, expect } from 'vitest'
import { buildDataCheck, GAP_KEYS, type DataCheckMember } from '../../lib/memberDataCheck'

const complete: DataCheckMember = {
  id: 'm1',
  name: 'Test Alpha',
  phone: '0900',
  email: null,
  birthday: '2000-01-01',
  discipler_id: 'm9',
  name_parts_status: 'confirmed',
  is_archived: false,
}
const circle = { id: 'c1', leader_id: null, co_leader_id: null, is_active: true, is_team: false }
const membership = { member_id: 'm1', cell_group_id: 'c1', is_active: true }

const gapsOf = (member: DataCheckMember, circles = [circle], memberships = [membership]) =>
  buildDataCheck([member], circles, memberships)[0]?.gaps ?? []

describe('buildDataCheck', () => {
  it('leaves out a complete record', () => {
    expect(buildDataCheck([complete], [circle], [membership])).toEqual([])
  })

  it('flags each gap', () => {
    const gaps = gapsOf(
      { ...complete, phone: ' ', birthday: null, discipler_id: null, name_parts_status: 'pending' },
      [circle],
      [],
    )
    expect(gaps).toEqual([...GAP_KEYS])
  })

  it('accepts either phone or email', () => {
    expect(gapsOf({ ...complete, phone: null, email: 'a@example.test' })).toEqual([])
  })

  it('ignores teams, inactive circles and ended memberships', () => {
    expect(gapsOf(complete, [{ ...circle, is_team: true }])).toEqual(['no_circle'])
    expect(gapsOf(complete, [{ ...circle, is_active: false }])).toEqual(['no_circle'])
    expect(gapsOf(complete, [circle], [{ ...membership, is_active: false }])).toEqual(['no_circle'])
  })

  it('counts leading or co-leading a circle', () => {
    expect(gapsOf(complete, [{ ...circle, leader_id: 'm1' } as never], [])).toEqual([])
    expect(gapsOf(complete, [{ ...circle, co_leader_id: 'm1' } as never], [])).toEqual([])
  })

  it('leaves out archived members', () => {
    expect(buildDataCheck([{ ...complete, is_archived: true, birthday: null }], [circle], [membership])).toEqual([])
  })
})
