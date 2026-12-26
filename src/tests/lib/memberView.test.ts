import { describe, it, expect } from 'vitest'
import { givingTotalFor, hasNoMemberAccess, toMemberView, toMemberViews } from '../../lib/memberView'

const row = {
  id: 'm1',
  name: 'Sample Person',
  first_name: 'Sample',
  middle_name: null,
  last_name: 'Person',
  suffix: null,
  photo_url: 'p.jpg',
  satellite_id: 's1',
  satellite: { id: 's1', name: 'Main' },
  address: 'x',
  phone: 'x',
  email: 'x@example.test',
  birthday: '2000-01-01',
  prayer_needs: 'x',
  emergency_contact_name: 'x',
  emergency_contact_phone: 'x',
  notes: 'x',
  cell_groups: [],
}

const LIMITED_KEYS = [
  'first_name', 'id', 'last_name', 'middle_name', 'name',
  'photo_url', 'satellite', 'satellite_id', 'suffix',
]

describe('toMemberView', () => {
  it('gives the full row to a caller with members.read', () => {
    expect(toMemberView(row, { canReadAll: true, ownMemberId: null })).toEqual(row)
  })

  it('gives the full row for the caller own record', () => {
    expect(toMemberView(row, { canReadAll: false, ownMemberId: 'm1' })).toEqual(row)
  })

  it('gives only the limited fields for another record', () => {
    const view = toMemberView(row, { canReadAll: false, ownMemberId: 'm2' })
    expect(Object.keys(view!).sort()).toEqual(LIMITED_KEYS)
  })

  it('adds no keys missing from the row', () => {
    const view = toMemberView({ id: 'm1', name: 'A', email: 'x' }, { canReadAll: false, ownMemberId: 'm2' })
    expect(view).toEqual({ id: 'm1', name: 'A' })
  })

  it('gives nothing to an unlinked account without members.read', () => {
    const access = { canReadAll: false, ownMemberId: null }
    expect(hasNoMemberAccess(access)).toBe(true)
    expect(toMemberView(row, access)).toBeNull()
    expect(toMemberViews([row], access)).toEqual([])
  })

  it('maps a list without changing the input rows', () => {
    const rows = [row, { ...row, id: 'm2' }]
    const out = toMemberViews(rows, { canReadAll: false, ownMemberId: 'm2' })
    expect(out[0]).not.toHaveProperty('phone')
    expect(out[1]).toHaveProperty('phone')
    expect(rows[0]).toHaveProperty('phone')
  })
})

describe('givingTotalFor', () => {
  it('returns the total only with finances.read', () => {
    expect(givingTotalFor(true, 100)).toBe(100)
    expect(givingTotalFor(true, undefined)).toBe(0)
    expect(givingTotalFor(false, 100)).toBeNull()
  })
})
