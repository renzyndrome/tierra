// Who may change which account or role permission. Enforced by the server
// functions; the admin pages use the same helpers to hide refused controls.

import { permissionMatches } from './auth'
import type { UserRole } from './types'

export const ADMIN_ONLY_ERROR = 'Not permitted. An admin makes this change.'
export const OWN_ROLE_ERROR = 'Own role not changed. Another admin makes this change.'
export const OWN_DEACTIVATE_ERROR = 'Own account not deactivated. Another admin makes this change.'
export const OWN_REMOVE_ERROR = 'Own account not removed. Another admin makes this change.'
export const LAST_ADMIN_ERROR = 'Last active admin unchanged. Add another admin first.'
export const OWN_LINK_ERROR = 'Own member link not changed. An admin makes this change.'
export const OWN_PERMISSIONS_ERROR = 'Own role permissions not changed. An admin makes this change.'

export const ROLE_GRANT_ERROR = 'Role not granted, permissions exceed own. An admin assigns this role.'
export const PERMISSION_NOT_HELD_ERROR = 'Permission not changed, not held. An admin makes this change.'
export const ACCOUNT_EXISTS_ERROR = 'Invitation not sent, account exists. Use Resend or Edit role.'
export const ACCOUNT_IN_USE_ERROR = 'Invitation not sent, account in use. Use password reset or Edit role.'
export const INVITE_EMAIL_FAILED = 'Invitation email failed. An admin resends it.'

export interface AccountChange {
  callerId: string
  callerRole: UserRole
  /** null for an invite to an address with no account */
  targetId: string | null
  target: { role: UserRole; isActive: boolean } | null
  /** 'link' is the member link; 'invitation' is a revoke or resend */
  action: 'invite' | 'setRole' | 'activate' | 'deactivate' | 'delete' | 'link' | 'invitation'
  nextRole?: UserRole
  activeAdminCount: number
  /** effective permissions; read for non-admin callers only */
  callerPermissions: readonly string[]
  nextRolePermissions: readonly string[]
}

function holdsAll(held: readonly string[], wanted: readonly string[]): boolean {
  return wanted.every((p) => permissionMatches([...held], p))
}

/** Whether a change gives a role to an account. A save keeping the role does not. */
export function grantsRole(
  action: AccountChange['action'],
  targetRole: UserRole | undefined,
  nextRole: UserRole | undefined,
): boolean {
  if (nextRole === undefined) return false
  return action === 'invite' || (action === 'setRole' && nextRole !== targetRole)
}

export function canManageAccount(callerRole: UserRole, targetRole: UserRole): boolean {
  return callerRole === 'admin' || targetRole !== 'admin'
}

export function grantableRoles(callerRole: UserRole, roles: readonly UserRole[]): UserRole[] {
  return roles.filter((role) => canManageAccount(callerRole, role))
}

/** The reason an account change is refused, or null when allowed. */
export function accountChangeError(change: AccountChange): string | null {
  const { callerId, callerRole, targetId, target, action, nextRole, activeAdminCount } = change

  if (nextRole && !canManageAccount(callerRole, nextRole)) return ADMIN_ONLY_ERROR
  if (target && !canManageAccount(callerRole, target.role)) return ADMIN_ONLY_ERROR

  if (targetId === callerId) {
    if (action === 'delete') return OWN_REMOVE_ERROR
    if (action === 'deactivate') return OWN_DEACTIVATE_ERROR
    if (nextRole && nextRole !== callerRole) return OWN_ROLE_ERROR
    if (action === 'link' && callerRole !== 'admin') return OWN_LINK_ERROR
  }

  const removesAdmin =
    action === 'delete' || action === 'deactivate' || (nextRole !== undefined && nextRole !== 'admin')
  if (removesAdmin && target?.role === 'admin' && target.isActive && activeAdminCount <= 1) {
    return LAST_ADMIN_ERROR
  }
  if (
    callerRole !== 'admin' &&
    grantsRole(action, target?.role, nextRole) &&
    !holdsAll(change.callerPermissions, change.nextRolePermissions)
  ) {
    return ROLE_GRANT_ERROR
  }
  return null
}

/** Permissions that amount to full admin when held. */
export function isAdminOnlyPermission(permission: string): boolean {
  return permission === 'users.manage' || permission === 'roles.manage'
}

export function changedPermissions(current: readonly string[], next: readonly string[]): string[] {
  return [
    ...current.filter((p) => !next.includes(p)),
    ...next.filter((p) => !current.includes(p)),
  ]
}

export function matrixChangeError(
  callerRole: UserRole,
  role: UserRole,
  permissions: readonly string[],
  callerPermissions: readonly string[],
): string | null {
  if (callerRole === 'admin') return null
  if (role === 'admin' || permissions.some(isAdminOnlyPermission)) return ADMIN_ONLY_ERROR
  if (role === callerRole) return OWN_PERMISSIONS_ERROR
  if (!holdsAll(callerPermissions, permissions)) return PERMISSION_NOT_HELD_ERROR
  return null
}

/** The reason clearing another account's finance PIN is refused, or null. */
export function financePinClearError(callerRole: UserRole, targetRole: UserRole | null): string | null {
  return targetRole && !canManageAccount(callerRole, targetRole) ? ADMIN_ONLY_ERROR : null
}

export function surplusPermissions(current: readonly string[], wanted: readonly string[]): string[] {
  return current.filter((p) => !wanted.includes(p))
}

/**
 * The reason an invite or resend to an existing account is refused, or null.
 * A pending invitee already has an active profile, so a resend is refused only
 * once the account has been used.
 */
export function invitationTargetError(
  action: 'invite' | 'resend',
  account: { signedIn: boolean; profile: { isActive: boolean; hasLoggedIn: boolean } | null } | null,
): string | null {
  if (!account) return null
  const { signedIn, profile } = account
  if (signedIn || (profile?.isActive && profile.hasLoggedIn)) return ACCOUNT_IN_USE_ERROR
  if (action === 'invite' && profile?.isActive) return ACCOUNT_EXISTS_ERROR
  return null
}

/** A raw sign-in link is handed to admin callers only. */
export function shareableInviteLink(callerRole: UserRole, link: string | null): string | null {
  return callerRole === 'admin' ? link : null
}

/** Whether a member record backs an account other than the caller's. */
export function linkedToAnotherAccount(linkedUserIds: readonly string[], callerId: string): boolean {
  return linkedUserIds.some((id) => id !== callerId)
}
