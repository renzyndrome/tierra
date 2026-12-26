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
  surplusPermissions,
  ROLE_GRANT_ERROR,
  PERMISSION_NOT_HELD_ERROR,
  ACCOUNT_EXISTS_ERROR,
  ACCOUNT_IN_USE_ERROR,
  invitationTargetError,
  shareableInviteLink,
  linkedToAnotherAccount,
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
  callerPermissions: ['users.manage', 'members.read', 'members.write'],
  nextRolePermissions: ['members.read'],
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
  const held = ['members.read']
  it('limits users.manage, roles.manage and the admin role to admin callers', () => {
    expect(matrixChangeError('discipleship', 'member', ['users.manage'], held)).toBe(ADMIN_ONLY_ERROR)
    expect(matrixChangeError('discipleship', 'member', ['roles.manage'], held)).toBe(ADMIN_ONLY_ERROR)
    expect(matrixChangeError('discipleship', 'admin', ['members.read'], held)).toBe(ADMIN_ONLY_ERROR)
    expect(matrixChangeError('discipleship', 'member', ['members.read'], held)).toBeNull()
    expect(matrixChangeError('admin', 'member', ['users.manage'], held)).toBeNull()
    expect(isAdminOnlyPermission('members.read')).toBe(false)
  })

  it('refuses a non-admin change to the own role permissions', () => {
    expect(matrixChangeError('discipleship', 'discipleship', ['members.read'], held)).toBe(OWN_PERMISSIONS_ERROR)
    expect(matrixChangeError('discipleship', 'discipleship', [], held)).toBe(OWN_PERMISSIONS_ERROR)
    expect(matrixChangeError('admin', 'admin', ['members.read'], held)).toBeNull()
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

describe('role grant limit', () => {
  const stronger = { nextRolePermissions: ['members.read', 'finances.write'] }

  it('refuses a non-admin granting a role with a permission the caller lacks', () => {
    expect(change(stronger)).toBe(ROLE_GRANT_ERROR)
    expect(change({ ...stronger, action: 'invite', targetId: null, target: null })).toBe(ROLE_GRANT_ERROR)
  })

  it('counts a broader held permission as holding the narrower one', () => {
    expect(change({ nextRolePermissions: ['members.write.self'] })).toBeNull()
  })

  it('leaves admin callers unrestricted', () => {
    expect(change({ ...stronger, callerRole: 'admin', callerPermissions: [] })).toBeNull()
  })

  it('allows a save that keeps the target role, and a revoke or resend', () => {
    expect(change({ ...stronger, target: { role: 'finance', isActive: true } })).toBeNull()
    expect(change({ ...stronger, action: 'invitation' })).toBeNull()
  })

  it('refuses a non-admin toggle of a permission not held', () => {
    expect(matrixChangeError('discipleship', 'member', ['finances.write'], ['roles.manage'])).toBe(PERMISSION_NOT_HELD_ERROR)
    expect(matrixChangeError('discipleship', 'member', ['members.read', 'finances.write'], ['members.read'])).toBe(PERMISSION_NOT_HELD_ERROR)
    expect(matrixChangeError('discipleship', 'member', ['members.write.self'], ['members.write'])).toBeNull()
    expect(matrixChangeError('admin', 'member', ['finances.write'], [])).toBeNull()
  })

  it('lists only the permissions to remove', () => {
    expect(surplusPermissions(['a', 'b'], ['b', 'c'])).toEqual(['a'])
  })
})

describe('invitationTargetError', () => {
  const pending = { isActive: true, hasLoggedIn: false }

  it('allows an address with no account', () => {
    expect(invitationTargetError('invite', null)).toBeNull()
  })

  it('refuses an invite to a used or active account', () => {
    expect(invitationTargetError('invite', { signedIn: true, profile: null })).toBe(ACCOUNT_IN_USE_ERROR)
    expect(invitationTargetError('invite', { signedIn: false, profile: pending })).toBe(ACCOUNT_EXISTS_ERROR)
    expect(invitationTargetError('invite', { signedIn: false, profile: { isActive: false, hasLoggedIn: false } })).toBeNull()
  })

  it('resends only to an account never signed in', () => {
    expect(invitationTargetError('resend', { signedIn: false, profile: pending })).toBeNull()
    expect(invitationTargetError('resend', { signedIn: true, profile: pending })).toBe(ACCOUNT_IN_USE_ERROR)
    expect(invitationTargetError('resend', { signedIn: false, profile: { isActive: true, hasLoggedIn: true } })).toBe(ACCOUNT_IN_USE_ERROR)
  })
})

describe('shareableInviteLink', () => {
  it('gives the raw link to admin callers only', () => {
    expect(shareableInviteLink('admin', 'link')).toBe('link')
    expect(shareableInviteLink('discipleship', 'link')).toBeNull()
  })
})

describe('linkedToAnotherAccount', () => {
  it('ignores the caller own profile', () => {
    expect(linkedToAnotherAccount([], 'me')).toBe(false)
    expect(linkedToAnotherAccount(['me'], 'me')).toBe(false)
    expect(linkedToAnotherAccount(['me', 'other'], 'me')).toBe(true)
  })
})
