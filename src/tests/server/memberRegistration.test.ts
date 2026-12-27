// Member self-registration and remembered phones over a fake database.

import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('@tanstack/react-start', async () => (await import('../helpers/serverFnMock')).reactStartMock)
vi.mock('../../lib/supabase', async () => (await import('../helpers/fakeSupabase')).supabaseModuleMock)

import { db, uuid } from '../helpers/fakeSupabase'
import {
  getCheckinDevice,
  getRegistrationOptions,
  submitRegistration,
} from '../../server/functions/memberRegistration'
import { publicCheckIn } from '../../server/functions/attendance'
import { hashDeviceKey } from '../../lib/deviceKey'

const SESSION = uuid(1)
const MEMBER = uuid(2)
const SATELLITE = uuid(3)
const CIRCLE = uuid(4)
const MINISTRY = uuid(5)
const KEY = 'a'.repeat(43)
const OTHER_KEY = 'b'.repeat(43)

const member = (over: Record<string, unknown> = {}) => ({
  id: MEMBER,
  name: 'Testa Sample',
  first_name: 'Testa',
  email: null,
  phone: null,
  birthday: '1990-03-14',
  satellite_id: SATELLITE,
  is_archived: false,
  ...over,
})

const seed = (members = [member()]) =>
  db.reset(
    {
      service_sessions: [{ id: SESSION, qr_token: 't', is_open: true, session_date: '2999-01-01' }],
      members,
      attendance_records: [],
      member_devices: [],
      member_registrations: [],
      satellites: [{ id: SATELLITE, name: 'Site A', is_active: true, address: 'Private' }],
      cell_groups: [{ id: CIRCLE, name: 'Circle A', satellite_id: SATELLITE, is_active: true, is_team: false }],
      ministries: [{ id: MINISTRY, name: 'Ministry A', is_active: true, description: 'Private' }],
    },
    {
      unique: { attendance_records: ['session_id', 'member_id'], member_devices: ['key_hash'] },
      defaults: {
        attendance_records: () => ({ member_id: null, checked_in_at: new Date().toISOString() }),
        member_devices: () => ({ member_id: null, revoked_at: null }),
        member_registrations: () => ({ created_at: new Date().toISOString() }),
      },
    },
  )

const form = {
  firstName: 'Testa',
  lastName: 'Sample',
  birthdayMonth: 3,
  birthdayDay: 14,
  birthYear: 1990,
  phone: '09170000001',
  email: 'testa@example.com',
  satelliteId: SATELLITE,
  cellGroupId: CIRCLE,
  ministryIds: [MINISTRY],
}

const register = (over: Record<string, unknown> = {}, deviceKey = KEY) =>
  submitRegistration({ data: { qrToken: 't', deviceKey, form: { ...form, ...over } as never } })
const state = (deviceKey = KEY) => getCheckinDevice({ data: { qrToken: 't', deviceKey } })
const checkIn = (over: Record<string, unknown>) => publicCheckIn({ data: { qrToken: 't', deviceKey: KEY, ...over } })

beforeEach(() => {
  seed()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('publicCheckIn with a phone key', () => {
  it('stores only the hash and marks the row with the device', async () => {
    await checkIn({ name: 'Guest Example', invitedBy: 'Inviter' })
    const [device] = db.rows('member_devices')
    expect(device.key_hash).toBe(await hashDeviceKey(KEY))
    expect(JSON.stringify(device)).not.toContain(KEY)
    expect(device.last_seen_at).toBeTruthy()
    expect(db.rows('attendance_records')[0]).toMatchObject({
      device_id: device.id,
      is_first_timer: false,
      invited_by: null,
    })
  })

  it('stores the first-timer tick and inviter', async () => {
    await checkIn({ name: 'Guest Example', invitedBy: 'Inviter', firstTimer: true })
    expect(db.rows('attendance_records')[0]).toMatchObject({ is_first_timer: true, invited_by: 'Inviter' })
  })

  it('ignores a revoked phone', async () => {
    await checkIn({ name: 'Guest Example' })
    db.rows('member_devices')[0].revoked_at = new Date().toISOString()
    db.rows('member_devices')[0].member_id = MEMBER
    await expect(state()).resolves.toEqual({ state: 'revoked' })
    await checkIn({ name: 'Second Guest' })
    expect(db.rows('attendance_records')[1].device_id).toBeUndefined()
    await expect(checkIn({ oneTap: true })).rejects.toThrow('Phone not recognised.')
  })

  it('checks a remembered phone in with one tap and the first name only', async () => {
    await register()
    await expect(state()).resolves.toEqual({ state: 'linked', firstName: 'Testa' })
    await expect(checkIn({ oneTap: true })).resolves.toMatchObject({
      status: 'checked_in',
      displayName: 'Testa',
      recordId: '',
    })
    expect(db.rows('attendance_records')[0]).toMatchObject({ member_id: MEMBER, match_status: 'auto_matched' })
    await expect(checkIn({ oneTap: true })).resolves.toMatchObject({
      status: 'already_checked_in',
      displayName: 'Testa',
    })
    expect(db.rows('attendance_records')).toHaveLength(1)
  })

  it('refuses one tap from an unknown phone and saves no phone', async () => {
    await expect(checkIn({ oneTap: true })).rejects.toThrow('Phone not recognised.')
    await expect(state()).resolves.toEqual({ state: 'new' })
    expect(db.rows('member_devices')).toHaveLength(0)
  })
})

describe('submitRegistration', () => {
  it('links one proven record and only the earlier check-ins under the name', async () => {
    await checkIn({ name: 'Somebody Typed' })
    db.rows('attendance_records').push({
      id: uuid(70), session_id: uuid(71), device_id: db.rows('member_devices')[0].id,
      member_id: null, match_status: 'pending', raw_name: 'Testa Sample',
    })
    await expect(register()).resolves.toEqual({ status: 'linked' })
    expect(db.rows('member_registrations')[0]).toMatchObject({
      status: 'linked',
      auto_linked: true,
      matched_member_id: MEMBER,
      session_id: SESSION,
    })
    expect(db.rows('member_devices')[0].member_id).toBe(MEMBER)
    expect(db.rows('attendance_records')[0]).toMatchObject({ member_id: null, match_status: 'pending' })
    expect(db.rows('attendance_records')[1]).toMatchObject({ member_id: MEMBER, match_status: 'confirmed' })
  })

  it('stays pending without a proof and answers with the status only', async () => {
    await expect(register({ birthdayDay: 15 })).resolves.toEqual({ status: 'pending' })
    expect(db.rows('member_registrations')[0]).toMatchObject({ status: 'pending', top_score: 0.85 })
    expect(db.rows('member_devices')[0].member_id).toBeNull()
    await expect(state()).resolves.toEqual({ state: 'pending' })
  })

  it('stays pending when only the birth year differs', async () => {
    await expect(register({ birthYear: 1991 })).resolves.toEqual({ status: 'pending' })
  })

  it('requires a birth year', async () => {
    await expect(register({ birthYear: undefined })).rejects.toThrow('Birth year required.')
    expect(db.rows('member_registrations')).toHaveLength(0)
  })

  it('answers the same whether the typed discipler exists or not', async () => {
    const known = await register({ birthdayDay: 15, disciplerName: 'Testa Sample' })
    seed()
    await expect(register({ birthdayDay: 15, disciplerName: 'Nobody Listed' })).resolves.toEqual(known)
  })

  it('stays pending for two passing records or an archived one', async () => {
    seed([member(), member({ id: uuid(9) })])
    await expect(register()).resolves.toEqual({ status: 'pending' })
    seed([member({ is_archived: true })])
    await expect(register()).resolves.toEqual({ status: 'pending' })
  })

  it('sends a second phone of a linked record to review', async () => {
    await register()
    await expect(register({}, OTHER_KEY)).resolves.toEqual({ status: 'pending' })
    expect(db.rows('member_devices').map((d) => d.member_id)).toEqual([MEMBER, null])
  })

  it('links a second phone once the first is removed', async () => {
    await register()
    db.rows('member_devices')[0].revoked_at = new Date().toISOString()
    await expect(register({}, OTHER_KEY)).resolves.toEqual({ status: 'linked' })
  })

  it('sends a record with an account to review', async () => {
    db.rows('user_profiles').push({ id: uuid(40), member_id: MEMBER })
    await expect(register()).resolves.toEqual({ status: 'pending' })
    expect(db.rows('member_devices')[0].member_id).toBeNull()
  })

  it('stops auto-linking a record after repeated attempts from other phones', async () => {
    await register({ birthdayDay: 1 }, 'c'.repeat(43))
    await register({ birthdayDay: 2 }, 'd'.repeat(43))
    await expect(register()).resolves.toEqual({ status: 'pending' })
  })

  it('closes a service at the registration cap', async () => {
    for (let i = 0; i < 150; i++) {
      db.rows('member_registrations').push({ id: uuid(200 + i), session_id: SESSION, created_at: new Date().toISOString() })
    }
    await expect(register()).rejects.toThrow('Registration closed for this service. Retry later.')
    expect(db.rows('member_devices')).toHaveLength(0)
  })

  it('stays pending when the phone was linked in the meantime', async () => {
    const claimed = uuid(41)
    db.rows('member_devices').push({ id: uuid(42), key_hash: await hashDeviceKey(KEY), member_id: null, revoked_at: null })
    db.after('member_registrations', 'insert', () => (db.rows('member_devices')[0].member_id = claimed))
    await expect(register()).resolves.toEqual({ status: 'pending' })
    expect(db.rows('member_devices')[0].member_id).toBe(claimed)
  })

  it('refuses a linked phone, a second pending form and a fourth attempt', async () => {
    await register()
    await expect(register()).rejects.toThrow('Phone already set up.')
    seed([])
    await register()
    await expect(register()).rejects.toThrow('Registration under review.')
    for (let i = 0; i < 2; i++) {
      db.rows('member_registrations').forEach((r) => (r.status = 'rejected'))
      await register()
    }
    db.rows('member_registrations').forEach((r) => (r.status = 'rejected'))
    await expect(register()).rejects.toThrow('Daily limit reached.')
  })

  it('refuses a circle from another satellite and an unknown token', async () => {
    db.rows('cell_groups')[0].satellite_id = uuid(8)
    await expect(register()).rejects.toThrow('Quest Circle unavailable.')
    await expect(
      submitRegistration({ data: { qrToken: 'x', deviceKey: KEY, form: form as never } }),
    ).rejects.toThrow('Check-in link invalid.')
    expect(db.rows('member_registrations')).toHaveLength(0)
  })
})

describe('getRegistrationOptions', () => {
  it('refuses a closed service', async () => {
    db.rows('service_sessions')[0].is_open = false
    await expect(getRegistrationOptions({ data: { qrToken: 't' } })).rejects.toThrow('Check-in for this service is closed.')
  })

  it('returns only ids and names', async () => {
    await expect(getRegistrationOptions({ data: { qrToken: 't' } })).resolves.toEqual({
      satellites: [{ id: SATELLITE, name: 'Site A', circles: [{ id: CIRCLE, name: 'Circle A' }] }],
      ministries: [{ id: MINISTRY, name: 'Ministry A' }],
    })
  })
})
