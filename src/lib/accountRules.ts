// Who may change which account or role permission. Enforced by the server
// functions; the admin pages use the same helpers to hide refused controls.

import type { UserRole } from './types'

export const ADMIN_ONLY_ERROR = 'Not permitted. An admin makes this change.'
export const OWN_ROLE_ERROR = 'Own role not changed. Another admin makes this change.'
export const OWN_DEACTIVATE_ERROR = 'Own account not deactivated. Another admin makes this change.'
export const OWN_REMOVE_ERROR = 'Own account not removed. Another admin makes this change.'
export const LAST_ADMIN_ERROR = 'Last active admin unchanged. Add another admin first.'
export const OWN_LINK_ERROR = 'Own member link not changed. An admin makes this change.'
export const OWN_PERMISSIONS_ERROR = 'Own role permissions not changed. An admin makes this change.'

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
): string | null {
  if (callerRole === 'admin') return null
  if (role === 'admin' || permissions.some(isAdminOnlyPermission)) return ADMIN_ONLY_ERROR
  if (role === callerRole) return OWN_PERMISSIONS_ERROR
  return null
}

/** The reason clearing another account's finance PIN is refused, or null. */
export function financePinClearError(callerRole: UserRole, targetRole: UserRole | null): string | null {
  return targetRole && !canManageAccount(callerRole, targetRole) ? ADMIN_ONLY_ERROR : null
}
