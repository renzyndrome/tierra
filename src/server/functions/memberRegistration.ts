// Member self-registration from the public check-in page, and the phones it
// remembers.
//
// AUTHORIZATION: every function here is PUBLIC and keyed by the unguessable
// session qr_token. None returns member data beyond the first name of the
// member a phone's own key is linked to. No member id is taken from the client.
// member_devices and member_registrations are service-role only.

import { createServerFn } from '@tanstack/react-start'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { createServerAdminClient } from '../../lib/supabase'
import { DEVICE_KEY_PATTERN, hashDeviceKey } from '../../lib/deviceKey'
import { fetchAllPages } from '../../lib/fetchAllPages'
import { acceptsQrCheckin } from '../../lib/sessionSchedule'
import {
  autoLinkHeld,
  checkInsOfRegistrant,
  firstNameOf,
  phoneLinkFilter,
  pickAutoLink,
  registrationLimitError,
  registrationSchema,
  registrationSessionError,
  topRegistrationScore,
  type PhoneState,
  type RegistrationInput,
  type RegistrationMember,
} from '../../lib/registration'
import type { MemberDevice, RegistrationStatus } from '../../lib/registrationTypes'

export interface RegistrationOptions {
  satellites: { id: string; name: string; circles: { id: string; name: string }[] }[]
  ministries: { id: string; name: string }[]
}

export type CheckinDevice =
  | { state: 'linked'; firstName: string }
  | { state: Exclude<PhoneState, 'linked'> }

// The new tables are not in the hand-written Database type.
const adminDb = () => createServerAdminClient() as unknown as SupabaseClient

async function findDevice(db: SupabaseClient, keyHash: string): Promise<MemberDevice | null> {
  const { data, error } = await db.from('member_devices').select('*').eq('key_hash', keyHash).maybeSingle()
  if (error) {
    console.error('Error reading device:', error)
    throw new Error('Phone lookup failed. Retry.')
  }
  return (data as MemberDevice | null) ?? null
}

/**
 * The device row for a phone key, created on first use unless create is false.
 * Null for a missing, malformed or revoked key, or a failed read: a check-in
 * never depends on it.
 */
export async function touchDevice(
  client: unknown,
  key: string | null | undefined,
  { create = true }: { create?: boolean } = {},
): Promise<MemberDevice | null> {
  if (!key || !DEVICE_KEY_PATTERN.test(key)) return null
  const db = client as SupabaseClient
  try {
    const keyHash = await hashDeviceKey(key)
    const now = new Date().toISOString()
    let device = await findDevice(db, keyHash)
    if (!device) {
      if (!create) return null
      const { data, error } = await db
        .from('member_devices')
        .insert({ key_hash: keyHash, last_seen_at: now })
        .select('*')
        .single()
      // 23505: another request created the same phone first.
      if (error && error.code !== '23505') throw error
      device = (data as MemberDevice | null) ?? (await findDevice(db, keyHash))
    } else if (!device.revoked_at) {
      const { error } = await db.from('member_devices').update({ last_seen_at: now }).eq('id', device.id)
      if (error) console.error('Error updating device:', error)
    }
    return device && !device.revoked_at ? device : null
  } catch (error) {
    console.error('Error saving device:', error)
    return null
  }
}

/** The first name of an un-archived member, or null. */
export async function memberFirstName(client: unknown, memberId: string): Promise<string | null> {
  const { data, error } = await (client as SupabaseClient)
    .from('members')
    .select('name, first_name, is_archived')
    .eq('id', memberId)
    .maybeSingle()
  if (error) console.error('Error reading member name:', error)
  if (!data || data.is_archived) return null
  return firstNameOf(data as { name: string; first_name: string | null })
}

async function findSession(db: SupabaseClient, qrToken: string) {
  const { data, error } = await db
    .from('service_sessions')
    .select('id, is_open, session_date')
    .eq('qr_token', qrToken)
    .maybeSingle()
  if (error) {
    console.error('Error loading check-in session:', error)
    throw new Error('Request failed. Retry.')
  }
  if (!data) throw new Error('Check-in link invalid.')
  return data as { id: string; is_open: boolean; session_date: string }
}

export const getCheckinDevice = createServerFn({ method: 'POST' })
  .inputValidator((input: { qrToken: string; deviceKey: string }) =>
    z.object({ qrToken: z.string().min(1), deviceKey: z.string().regex(DEVICE_KEY_PATTERN) }).parse(input),
  )
  .handler(async ({ data }): Promise<CheckinDevice> => {
    const db = adminDb()
    await findSession(db, data.qrToken)
    const device = await findDevice(db, await hashDeviceKey(data.deviceKey))
    if (!device) return { state: 'new' }
    if (device.revoked_at) return { state: 'revoked' }
    if (device.member_id) {
      const firstName = await memberFirstName(db, device.member_id)
      return firstName ? { state: 'linked', firstName } : { state: 'unavailable' }
    }
    const { data: pending, error } = await db
      .from('member_registrations')
      .select('id')
      .eq('device_id', device.id)
      .eq('status', 'pending')
      .limit(1)
    if (error) {
      console.error('Error reading registrations:', error)
      return { state: 'unavailable' }
    }
    return { state: pending?.length ? 'pending' : 'new' }
  })

export const getRegistrationOptions = createServerFn({ method: 'POST' })
  .inputValidator((input: { qrToken: string }) => z.object({ qrToken: z.string().min(1) }).parse(input))
  .handler(async ({ data }): Promise<RegistrationOptions> => {
    const db = adminDb()
    if (!acceptsQrCheckin(await findSession(db, data.qrToken))) {
      throw new Error('Check-in for this service is closed.')
    }
    const [satellites, circles, ministries] = await Promise.all([
      db.from('satellites').select('id, name').eq('is_active', true).order('name'),
      db.from('cell_groups').select('id, name, satellite_id').eq('is_active', true).eq('is_team', false).order('name'),
      db.from('ministries').select('id, name').eq('is_active', true).order('name'),
    ])
    const error = satellites.error ?? circles.error ?? ministries.error
    if (error) {
      console.error('Error loading registration lists:', error)
      throw new Error('Lists failed to load. Retry.')
    }
    const named = (r: { id: string; name: string }) => ({ id: r.id, name: r.name })
    return {
      satellites: (satellites.data ?? []).map((s) => ({
        ...named(s),
        circles: (circles.data ?? []).filter((c) => c.satellite_id === s.id).map(named),
      })),
      ministries: (ministries.data ?? []).map(named),
    }
  })

// The chosen satellite, circle and ministries must be live rows that agree.
async function checkChoices(
  db: SupabaseClient,
  choice: { satelliteId: string; cellGroupId: string | null; ministryIds: string[] },
): Promise<void> {
  const { data: satellite } = await db
    .from('satellites')
    .select('id')
    .eq('id', choice.satelliteId)
    .eq('is_active', true)
    .maybeSingle()
  if (!satellite) throw new Error('Satellite unavailable. Reload the page.')
  if (choice.cellGroupId) {
    const { data: circle } = await db
      .from('cell_groups')
      .select('id')
      .eq('id', choice.cellGroupId)
      .eq('satellite_id', choice.satelliteId)
      .eq('is_active', true)
      .maybeSingle()
    if (!circle) throw new Error('Quest Circle unavailable. Reload the page.')
  }
  if (choice.ministryIds.length > 0) {
    const { data: found } = await db
      .from('ministries')
      .select('id')
      .in('id', choice.ministryIds)
      .eq('is_active', true)
    if ((found ?? []).length !== choice.ministryIds.length) {
      throw new Error('Ministry unavailable. Reload the page.')
    }
  }
}

// Earlier unlinked check-ins of this phone become the member's. A session that
// already holds the member keeps its extra row for staff review.
async function linkEarlierCheckIns(
  db: SupabaseClient,
  deviceId: string,
  memberId: string,
  { firstName, lastName }: { firstName: string; lastName: string },
): Promise<void> {
  const { data: rows, error } = await db
    .from('attendance_records')
    .select('id, raw_name')
    .eq('device_id', deviceId)
    .is('member_id', null)
    .neq('match_status', 'ignored')
  if (error) {
    console.error('Error reading earlier check-ins:', error)
    return
  }
  const own = checkInsOfRegistrant((rows ?? []) as { id: string; raw_name: string | null }[], firstName, lastName)
  for (const row of own) {
    const { error: linkError } = await db
      .from('attendance_records')
      .update({ member_id: memberId, match_status: 'confirmed' })
      .eq('id', row.id)
      .is('member_id', null)
    if (linkError && linkError.code !== '23505') console.error('Error linking earlier check-in:', linkError)
  }
}

const dayAgo = () => new Date(Date.now() - 24 * 60 * 60_000).toISOString()

// Account, other phones and recent attempts on a passing record. A failed read
// holds the registration for review.
async function isHeld(db: SupabaseClient, match: RegistrationMember, deviceId: string): Promise<boolean> {
  const since = dayAgo()
  const [accounts, devices, recent] = await Promise.all([
    db.from('user_profiles').select('id').eq('member_id', match.id).limit(1),
    db.from('member_devices').select('id').eq('member_id', match.id).is('revoked_at', null).neq('id', deviceId).limit(1),
    fetchAllPages<{ first_name: string; last_name: string }>((from, to) =>
      db
        .from('member_registrations')
        .select('first_name, last_name')
        .gte('created_at', since)
        .order('id')
        .range(from, to),
    ),
  ])
  const error = accounts.error ?? devices.error ?? recent.error
  if (error) {
    console.error('Error checking the matched record:', error)
    return true
  }
  return autoLinkHeld({
    match,
    hasAccount: (accounts.data ?? []).length > 0,
    otherDevices: (devices.data ?? []).length,
    recentNames: recent.rows.map((r) => ({ firstName: r.first_name, lastName: r.last_name })),
  })
}

// Score a saved registration and link it when the rules allow.
async function autoLink(
  db: SupabaseClient,
  registrationId: string,
  deviceId: string,
  form: z.output<typeof registrationSchema>,
): Promise<RegistrationStatus> {
  const { rows: members, error } = await fetchAllPages<RegistrationMember>((from, to) =>
    db
      .from('members')
      .select('id, name, first_name, last_name, email, phone, birthday, satellite_id, is_archived')
      .order('id')
      .range(from, to) as unknown as PromiseLike<{ data: RegistrationMember[] | null; error: unknown }>,
  )
  if (error) {
    console.error('Error reading members for registration:', error)
    return 'pending'
  }
  const { data: similar, error: simError } = await db.rpc('search_members_similar', {
    q: `${form.firstName} ${form.lastName}`,
    threshold: 0.3,
    max_results: 5,
  })
  if (simError) console.error('Error fetching similar names:', simError)
  const sims = new Map(((similar ?? []) as { id: string; sim: number }[]).map((c) => [c.id, c.sim]))

  const score = topRegistrationScore(form, members, sims)
  const match = pickAutoLink(form, members)
  const now = new Date().toISOString()

  if (match && !(await isHeld(db, match, deviceId))) {
    const { data: claimed, error: deviceError } = await db
      .from('member_devices')
      .update({ member_id: match.id })
      .eq('id', deviceId)
      .or(phoneLinkFilter(match.id))
      .select('id')
    if (!deviceError && claimed?.length) {
      await linkEarlierCheckIns(db, deviceId, match.id, form)
      const { error: linkError } = await db
        .from('member_registrations')
        .update({
          status: 'linked',
          auto_linked: true,
          matched_member_id: match.id,
          top_score: score,
          resolved_at: now,
          updated_at: now,
        })
        .eq('id', registrationId)
      if (linkError) console.error('Error marking registration linked:', linkError)
      return 'linked'
    }
    console.error('Error linking device:', deviceError ?? 'phone already linked')
  }

  const { error: scoreError } = await db
    .from('member_registrations')
    .update({ top_score: score, updated_at: now })
    .eq('id', registrationId)
  if (scoreError) console.error('Error saving registration score:', scoreError)
  return 'pending'
}

export const submitRegistration = createServerFn({ method: 'POST' })
  .inputValidator((input: { qrToken: string; deviceKey: string; form: RegistrationInput }) =>
    z
      .object({
        qrToken: z.string().min(1),
        deviceKey: z.string().regex(DEVICE_KEY_PATTERN),
        form: registrationSchema,
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<{ status: 'linked' | 'pending' }> => {
    const db = adminDb()
    const session = await findSession(db, data.qrToken)
    if (!acceptsQrCheckin(session)) throw new Error('Check-in for this service is closed.')
    const { form } = data
    const ministryIds = [...new Set(form.ministryIds)]
    await checkChoices(db, { ...form, ministryIds })

    // Checked before the phone is saved, so a closed cap writes nothing.
    const { count, error: countError } = await db
      .from('member_registrations')
      .select('id', { count: 'exact', head: true })
      .eq('session_id', session.id)
      .gte('created_at', dayAgo())
    if (countError) {
      console.error('Error counting registrations:', countError)
      throw new Error('Registration failed. Retry.')
    }
    const closed = registrationSessionError(count ?? 0)
    if (closed) throw new Error(closed)

    const device = await touchDevice(db, data.deviceKey)
    if (!device) throw new Error('Registration failed. Reload the page.')
    if (device.member_id) throw new Error('Phone already set up.')

    const { data: earlier, error: earlierError } = await db
      .from('member_registrations')
      .select('status, created_at')
      .eq('device_id', device.id)
    if (earlierError) {
      console.error('Error reading registrations:', earlierError)
      throw new Error('Registration failed. Retry.')
    }
    const limit = registrationLimitError(earlier ?? [])
    if (limit) throw new Error(limit)

    const { data: saved, error } = await db
      .from('member_registrations')
      .insert({
        device_id: device.id,
        session_id: session.id,
        first_name: form.firstName,
        last_name: form.lastName,
        birthday_month: form.birthdayMonth,
        birthday_day: form.birthdayDay,
        birth_year: form.birthYear,
        phone: form.phone,
        email: form.email.toLowerCase(),
        satellite_id: form.satelliteId,
        cell_group_id: form.cellGroupId,
        discipler_name: form.disciplerName,
        ministry_ids: ministryIds,
        year_joined: form.yearJoined,
        status: 'pending',
      })
      .select('id')
      .single()
    if (error || !saved) {
      console.error('Error saving registration:', error)
      throw new Error('Registration failed. Retry.')
    }
    const status = await autoLink(db, saved.id as string, device.id, form)
    return { status: status === 'linked' ? 'linked' : 'pending' }
  })
