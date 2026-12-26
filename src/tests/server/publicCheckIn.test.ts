// Tests for the public check-in server functions with a scripted fake admin
// client: inserts are recorded and reads come from the per-test state.

import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    let validate = (input: unknown) => input
    const builder = {
      inputValidator(fn: (input: unknown) => unknown) {
        validate = fn
        return builder
      },
      handler(fn: (ctx: { data: unknown }) => unknown) {
        return async ({ data }: { data: unknown }) => fn({ data: validate(data) })
      },
    }
    return builder
  },
}))

vi.mock('../../lib/supabase', () => ({ createServerAdminClient: vi.fn() }))

import { createServerAdminClient } from '../../lib/supabase'
import { getCheckinSession, publicCheckIn } from '../../server/functions/attendance'

interface Row {
  raw_name: string | null
  member_id: string | null
  match_status: string
  session_id?: string
}

let sessionError: { code: string } | null
let members: { id: string; name: string; phone: string | null; email: string | null; satellite_id: null }[]
let records: Row[]

function fakeClient() {
  return {
    rpc: async () => ({ data: [], error: null }),
    from(table: string) {
      const filters: ((r: Row) => boolean)[] = []
      let inserted: Row | null = null
      const respond = () => {
        if (table === 'service_sessions') {
          return sessionError
            ? { data: null, error: sessionError }
            : {
                data: { id: 's1', is_open: true, session_date: '2999-01-01', title: null },
                error: null,
              }
        }
        if (table === 'members') return { data: members, error: null }
        if (inserted) {
          const row = inserted
          const taken = records.some(
            (r) => r.member_id === row.member_id && (r.session_id ?? 's1') === row.session_id,
          )
          if (row.member_id && taken) {
            return { data: null, error: { code: '23505' } }
          }
          records = [...records, row]
          return { data: { id: `rec-${records.length}` }, error: null }
        }
        return { data: records.filter((r) => filters.every((f) => f(r))), error: null }
      }
      const builder: Record<string, unknown> = {}
      for (const m of ['select', 'not', 'gte', 'order', 'range', 'single']) builder[m] = () => builder
      builder.eq = (col: keyof Row, value: string) => {
        // Rows without a session_id belong to the session under test.
        if (table === 'attendance_records') {
          filters.push((r) => (col === 'session_id' ? (r.session_id ?? 's1') : r[col]) === value)
        }
        return builder
      }
      builder.neq = (col: keyof Row, value: string) => {
        filters.push((r) => r[col] !== value)
        return builder
      }
      builder.insert = (row: Row) => {
        inserted = row
        return builder
      }
      builder.then = (resolve: (v: unknown) => void) => resolve(respond())
      return builder
    },
  }
}

const member = (id: string, name: string, phone: string | null = null) => ({
  id,
  name,
  phone,
  email: null,
  satellite_id: null,
})

const checkIn = (name: string, phone?: string) =>
  publicCheckIn({ data: { qrToken: 't', name, phone } })

beforeEach(() => {
  sessionError = null
  members = []
  records = []
  vi.mocked(createServerAdminClient).mockImplementation(() => fakeClient() as never)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('getCheckinSession', () => {
  it('returns null only when the token is not found', async () => {
    sessionError = { code: 'PGRST116' }
    await expect(getCheckinSession({ data: { qrToken: 't' } })).resolves.toBeNull()
  })

  it('throws on a database error', async () => {
    sessionError = { code: '57014' }
    await expect(getCheckinSession({ data: { qrToken: 't' } })).rejects.toThrow(
      'Check-in page failed to load. Retry.',
    )
  })
})

describe('publicCheckIn', () => {
  it('does not report an invalid link on a database error', async () => {
    sessionError = { code: '57014' }
    await expect(checkIn('Ana Reyes')).rejects.toThrow('Check-in failed. Retry.')
  })

  it('keeps one pending row for a repeated guest name', async () => {
    await expect(checkIn('Ana Reyes')).resolves.toMatchObject({ status: 'checked_in' })
    await expect(checkIn(' ana  REYES ')).resolves.toMatchObject({
      status: 'already_checked_in',
      recordId: '',
    })
    expect(records).toHaveLength(1)
  })

  it('records a second guest with the same name and another phone', async () => {
    await checkIn('John Cruz', '09170000001')
    await expect(checkIn('John Cruz', '09170000002')).resolves.toMatchObject({ status: 'checked_in' })
    expect(records).toHaveLength(2)
  })

  it('does not count an ignored row as a repeat', async () => {
    records = [{ raw_name: 'Ana Reyes', member_id: null, match_status: 'ignored' }]
    await expect(checkIn('Ana Reyes')).resolves.toMatchObject({ status: 'checked_in' })
    expect(records).toHaveLength(2)
  })

  it('queues a learned name for review when its member is already checked in', async () => {
    members = [member('m1', 'Sarah Jane Romero')]
    const link = { raw_name: 'SJ', member_id: 'm1', match_status: 'confirmed', session_id: 'old' }
    const checkedIn = { raw_name: null, member_id: 'm1', match_status: 'auto_matched', session_id: 's1' }
    records = [link, link, checkedIn]

    await expect(checkIn('SJ')).resolves.toMatchObject({ status: 'checked_in', displayName: 'SJ' })
    // A second "SJ" may be another person: it also goes to the review queue.
    await expect(checkIn('SJ')).resolves.toMatchObject({ status: 'checked_in' })
    expect(records.filter((r) => r.match_status === 'pending')).toHaveLength(2)
  })

  it('does not link a member on phone alone', async () => {
    members = [member('m1', 'Juan Dela Cruz', '09170000001')]
    await checkIn('Somebody Else', '0917 000 0001')
    expect(records).toEqual([expect.objectContaining({ member_id: null, match_status: 'pending' })])
  })

  it('answers a matched guest with the typed name and no record data', async () => {
    members = [member('m1', 'Juan Santos Dela Cruz')]
    const result = await checkIn('juan dela cruz')
    expect(records[0]).toMatchObject({ member_id: 'm1', match_status: 'auto_matched' })
    expect(result).toMatchObject({
      status: 'checked_in',
      matched: false,
      displayName: 'juan dela cruz',
      recordId: '',
    })
    await expect(checkIn('juan dela cruz')).resolves.toMatchObject({
      status: 'already_checked_in',
      displayName: 'juan dela cruz',
    })
  })
})
