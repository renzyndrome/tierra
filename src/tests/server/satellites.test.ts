// Handler tests for src/server/functions/satellites.ts with the real auth
// guard over a fake database.

import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('@tanstack/react-start', async () => (await import('../helpers/serverFnMock')).reactStartMock)
vi.mock('../../lib/supabase', async () => (await import('../helpers/fakeSupabase')).supabaseModuleMock)

import { db, signIn, uuid } from '../helpers/fakeSupabase'
import { addSatellite, deleteSatellite, getSatellites } from '../../server/functions/satellites'
import { PERMISSION_DENIED } from '../../server/functions/_authGuard'

const SATELLITE = uuid(1)
const admin = () => signIn({ role: 'admin' }).accessToken

const seed = (extra: Record<string, Record<string, unknown>[]> = {}) =>
  db.reset(
    {
      satellites: [
        { id: SATELLITE, name: 'Site B', is_active: true },
        { id: uuid(2), name: 'Site A', is_active: false },
      ],
      ...extra,
    },
    { unique: { satellites: ['name'] } },
  )

beforeEach(() => {
  seed()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('satellites', () => {
  it('lists active satellites without a session, all in name order on request', async () => {
    expect((await getSatellites({ data: undefined })).map((s) => s.name)).toEqual(['Site B'])
    expect((await getSatellites({ data: true })).map((s) => s.name)).toEqual(['Site A', 'Site B'])
  })

  it('adds a satellite and refuses a duplicate name', async () => {
    const accessToken = admin()
    await addSatellite({ data: { accessToken, name: 'Site C' } })
    expect(db.rows('satellites')).toHaveLength(3)
    await expect(addSatellite({ data: { accessToken, name: 'Site C' } })).rejects.toThrow('already exists')
  })

  it('deletes an empty satellite', async () => {
    await deleteSatellite({ data: { accessToken: admin(), id: SATELLITE } })
    expect(db.rows('satellites')).toHaveLength(1)
  })

  it.each(['members', 'cell_groups'])('keeps a satellite that still has %s', async (table) => {
    seed({ [table]: [{ id: uuid(5), satellite_id: SATELLITE }] })
    await expect(deleteSatellite({ data: { accessToken: admin(), id: SATELLITE } })).rejects.toThrow()
    expect(db.rows('satellites')).toHaveLength(2)
  })

  it('refuses a caller without satellites.write', async () => {
    const { accessToken } = signIn({ permissions: ['members.write'] })
    await expect(addSatellite({ data: { accessToken, name: 'Site C' } })).rejects.toThrow(PERMISSION_DENIED)
    await expect(deleteSatellite({ data: { accessToken, id: SATELLITE } })).rejects.toThrow(PERMISSION_DENIED)
    expect(db.writes()).toEqual([])
  })
})
