// Handler tests for src/server/functions/cellGroups.ts with the real auth
// guard over a fake database. Placement rules are covered in
// circlePlacement.test.ts.

import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('@tanstack/react-start', async () => (await import('../helpers/serverFnMock')).reactStartMock)
vi.mock('../../lib/supabase', async () => (await import('../helpers/fakeSupabase')).supabaseModuleMock)

import { db, signIn, uuid } from '../helpers/fakeSupabase'
import {
  addMemberToCellGroup,
  createCellGroup,
  deleteCellGroup,
  getAllCellGroups,
  getCellGroupWithRelations,
  removeMemberFromCellGroup,
  updateCellGroup,
  updateMemberCellGroupRole,
} from '../../server/functions/cellGroups'
import { PERMISSION_DENIED } from '../../server/functions/_authGuard'

const CIRCLE = uuid(1)
const MEMBER = uuid(2)
const link = { memberId: MEMBER, cellGroupId: CIRCLE }

const writer = () => signIn({ permissions: ['cell_groups.write', 'cell_groups.delete'] }).accessToken

beforeEach(() => {
  db.reset({
    cell_groups: [
      { id: CIRCLE, name: 'Circle A', is_active: true, is_team: true, meeting_location: 'Private address' },
      { id: uuid(3), name: 'Circle B', is_active: false, is_team: false },
    ],
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('Quest Circle reads', () => {
  it('lists active circles by default, without meeting_location for a caller lacking members.read', async () => {
    const { accessToken } = signIn()
    const groups = await getAllCellGroups({ data: { accessToken } })
    expect(groups.map((g) => g.name)).toEqual(['Circle A'])
    expect(groups[0]).not.toHaveProperty('meeting_location')
    const one = await getCellGroupWithRelations({ data: { accessToken, id: CIRCLE } })
    expect(one).not.toHaveProperty('meeting_location')
  })

  it('shows meeting_location with members.read', async () => {
    const { accessToken } = signIn({ permissions: ['members.read'] })
    const groups = await getAllCellGroups({ data: { accessToken, activeOnly: false } })
    expect(groups).toHaveLength(2)
    expect(groups[0]).toMatchObject({ meeting_location: 'Private address' })
  })

  it('returns null for an unknown circle', async () => {
    const { accessToken } = signIn()
    await expect(getCellGroupWithRelations({ data: { accessToken, id: uuid(9) } })).resolves.toBeNull()
  })
})

describe('Quest Circle writes', () => {
  it('creates a circle that is not a team, and deletes it', async () => {
    const accessToken = writer()
    const created = await createCellGroup({ data: { accessToken, name: 'Circle C' } })
    expect(created).toMatchObject({ is_team: false })
    await deleteCellGroup({ data: { accessToken, id: created.id } })
    expect(db.rows('cell_groups')).toHaveLength(2)
  })

  it('writes only the sent fields on update', async () => {
    const accessToken = writer()
    await updateCellGroup({ data: { accessToken, id: CIRCLE, updates: { name: 'Circle A2' } } })
    expect(db.writes()[0].payload).toEqual({ name: 'Circle A2' })
    expect(db.rows('cell_groups')[0]).toMatchObject({ name: 'Circle A2', is_team: true })
  })

  it('refuses every write without the permission', async () => {
    const { accessToken } = signIn({ permissions: ['members.write'] })
    const calls = [
      () => createCellGroup({ data: { accessToken, name: 'Circle C' } }),
      () => updateCellGroup({ data: { accessToken, id: CIRCLE, updates: { name: 'Circle C' } } }),
      () => deleteCellGroup({ data: { accessToken, id: CIRCLE } }),
      () => addMemberToCellGroup({ data: { accessToken, ...link } }),
      () => removeMemberFromCellGroup({ data: { accessToken, ...link } }),
      () => updateMemberCellGroupRole({ data: { accessToken, ...link, role: 'leader' } }),
    ]
    for (const call of calls) await expect(call()).rejects.toThrow(PERMISSION_DENIED)
    expect(db.writes()).toEqual([])
  })

  it('soft-removes a membership', async () => {
    db.reset({ member_cell_groups: [{ member_id: MEMBER, cell_group_id: CIRCLE, role: 'leader', is_active: true }] })
    const accessToken = writer()
    await removeMemberFromCellGroup({ data: { accessToken, ...link } })
    expect(db.rows('member_cell_groups')).toEqual([
      expect.objectContaining({ is_active: false, left_at: expect.any(String) }),
    ])
  })
})
