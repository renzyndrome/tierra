// Handler tests for src/server/functions/ministries.ts with the real auth
// guard over a fake database.

import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('@tanstack/react-start', async () => (await import('../helpers/serverFnMock')).reactStartMock)
vi.mock('../../lib/supabase', async () => (await import('../helpers/fakeSupabase')).supabaseModuleMock)

import { db, signIn, uuid } from '../helpers/fakeSupabase'
import {
  addMemberToMinistry,
  createMinistry,
  deleteMinistry,
  getAllMinistries,
  removeMemberFromMinistry,
  updateMemberMinistryRole,
  updateMinistry,
} from '../../server/functions/ministries'
import { PERMISSION_DENIED } from '../../server/functions/_authGuard'

const MINISTRY = uuid(1)
const MEMBER = uuid(2)
const link = { memberId: MEMBER, ministryId: MINISTRY }

const writer = () => signIn({ permissions: ['ministries.write', 'ministries.delete'] }).accessToken

beforeEach(() => {
  db.reset({
    ministries: [
      { id: MINISTRY, name: 'Worship', is_active: true },
      { id: uuid(3), name: 'Ushers', is_active: false },
    ],
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('ministries', () => {
  it('lists active ministries by default, all on request', async () => {
    const { accessToken } = signIn()
    expect((await getAllMinistries({ data: { accessToken } })).map((m) => m.name)).toEqual(['Worship'])
    expect(await getAllMinistries({ data: { accessToken, activeOnly: false } })).toHaveLength(2)
  })

  it('refuses a list request with no valid session', async () => {
    await expect(getAllMinistries({ data: { accessToken: 'bad' } })).rejects.toThrow('Invalid or expired session')
  })

  it('creates, updates and deletes', async () => {
    const accessToken = writer()
    const created = await createMinistry({ data: { accessToken, name: 'Media' } })
    await updateMinistry({ data: { accessToken, id: created.id, updates: { name: 'Media Team' } } })
    expect(db.rows('ministries').find((m) => m.id === created.id)!.name).toBe('Media Team')
    await deleteMinistry({ data: { accessToken, id: created.id } })
    expect(db.rows('ministries')).toHaveLength(2)
  })

  it('adds, changes, removes and reactivates a membership', async () => {
    const accessToken = writer()
    const add = () => addMemberToMinistry({ data: { accessToken, ...link } })
    await expect(add()).resolves.toMatchObject({ role: 'volunteer', is_active: true })
    await expect(add()).rejects.toThrow('Member is already in this ministry')

    await updateMemberMinistryRole({ data: { accessToken, ...link, role: 'head' } })
    expect(db.rows('member_ministries')[0].role).toBe('head')

    await removeMemberFromMinistry({ data: { accessToken, ...link } })
    expect(db.rows('member_ministries')[0]).toMatchObject({ is_active: false, left_at: expect.any(String) })

    await add()
    expect(db.rows('member_ministries')).toEqual([expect.objectContaining({ is_active: true, left_at: null })])
  })

  it('refuses every write without the permission', async () => {
    const { accessToken } = signIn({ permissions: ['members.write'] })
    const calls = [
      () => createMinistry({ data: { accessToken, name: 'Media' } }),
      () => updateMinistry({ data: { accessToken, id: MINISTRY, updates: { name: 'Media' } } }),
      () => deleteMinistry({ data: { accessToken, id: MINISTRY } }),
      () => addMemberToMinistry({ data: { accessToken, ...link } }),
      () => removeMemberFromMinistry({ data: { accessToken, ...link } }),
      () => updateMemberMinistryRole({ data: { accessToken, ...link, role: 'head' } }),
    ]
    for (const call of calls) await expect(call()).rejects.toThrow(PERMISSION_DENIED)
    expect(db.writes()).toEqual([])
  })
})
