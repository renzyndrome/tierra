// Handler tests for src/server/functions/members.ts with the real auth guard
// over a fake database.

import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('@tanstack/react-start', async () => (await import('../helpers/serverFnMock')).reactStartMock)
vi.mock('../../lib/supabase', async () => (await import('../helpers/fakeSupabase')).supabaseModuleMock)

import { db, signIn, uuid } from '../helpers/fakeSupabase'
import {
  archiveMember,
  createMember,
  deleteMember,
  getAllMembersLite,
  getArchivedMembers,
  getMemberWithRelations,
  restoreMember,
  searchMembers,
  updateMember,
} from '../../server/functions/members'
import { PERMISSION_DENIED } from '../../server/functions/_authGuard'

const OWN = uuid(1)
const OTHER = uuid(2)

const member = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id,
  name,
  email: `${id.slice(-1)}@example.test`,
  phone: '09000000000',
  prayer_needs: 'private note',
  photo_url: null,
  discipler_id: null,
  is_archived: false,
  ...over,
})

const seed = () =>
  db.reset({
    members: [
      member(OWN, 'Testa Own'),
      member(OTHER, 'Testa Other'),
      member(uuid(3), 'Testa Archived', { is_archived: true }),
    ],
  })

beforeEach(() => {
  seed()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('member reads', () => {
  it('gives the limited view of another member without members.read', async () => {
    const { accessToken } = signIn({ memberId: OWN })
    const other = await getMemberWithRelations({ data: { accessToken, id: OTHER } })
    expect(other).toMatchObject({ id: OTHER, name: 'Testa Other', discipler: null })
    for (const hidden of ['email', 'phone', 'prayer_needs']) expect(other).not.toHaveProperty(hidden)

    const [found] = await searchMembers({ data: { accessToken, query: 'Other' } })
    expect(found).not.toHaveProperty('email')
  })

  it('does not match on a hidden field without members.read', async () => {
    const { accessToken } = signIn({ memberId: OWN })
    await expect(searchMembers({ data: { accessToken, query: 'example' } })).resolves.toEqual([])
  })

  it('gives the full row for the own record and to members.read', async () => {
    const owner = signIn({ memberId: OWN })
    await expect(getMemberWithRelations({ data: { accessToken: owner.accessToken, id: OWN } })).resolves.toMatchObject({
      prayer_needs: 'private note',
    })
    const staff = signIn({ permissions: ['members.read'] })
    await expect(getMemberWithRelations({ data: { accessToken: staff.accessToken, id: OTHER } })).resolves.toMatchObject(
      { prayer_needs: 'private note' },
    )
  })

  it('gives an unlinked account nothing', async () => {
    const { accessToken } = signIn()
    await expect(getMemberWithRelations({ data: { accessToken, id: OTHER } })).resolves.toBeNull()
    await expect(searchMembers({ data: { accessToken, query: 'Testa' } })).resolves.toEqual([])
    await expect(getAllMembersLite({ data: { accessToken } })).resolves.toEqual([])
    expect(db.calls().filter((c) => c.table === 'members')).toEqual([])
  })

  it('leaves archived members out of search and the dropdown list', async () => {
    const { accessToken } = signIn({ permissions: ['members.read'] })
    const lite = await getAllMembersLite({ data: { accessToken } })
    expect(lite.map((m) => m.name)).toEqual(['Testa Other', 'Testa Own'])
    const found = await searchMembers({ data: { accessToken, query: 'Testa' } })
    expect(found.map((m) => m.name)).toEqual(['Testa Other', 'Testa Own'])
  })

  it('lists archived members only to a caller who can restore them', async () => {
    const readOnly = signIn({ permissions: ['members.read'] })
    await expect(getArchivedMembers({ data: { accessToken: readOnly.accessToken } })).resolves.toEqual([])
    const staff = signIn({ permissions: ['members.read', 'members.write'] })
    await expect(getArchivedMembers({ data: { accessToken: staff.accessToken } })).resolves.toHaveLength(1)
  })
})

describe('updateMember', () => {
  const rename = (accessToken: string, id: string) =>
    updateMember({ data: { accessToken, id, updates: { name: 'Testa Renamed' } } })

  it.each([
    ['neither permission', []],
    ['members.read only', ['members.read']],
    ['members.write only', ['members.write']],
  ])('refuses a change to another member with %s', async (_label, permissions) => {
    const { accessToken } = signIn({ memberId: OWN, permissions })
    await expect(rename(accessToken, OTHER)).rejects.toThrow(PERMISSION_DENIED)
    expect(db.writes()).toEqual([])
  })

  it('saves only the sent fields with members.read and members.write', async () => {
    const { accessToken } = signIn({ permissions: ['members.read', 'members.write'] })
    await rename(accessToken, OTHER)
    const [write] = db.writes()
    expect(write.payload).toMatchObject({ name: 'Testa Renamed' })
    // Schema defaults are never written on a partial update.
    expect(write.payload).not.toHaveProperty('discipleship_stage')
    expect(write.payload).not.toHaveProperty('membership_status')
    expect(db.rows('members').find((m) => m.id === OWN)!.name).toBe('Testa Own')
  })

  it('lets a member change their own photo and nothing else', async () => {
    const { accessToken } = signIn({ memberId: OWN })
    await updateMember({ data: { accessToken, id: OWN, updates: { photo_url: 'photo.png' } } })
    expect(db.rows('members').find((m) => m.id === OWN)!.photo_url).toBe('photo.png')
    await expect(rename(accessToken, OWN)).rejects.toThrow(PERMISSION_DENIED)
    await expect(
      updateMember({ data: { accessToken, id: OTHER, updates: { photo_url: 'photo.png' } } }),
    ).rejects.toThrow(PERMISSION_DENIED)
  })
})

describe('member writes', () => {
  it('creates, archives, restores and deletes with the permissions', async () => {
    const { accessToken } = signIn({ permissions: ['members.read', 'members.write', 'members.delete'] })
    const created = await createMember({ data: { accessToken, name: 'Testa New' } as never })
    const row = () => db.rows('members').find((m) => m.id === created.id)

    await archiveMember({ data: { accessToken, id: created.id } })
    expect(row()!.is_archived).toBe(true)
    await restoreMember({ data: { accessToken, id: created.id } })
    expect(row()!.is_archived).toBe(false)
    await deleteMember({ data: { accessToken, id: created.id } })
    expect(row()).toBeUndefined()
  })

  it('rejects a short name', async () => {
    const { accessToken } = signIn({ permissions: ['members.write'] })
    await expect(createMember({ data: { accessToken, name: 'A' } as never })).rejects.toThrow('Validation failed')
  })

  it('refuses a caller without the permission', async () => {
    const { accessToken } = signIn({ permissions: ['members.read'] })
    const calls = [
      () => createMember({ data: { accessToken, name: 'Testa New' } as never }),
      () => archiveMember({ data: { accessToken, id: OTHER } }),
      () => restoreMember({ data: { accessToken, id: OTHER } }),
      () => deleteMember({ data: { accessToken, id: OTHER } }),
    ]
    for (const call of calls) await expect(call()).rejects.toThrow(PERMISSION_DENIED)
    expect(db.writes()).toEqual([])
  })
})
