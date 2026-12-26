// Whether the signed-in caller holds a permission, by the live role ->
// permission matrix (the role_permissions table, which the server guards
// read; editable in Admin -> Manage Roles). AuthProvider loads the matrix
// once for the whole app. A failed read denies, as the server guard does.

import { useCallback } from 'react'
import { useAuth } from '../components/AuthProvider'
import { hasPermission, type LiveMatrixState } from './auth'
import type { Permission, UserRole } from './types'

export type { LiveMatrixState }

/**
 * true or false once the role and the matrix are known; null while either
 * is still loading. Admin always holds every permission, as in the server
 * guard (requirePermission).
 */
export function livePermission(
  role: UserRole | null | undefined,
  permission: Permission,
  matrix: LiveMatrixState,
): boolean | null {
  if (role === 'admin') return true
  if (!role || matrix === null) return null
  if (matrix === 'error') return false
  return hasPermission(role, permission, matrix)
}

/** livePermission for the signed-in caller, for any number of permissions. */
export function usePermissionCheck(): (permission: Permission) => boolean | null {
  const { profile, permissionMatrix } = useAuth()
  const role = profile?.role
  return useCallback(
    (permission: Permission) => livePermission(role, permission, permissionMatrix),
    [role, permissionMatrix],
  )
}

/**
 * livePermission for one permission and a given role. The token argument is
 * unused: AuthProvider loads the matrix.
 */
export function useLivePermission(
  _accessToken: string | undefined,
  role: UserRole | null | undefined,
  permission: Permission,
): boolean | null {
  const { permissionMatrix } = useAuth()
  return livePermission(role, permission, permissionMatrix)
}
