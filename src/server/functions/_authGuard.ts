// Server-side authorization guard for server functions.
//
// The app's Supabase session lives in the browser (localStorage), so server
// functions receive the caller's access token explicitly and verify it here
// with the service-role client. Permission checks are enforced against the
// editable `role_permissions` table (the only source: a role with no rows has
// no permissions, and a failed read denies).

import { createServerAdminClient } from '../../lib/supabase'
import type { Permission, UserRole } from '../../lib/types'
import { permissionMatches, permissionsForRole, type PermissionMatrix } from '../../lib/auth'

export interface CallerContext {
  userId: string
  email: string | null
  role: UserRole
  satelliteId: string | null
}

type AdminClient = ReturnType<typeof createServerAdminClient>

/**
 * Verify an access token and load the caller's profile. Throws when the token
 * is missing/invalid, the profile is absent, or the account is deactivated.
 */
export async function getCaller(accessToken: string | undefined | null): Promise<CallerContext> {
  if (!accessToken) throw new Error('Not authenticated')

  const admin = createServerAdminClient()
  const { data: userData, error: userErr } = await admin.auth.getUser(accessToken)
  if (userErr || !userData?.user) throw new Error('Invalid or expired session')

  const { data: profile, error: profErr } = await admin
    .from('user_profiles')
    .select('role, satellite_id, is_active')
    .eq('id', userData.user.id)
    .single()

  if (profErr || !profile) throw new Error('No profile found for this account')
  if (profile.is_active === false) throw new Error('This account has been deactivated')

  return {
    userId: userData.user.id,
    email: userData.user.email ?? null,
    role: profile.role as UserRole,
    satelliteId: profile.satellite_id,
  }
}

/** Error when the permission matrix cannot be read. */
export const PERMISSION_CHECK_FAILED = 'Permission check failed. Retry.'

/**
 * Load the role -> permission matrix from the DB (source of truth).
 * Throws PERMISSION_CHECK_FAILED when the read fails.
 */
export async function getPermissionMatrix(admin: AdminClient): Promise<PermissionMatrix> {
  const { data, error } = await admin.from('role_permissions').select('role, permission')
  if (error || !data) {
    console.error('Error loading role permissions:', error)
    throw new Error(PERMISSION_CHECK_FAILED)
  }

  const matrix: PermissionMatrix = {}
  for (const row of data) {
    const role = row.role as UserRole
    ;(matrix[role] ??= []).push(row.permission)
  }
  return matrix
}

/** Error when the caller lacks the permission a server function requires. */
export const PERMISSION_DENIED = 'Not permitted. An admin grants access.'

/**
 * Require the caller to hold a specific permission. Admin always passes.
 * Throws PERMISSION_DENIED otherwise.
 */
export async function requirePermission(
  accessToken: string | undefined | null,
  permission: Permission,
): Promise<CallerContext> {
  const caller = await getCaller(accessToken)
  if (caller.role === 'admin') return caller

  const admin = createServerAdminClient()
  const matrix = await getPermissionMatrix(admin)
  const granted = permissionsForRole(caller.role, matrix)

  if (!permissionMatches(granted, permission)) {
    throw new Error(PERMISSION_DENIED)
  }
  return caller
}

/**
 * Whether an already-verified caller holds a permission. For optional side
 * effects that need more than the permission guarding the call itself.
 * A failed matrix read answers false, so the side effect is skipped without
 * failing a call that may already have written.
 */
export async function callerHasPermission(caller: CallerContext, permission: Permission): Promise<boolean> {
  if (caller.role === 'admin') return true
  try {
    const matrix = await getPermissionMatrix(createServerAdminClient())
    return permissionMatches(permissionsForRole(caller.role, matrix), permission)
  } catch {
    return false
  }
}

/**
 * Resolve the caller's own linked member record id, or null when the account
 * has not been linked yet. Never accept a member id from client input for
 * self-service reads — resolve it from the token with this.
 */
export async function getCallerMemberId(
  admin: AdminClient,
  userId: string,
): Promise<string | null> {
  const { data, error } = await admin
    .from('user_profiles')
    .select('member_id')
    .eq('id', userId)
    .single()
  if (error || !data) return null
  return data.member_id ?? null
}

/**
 * Require the caller to be an admin.
 */
export async function requireAdmin(accessToken: string | undefined | null): Promise<CallerContext> {
  const caller = await getCaller(accessToken)
  if (caller.role !== 'admin') throw new Error('Admin access required')
  return caller
}
