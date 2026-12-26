import { describe, it, expect } from 'vitest'
import {
  ADMIN_ONLY_ERROR,
  LAST_ADMIN_ERROR,
  OWN_DEACTIVATE_ERROR,
  OWN_LINK_ERROR,
  OWN_PERMISSIONS_ERROR,
  OWN_REMOVE_ERROR,
  OWN_ROLE_ERROR,
  accountChangeError,
  canManageAccount,
  grantableRoles,
  isAdminOnlyPermission,
  matrixChangeError,
  changedPermissions,
  financePinClearError,
  type AccountChange,
} from '../../lib/accountRules'
import { ALL_PERMISSIONS } from '../../lib/constants'

const base: AccountChange = {
  callerId: 'caller',
  callerRole: 'discipleship',
  targetId: 'other',
  target: { role: 'member', isActive: true },
  action: 'setRole',
  nextRole: 'finance',
  activeAdminCount: 2,
}
const change = (over: Partial<AccountChange>) => accountChangeError({ ...base, ...over })
const activeAdmin = { role: 'admin', isActive: true } as const

describe('accountChangeError', () => {
  it('allows a non-admin caller to change a non-admin account', () => {
    expect(change({})).toBeNull()
  })

  it('refuses the admin role from a non-admin caller', () => {
    expect(change({ nextRole: 'admin' })).toBe(ADMIN_ONLY_ERROR)
    expect(change({ action: 'invite', targetId: null, target: null, nextRole: 'admin' })).toBe(ADMIN_ONLY_ERROR)
  })

  it('refuses any change to an admin account from a non-admin caller', () => {
    for (const action of ['setRole', 'invite', 'activate', 'deactivate', 'delete', 'link'] as const) {
      expect(change({ action, target: activeAdmin, nextRole: undefined })).toBe(ADMIN_ONLY_ERROR)
    }
  })

  it('allows an admin caller to grant and remove the admin role', () => {
    expect(change({ callerRole: 'admin', nextRole: 'admin' })).toBeNull()
    expect(change({ callerRole: 'admin', target: activeAdmin, nextRole: 'member' })).toBeNull()
  })

  it('refuses a change of own role', () => {
    const self = { targetId: 'caller', target: { role: 'discipleship', isActive: true } } as const
    expect(change({ ...self, nextRole: 'finance' })).toBe(OWN_ROLE_ERROR)
    expect(change({ ...self, action: 'invite', nextRole: 'member' })).toBe(OWN_ROLE_ERROR)
    expect(change({ callerRole: 'admin', targetId: 'caller', target: activeAdmin, nextRole: 'member' })).toBe(OWN_ROLE_ERROR)
  })

  it('allows an own-account save that keeps the role', () => {
    expect(change({ targetId: 'caller', nextRole: 'discipleship' })).toBeNull()
  })

  it('refuses own deactivation and removal', () => {
    const self = { callerRole: 'admin', targetId: 'caller', target: activeAdmin, nextRole: undefined } as const
    expect(change({ ...self, action: 'deactivate' })).toBe(OWN_DEACTIVATE_ERROR)
    expect(change({ ...self, action: 'delete' })).toBe(OWN_REMOVE_ERROR)
  })

  it('refuses a non-admin link or relink of the own account', () => {
    const self = { targetId: 'caller', target: { role: 'discipleship', isActive: true }, nextRole: undefined } as const
    expect(change({ ...self, action: 'link' })).toBe(OWN_LINK_ERROR)
    expect(change({ ...self, action: 'invitation' })).toBeNull()
    expect(change({ callerRole: 'admin', targetId: 'caller', target: activeAdmin, action: 'link', nextRole: undefined })).toBeNull()
    expect(change({ action: 'link', nextRole: undefined })).toBeNull()
  })

  it('protects the last active admin on demotion, invite, deactivation and removal', () => {
    const last = { callerRole: 'admin', target: activeAdmin, activeAdminCount: 1 } as const
    expect(change({ ...last, nextRole: 'member' })).toBe(LAST_ADMIN_ERROR)
    expect(change({ ...last, action: 'invite', nextRole: 'member' })).toBe(LAST_ADMIN_ERROR)
    expect(change({ ...last, action: 'deactivate', nextRole: undefined })).toBe(LAST_ADMIN_ERROR)
    expect(change({ ...last, action: 'delete', nextRole: undefined })).toBe(LAST_ADMIN_ERROR)
    expect(change({ ...last, nextRole: 'admin' })).toBeNull()
  })

  it('ignores the admin count for an inactive admin', () => {
    expect(
      change({ callerRole: 'admin', target: { role: 'admin', isActive: false }, action: 'delete', nextRole: undefined, activeAdminCount: 1 }),
    ).toBeNull()
  })
})

describe('UI helpers', () => {
  it('limits admin accounts and the admin role to admin callers', () => {
    expect(canManageAccount('discipleship', 'admin')).toBe(false)
    expect(canManageAccount('discipleship', 'finance')).toBe(true)
    expect(canManageAccount('admin', 'admin')).toBe(true)
    expect(grantableRoles('finance', ['admin', 'member'])).toEqual(['member'])
    expect(grantableRoles('admin', ['admin', 'member'])).toEqual(['admin', 'member'])
  })
})

describe('financePinClearError', () => {
  it('limits an admin account PIN to admin callers', () => {
    expect(financePinClearError('discipleship', 'admin')).toBe(ADMIN_ONLY_ERROR)
    expect(financePinClearError('admin', 'admin')).toBeNull()
    expect(financePinClearError('discipleship', 'finance')).toBeNull()
    expect(financePinClearError('discipleship', null)).toBeNull()
  })
})

describe('matrixChangeError', () => {
  it('limits users.manage, roles.manage and the admin role to admin callers', () => {
    expect(matrixChangeError('discipleship', 'member', ['users.manage'])).toBe(ADMIN_ONLY_ERROR)
    expect(matrixChangeError('discipleship', 'member', ['roles.manage'])).toBe(ADMIN_ONLY_ERROR)
    expect(matrixChangeError('discipleship', 'admin', ['members.read'])).toBe(ADMIN_ONLY_ERROR)
    expect(matrixChangeError('discipleship', 'member', ['members.read'])).toBeNull()
    expect(matrixChangeError('admin', 'member', ['users.manage'])).toBeNull()
    expect(isAdminOnlyPermission('members.read')).toBe(false)
  })

  it('refuses a non-admin change to the own role permissions', () => {
    expect(matrixChangeError('discipleship', 'discipleship', ['members.read'])).toBe(OWN_PERMISSIONS_ERROR)
    expect(matrixChangeError('discipleship', 'discipleship', [])).toBe(OWN_PERMISSIONS_ERROR)
    expect(matrixChangeError('admin', 'admin', ['members.read'])).toBeNull()
  })

  it('reports only the permissions that differ', () => {
    expect(changedPermissions(['users.manage', 'members.read'], ['users.manage', 'members.write']).sort()).toEqual([
      'members.read',
      'members.write',
    ])
  })
})

describe('permission catalog', () => {
  it('offers ministries.delete', () => {
    expect(ALL_PERMISSIONS).toContain('ministries.delete')
  })
})
