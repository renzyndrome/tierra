process.env.MEMBER_LOGIN_ENABLED = 'true'
// Send and resend of a member login over a fake database and fake auth admin.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

vi.mock('@tanstack/react-start', async () => (await import('../helpers/serverFnMock')).reactStartMock)
vi.mock('../../lib/supabase', async () => (await import('../helpers/fakeSupabase')).supabaseModuleMock)

import { db, fakeClient, signIn, uuid } from '../helpers/fakeSupabase'
import { getRegistrations, sendRegistrationLogin } from '../../server/functions/memberRegistrationAdmin'
import { ACCOUNT_EXISTS, LOGIN_ACTIVE, LOGIN_LIMIT_REACHED, RECORD_HAS_ACCOUNT } from '../../lib/registrationReview'
import { PERMISSION_DENIED } from '../../server/functions/_authGuard'

const REG = uuid(1)
const MEMBER = uuid(2)
const NEW_USER = uuid(50)
const EMAIL = 'testa@example.com'

type AuthUser = { id: string; email: string; last_sign_in_at: string | null }
let authUsers: AuthUser[] = []
const generateLink = vi.fn()
const deleteUser = vi.fn()
const send = vi.fn()

const seed = (extra: Record<string, unknown> = {}) =>
  db.reset(
    {
      member_registrations: [
        {
          id: REG, status: 'linked', matched_member_id: MEMBER, first_name: 'Testa', last_name: 'Sample',
          email: EMAIL, ministry_ids: [], created_at: '2026-01-01T00:00:00Z', ...extra,
        },
      ],
      members: [{ id: MEMBER, name: 'Testa Sample', email: EMAIL, is_archived: false }],
      member_devices: [{ id: uuid(3), revoked_at: null }],
      user_invitations: [],
    },
    { defaults: { user_invitations: () => ({ created_at: new Date().toISOString() }) } },
  )

/** An account already linked to the record. */
const existingAccount = (over: Partial<AuthUser> = {}, role = 'member') => {
  authUsers.push({ id: NEW_USER, email: EMAIL, last_sign_in_at: null, ...over })
  db.rows('user_profiles').push({ id: NEW_USER, member_id: MEMBER, role, is_active: true, last_login_at: null })
}

const run = (accessToken: string, resend = false) =>
  sendRegistrationLogin({ data: { accessToken, registrationId: REG, resend } })

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  authUsers = []
  generateLink.mockReset().mockImplementation(async ({ type, email }) => {
    if (!authUsers.some((u) => u.email === email)) {
      authUsers.push({ id: NEW_USER, email, last_sign_in_at: null })
      // The signup trigger.
      db.rows('user_profiles').push({ id: NEW_USER, member_id: null, role: 'member', is_active: true })
    }
    return {
      data: { user: { id: NEW_USER }, properties: { hashed_token: `hash-${type}`, action_link: 'https://raw' } },
      error: null,
    }
  })
  deleteUser.mockReset().mockResolvedValue({ error: null })
  Object.assign(fakeClient.auth, {
    admin: {
      generateLink,
      deleteUser,
      listUsers: async () => ({ data: { users: authUsers }, error: null }),
      getUserById: async (id: string) => ({ data: { user: authUsers.find((u) => u.id === id) ?? null }, error: null }),
    },
  })
  send.mockReset().mockResolvedValue({ ok: true, json: async () => ({ id: 'mail' }) })
  vi.stubGlobal('fetch', send)
  vi.stubEnv('RESEND_API_KEY', 're_test')
  vi.stubEnv('APP_URL', 'https://app.example')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('sendRegistrationLogin', () => {
  it('creates a member account, links the record and sends one email', async () => {
    seed()
    const { accessToken } = signIn({ role: 'admin' })
    await expect(run(accessToken)).resolves.toEqual({ emailed: true, actionLink: null, notice: null })
    expect(db.rows('user_profiles').find((p) => p.id === NEW_USER)).toMatchObject({ role: 'member', member_id: MEMBER })
    expect(db.rows('user_invitations')).toMatchObject([{ email: EMAIL, role: 'member', status: 'pending' }])
    expect(send).toHaveBeenCalledTimes(1)
    const mail = JSON.parse(send.mock.calls[0][1].body)
    expect(mail).toMatchObject({ to: [EMAIL], subject: 'Quest Laguna account' })
    expect(mail.text).toContain('https://app.example/auth/confirm?token_hash=hash-invite&type=invite')
  })

  it('needs users.manage', async () => {
    seed()
    const { accessToken } = signIn({ permissions: ['members.write'] })
    await expect(run(accessToken)).rejects.toThrow(PERMISSION_DENIED)
    expect(generateLink).not.toHaveBeenCalled()
  })

  it.each([
    ['not configured', () => vi.stubEnv('RESEND_API_KEY', '')],
    ['send failure', () => send.mockResolvedValue({ ok: false, status: 500, text: async () => 'down' })],
  ])('keeps the account and returns the link on %s', async (_name, arrange) => {
    seed()
    arrange()
    const { accessToken } = signIn({ role: 'admin' })
    await expect(run(accessToken)).resolves.toEqual({
      emailed: false,
      actionLink: 'https://app.example/auth/confirm?token_hash=hash-invite&type=invite',
      notice: null,
    })
    expect(db.rows('user_profiles').find((p) => p.id === NEW_USER)?.member_id).toBe(MEMBER)
    expect(deleteUser).not.toHaveBeenCalled()
  })

  it('refuses an email address of another account', async () => {
    seed()
    authUsers.push({ id: uuid(60), email: EMAIL, last_sign_in_at: null })
    const { accessToken } = signIn({ role: 'admin' })
    await expect(run(accessToken)).rejects.toThrow(ACCOUNT_EXISTS)
    expect(generateLink).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
    expect(db.writes()).toEqual([])
  })

  it('refuses a record that has an account', async () => {
    seed()
    existingAccount()
    const { accessToken } = signIn({ role: 'admin' })
    await expect(run(accessToken)).rejects.toThrow(RECORD_HAS_ACCOUNT)
    expect(send).not.toHaveBeenCalled()
  })

  it('refuses an unlinked registration', async () => {
    seed({ status: 'pending', matched_member_id: null })
    const { accessToken } = signIn({ role: 'admin' })
    await expect(run(accessToken)).rejects.toThrow('Link the registration first.')
    expect(generateLink).not.toHaveBeenCalled()
  })

  it('removes the new account when the record link fails', async () => {
    seed()
    db.fail('user_profiles', 'update')
    const { accessToken } = signIn({ role: 'admin' })
    await expect(run(accessToken)).rejects.toThrow('Login not sent. Retry.')
    expect(deleteUser).toHaveBeenCalledWith(NEW_USER)
    expect(send).not.toHaveBeenCalled()
  })

  it.each([false, true])('refuses an address not on the record (resend %s)', async (resend) => {
    seed({ email: 'typed@example.com' })
    if (resend) existingAccount()
    const { accessToken } = signIn({ role: 'admin' })
    await expect(run(accessToken, resend)).rejects.toThrow('Email address not on the record.')
    expect(generateLink).not.toHaveBeenCalled()
  })

  it.each([false, true])('refuses a removed phone (resend %s)', async (resend) => {
    seed({ device_id: uuid(3) })
    db.rows('member_devices')[0].revoked_at = new Date().toISOString()
    if (resend) existingAccount()
    const { accessToken } = signIn({ role: 'admin' })
    await expect(run(accessToken, resend)).rejects.toThrow('Phone removed. Review the registration first.')
    expect(generateLink).not.toHaveBeenCalled()
  })

  it('resends a fresh link to the account address', async () => {
    seed()
    existingAccount()
    const { accessToken } = signIn({ role: 'admin' })
    await expect(run(accessToken, true)).resolves.toMatchObject({ emailed: true })
    expect(generateLink).toHaveBeenCalledWith(expect.objectContaining({ type: 'recovery', email: EMAIL }))
  })

  it.each([
    ['signed in', { last_sign_in_at: '2026-01-02T00:00:00Z' }, 'member', LOGIN_ACTIVE],
    ['a staff account', {}, 'finance', RECORD_HAS_ACCOUNT],
  ])('refuses a resend for %s', async (_name, over, role, message) => {
    seed()
    existingAccount(over, role)
    const { accessToken } = signIn({ role: 'admin' })
    await expect(run(accessToken, true)).rejects.toThrow(message)
    expect(generateLink).not.toHaveBeenCalled()
  })

  it('allows 3 login emails per day', async () => {
    seed()
    const { accessToken } = signIn({ role: 'admin' })
    await run(accessToken)
    await run(accessToken, true)
    await run(accessToken, true)
    await expect(run(accessToken, true)).rejects.toThrow(LOGIN_LIMIT_REACHED)
    expect(send).toHaveBeenCalledTimes(3)
    for (const row of db.rows('user_invitations')) row.created_at = '2020-01-01T00:00:00Z'
    await expect(run(accessToken, true)).resolves.toMatchObject({ emailed: true })
  })
})

describe('login state on a linked registration', () => {
  const state = async (accessToken: string) =>
    (await getRegistrations({ data: { accessToken, status: 'linked', page: 0 } })).items[0].login

  it('goes from none to sent to active', async () => {
    seed()
    const { accessToken } = signIn({ role: 'admin' })
    expect(await state(accessToken)).toEqual({ state: 'none' })
    await run(accessToken)
    expect(await state(accessToken)).toEqual({ state: 'sent', sentAt: db.rows('user_invitations')[0].created_at })
    authUsers[0].last_sign_in_at = '2026-01-02T00:00:00Z'
    expect(await state(accessToken)).toEqual({ state: 'active' })
  })
})
