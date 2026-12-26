// publicCheckIn repeat window and token handling over a fake database.
// Matching rules are covered in publicCheckIn.test.ts.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

vi.mock('@tanstack/react-start', async () => (await import('../helpers/serverFnMock')).reactStartMock)
vi.mock('../../lib/supabase', async () => (await import('../helpers/fakeSupabase')).supabaseModuleMock)

import { db, signIn, uuid } from '../helpers/fakeSupabase'
import { publicCheckIn } from '../../server/functions/attendance'
import { REPEAT_CHECKIN_WINDOW_MINUTES } from '../../lib/checkin'

const SESSION = uuid(1)
const MEMBER = uuid(2)
const START = new Date('2026-12-27T02:00:00Z')

const seed = () =>
  db.reset(
    {
      service_sessions: [{ id: SESSION, qr_token: 'good-token', is_open: true, session_date: '2999-01-01' }],
      members: [{ id: MEMBER, name: 'Testa Sample', phone: null, email: null, is_archived: false }],
      attendance_records: [],
    },
    {
      unique: { attendance_records: ['session_id', 'member_id'] },
      defaults: { attendance_records: () => ({ checked_in_at: new Date().toISOString() }) },
    },
  )

const checkIn = (name: string, qrToken = 'good-token', accessToken?: string) =>
  publicCheckIn({ data: { qrToken, name, accessToken } })

const minutesLater = (minutes: number) => vi.setSystemTime(new Date(START.getTime() + minutes * 60_000))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(START)
  seed()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('publicCheckIn repeat', () => {
  it('does not double a guest inside the window', async () => {
    await checkIn('Guest Example')
    minutesLater(REPEAT_CHECKIN_WINDOW_MINUTES - 1)
    await expect(checkIn('Guest Example')).resolves.toMatchObject({ status: 'already_checked_in' })
    expect(db.rows('attendance_records')).toHaveLength(1)
  })

  it('records the same guest name again after the window', async () => {
    await checkIn('Guest Example')
    minutesLater(REPEAT_CHECKIN_WINDOW_MINUTES + 1)
    await expect(checkIn('Guest Example')).resolves.toMatchObject({ status: 'checked_in' })
    expect(db.rows('attendance_records')).toHaveLength(2)
  })

  it('never doubles a matched member, window or not', async () => {
    await checkIn('Testa Sample')
    minutesLater(60)
    await expect(checkIn('Testa Sample')).resolves.toMatchObject({ status: 'already_checked_in' })
    expect(db.rows('attendance_records')).toHaveLength(1)
  })

  it('never doubles a signed-in member', async () => {
    const { accessToken } = signIn({ memberId: MEMBER })
    await expect(checkIn('', 'good-token', accessToken)).resolves.toMatchObject({ status: 'checked_in' })
    await expect(checkIn('', 'good-token', accessToken)).resolves.toMatchObject({ status: 'already_checked_in' })
    expect(db.rows('attendance_records')).toEqual([
      expect.objectContaining({ member_id: MEMBER, checkin_method: 'qr_self' }),
    ])
  })
})

describe('publicCheckIn token', () => {
  it('refuses an unknown session token and records nothing', async () => {
    await expect(checkIn('Guest Example', 'unknown-token')).rejects.toThrow('This check-in link is invalid.')
    expect(db.writes()).toEqual([])
  })
})
