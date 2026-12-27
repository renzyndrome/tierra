// Registration decisions with the real auth guard over a fake database.

import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('@tanstack/react-start', async () => (await import('../helpers/serverFnMock')).reactStartMock)
vi.mock('../../lib/supabase', async () => (await import('../helpers/fakeSupabase')).supabaseModuleMock)

import { db, signIn, uuid } from '../helpers/fakeSupabase'
import {
  exportRegistrations,
  getRegistrations,
  linkRegistration,
  rejectRegistration,
  removeMemberDevice,
} from '../../server/functions/memberRegistrationAdmin'
import { REGISTRATION_ALREADY_RESOLVED } from '../../lib/registrationReview'
import { PERMISSION_DENIED } from '../../server/functions/_authGuard'

const REG = uuid(1)
const MEMBER = uuid(2)
const DEVICE = uuid(3)

const seed = (status = 'pending') =>
  db.reset({
    member_registrations: [
      {
        id: REG, status, device_id: DEVICE, first_name: 'Testa', last_name: 'Sample', birthday_month: 3,
        birthday_day: 5, birth_year: 1990, phone: '09170000000', email: 'testa@example.com', satellite_id: null,
        cell_group_id: null, discipler_name: null, ministry_ids: [], year_joined: null, matched_member_id: null,
      },
    ],
    members: [{ id: MEMBER, name: 'Testa Sample', phone: null, email: null, discipler_id: null, is_archived: false }],
    member_devices: [{ id: DEVICE, member_id: null, revoked_at: null }],
    attendance_records: [
      { id: uuid(10), session_id: uuid(20), device_id: DEVICE, member_id: null, match_status: 'pending', raw_name: 'Testa Sample' },
      { id: uuid(11), session_id: uuid(21), device_id: DEVICE, member_id: null, match_status: 'pending', raw_name: 'Testa Sample' },
      { id: uuid(12), session_id: uuid(21), device_id: null, member_id: MEMBER, match_status: 'confirmed' },
    ],
  })

const link = (accessToken: string, fields: 'phone'[] = []) =>
  linkRegistration({ data: { accessToken, registrationId: REG, memberId: MEMBER, fields } })
const row = (table: string, id: string) => db.rows(table).find((r) => r.id === id)!

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('linkRegistration', () => {
  it('needs members.write', async () => {
    seed()
    const { accessToken } = signIn({ permissions: ['cell_groups.write', 'members.read'] })
    await expect(link(accessToken)).rejects.toThrow(PERMISSION_DENIED)
    expect(db.writes()).toEqual([])
  })

  it.each(['linked', 'rejected'])('refuses a %s registration', async (status) => {
    seed(status)
    const { accessToken } = signIn({ role: 'admin' })
    await expect(link(accessToken)).rejects.toThrow(REGISTRATION_ALREADY_RESOLVED)
    expect(db.writes()).toEqual([])
  })

  it('links the phone and moves its check-ins', async () => {
    seed()
    const { accessToken, userId } = signIn({ role: 'admin' })
    await expect(link(accessToken, ['phone'])).resolves.toEqual({ memberId: MEMBER, notice: null })
    expect(row('member_registrations', REG)).toMatchObject({
      status: 'linked', matched_member_id: MEMBER, resolved_by: userId,
    })
    expect(row('member_devices', DEVICE).member_id).toBe(MEMBER)
    expect(row('members', MEMBER)).toMatchObject({ phone: '09170000000', email: null })
    expect(row('attendance_records', uuid(10))).toMatchObject({
      member_id: MEMBER, match_status: 'confirmed', matched_by: userId,
    })
    expect(row('attendance_records', uuid(11))).toMatchObject({ member_id: null, match_status: 'ignored' })
  })

  it('leaves check-ins of another name untouched', async () => {
    seed()
    for (const r of db.rows('attendance_records').slice(0, 2)) r.raw_name = 'Other Person'
    const { accessToken } = signIn({ role: 'admin' })
    await link(accessToken)
    for (const id of [uuid(10), uuid(11)]) {
      expect(row('attendance_records', id)).toMatchObject({ member_id: null, match_status: 'pending' })
    }
  })

  it('refuses a phone linked to another record, with no writes', async () => {
    seed()
    db.rows('member_devices')[0].member_id = uuid(90)
    const { accessToken } = signIn({ role: 'admin' })
    await expect(link(accessToken, ['phone'])).rejects.toThrow('Phone already linked. Reload the list.')
    expect(db.writes()).toEqual([])
  })

  it('returns to the queue when the phone is linked in the meantime', async () => {
    seed()
    db.after('member_registrations', 'update', () => (db.rows('member_devices')[0].member_id = uuid(90)))
    const { accessToken } = signIn({ role: 'admin' })
    await expect(link(accessToken)).rejects.toThrow('Phone already linked. Reload the list.')
    expect(row('member_registrations', REG).status).toBe('pending')
    expect(row('member_devices', DEVICE).member_id).toBe(uuid(90))
  })

  it('returns the registration to the queue when the record write fails', async () => {
    seed()
    db.fail('members', 'update')
    const { accessToken } = signIn({ role: 'admin' })
    await expect(link(accessToken, ['phone'])).rejects.toThrow('Registration not linked. Retry.')
    expect(row('member_registrations', REG).status).toBe('pending')
    expect(row('member_devices', DEVICE).member_id).toBeNull()
  })
})

describe('rejectRegistration', () => {
  it('rejects with a note and leaves the phone unlinked', async () => {
    seed()
    const { accessToken } = signIn({ role: 'admin' })
    await rejectRegistration({ data: { accessToken, registrationId: REG, note: 'Test entry' } })
    expect(row('member_registrations', REG)).toMatchObject({ status: 'rejected', note: 'Test entry' })
    expect(row('member_devices', DEVICE).member_id).toBeNull()
  })
})

describe('getRegistrations', () => {
  it('needs cell_groups.write', async () => {
    seed()
    const { accessToken } = signIn({ permissions: ['members.write'] })
    await expect(getRegistrations({ data: { accessToken, status: 'pending', page: 0 } })).rejects.toThrow(
      PERMISSION_DENIED,
    )
  })

  it('returns pending rows with fresh candidates', async () => {
    seed()
    const { accessToken } = signIn({ role: 'admin' })
    const page = await getRegistrations({ data: { accessToken, status: 'pending', page: 0 } })
    expect(page.pendingCount).toBe(1)
    expect(page.items[0].candidates[0]).toMatchObject({ id: MEMBER, already_linked: false })
  })
})

describe('discipler candidates', () => {
  it('returns un-archived record matches for the typed name', async () => {
    seed()
    db.rows('member_registrations')[0].discipler_name = 'Guide Person'
    db.rows('members').push(
      { id: uuid(30), name: 'Guide Person', satellite_id: null, is_archived: false },
      { id: uuid(31), name: 'Guide Person', satellite_id: null, is_archived: true },
    )
    const { accessToken } = signIn({ role: 'admin' })
    const page = await getRegistrations({ data: { accessToken, status: 'pending', page: 0 } })
    expect(page.items[0].discipler_candidates).toEqual([
      { id: uuid(30), name: 'Guide Person', satellite_name: null, score: 1 },
    ])
  })
})

describe('removeMemberDevice', () => {
  it('sets revoked_at once', async () => {
    seed()
    db.rows('member_devices')[0].member_id = MEMBER
    const { accessToken } = signIn({ role: 'admin' })
    const remove = () => removeMemberDevice({ data: { accessToken, memberId: MEMBER, deviceId: DEVICE } })
    await remove()
    expect(row('member_devices', DEVICE).revoked_at).toBeTruthy()
    await expect(remove()).rejects.toThrow('Phone already removed.')
  })
})

describe('exportRegistrations', () => {
  const row = (id: string, status: string, extra: Record<string, unknown> = {}) => ({
    id, status, device_id: null, first_name: 'Testa', last_name: `Sample ${status}`, birthday_month: 3, birthday_day: 5,
    birth_year: 1990, phone: '09170000000', email: `${status}@example.com`, satellite_id: null, cell_group_id: null,
    discipler_name: null, ministry_ids: [], year_joined: null, matched_member_id: null, auto_linked: false,
    created_at: '2026-12-27T02:00:00Z', ...extra,
  })

  beforeEach(() => {
    db.reset({
      member_registrations: [
        row(uuid(31), 'pending'),
        row(uuid(32), 'linked', { matched_member_id: MEMBER, auto_linked: true, created_at: '2026-12-27T03:00:00Z' }),
        row(uuid(33), 'rejected', { created_at: '2026-12-27T04:00:00Z' }),
      ],
      members: [{ id: MEMBER, name: 'Testa Sample' }],
      satellites: [],
      cell_groups: [],
    })
  })

  it('lists pending and linked rows, not rejected ones', async () => {
    const { rows } = await exportRegistrations({ data: { accessToken: signIn({ role: 'admin' }).accessToken } })
    expect(rows.map((r) => r[2])).toEqual(['pending@example.com', 'linked@example.com'])
    expect(rows[0].slice(4, 7)).toEqual(['Under review', '', ''])
    expect(rows[1].slice(4, 7)).toEqual(['Linked', 'Automatic', 'Testa Sample'])
    expect(rows[1][9]).toBe('2026-12-27')
  })

  it('refuses a role with no member write permission', async () => {
    await expect(exportRegistrations({ data: { accessToken: signIn({ permissions: ['cell_groups.write', 'members.read'] }).accessToken } })).rejects.toThrow(PERMISSION_DENIED)
  })
})
