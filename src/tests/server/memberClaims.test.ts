// confirmClaim handler with the real auth guard over a fake database.

import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('@tanstack/react-start', async () => (await import('../helpers/serverFnMock')).reactStartMock)
vi.mock('../../lib/supabase', async () => (await import('../helpers/fakeSupabase')).supabaseModuleMock)

import { db, signIn, uuid } from '../helpers/fakeSupabase'
import { confirmClaim } from '../../server/functions/memberClaims'
import { CLAIM_ALREADY_RESOLVED } from '../../lib/claimRules'

const CLAIM = uuid(1)
const MEMBER = uuid(2)
const APPLICANT = uuid(3)

const seed = (status: string) =>
  db.reset({
    member_claim_requests: [{ id: CLAIM, status, user_id: APPLICANT, cell_group_id: null, matched_member_id: null }],
    members: [{ id: MEMBER, name: 'Testa Sample', discipler_id: null, is_archived: false }],
    user_profiles: [{ id: APPLICANT, member_id: null }],
  })

const confirm = (accessToken: string) => confirmClaim({ data: { accessToken, claimId: CLAIM, memberId: MEMBER } })
const applicant = () => db.rows('user_profiles').find((p) => p.id === APPLICANT)!

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('confirmClaim', () => {
  it.each(['confirmed', 'rejected', 'auto_linked', 'new_member'])('refuses a %s claim', async (status) => {
    seed(status)
    const { accessToken } = signIn({ role: 'admin' })
    await expect(confirm(accessToken)).rejects.toThrow(CLAIM_ALREADY_RESOLVED)
    expect(db.writes()).toEqual([])
    expect(applicant().member_id).toBeNull()
  })

  it('confirms a pending claim and links the account', async () => {
    seed('pending')
    const { accessToken, userId } = signIn({ role: 'admin' })
    await expect(confirm(accessToken)).resolves.toMatchObject({ success: true })
    expect(db.rows('member_claim_requests')[0]).toMatchObject({
      status: 'confirmed',
      matched_member_id: MEMBER,
      resolved_by: userId,
    })
    expect(applicant().member_id).toBe(MEMBER)
  })
})
