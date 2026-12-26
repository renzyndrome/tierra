import { describe, it, expect } from 'vitest'
import { canOpenAdminArea, canOpenRecordPage, landingPath } from '../../lib/landing'

describe('landingPath', () => {
  it('sends a member to the profile page', () => {
    for (const stored of [null, '/', '/admin', '/admin/users', '/finances', '/directory']) {
      expect(landingPath('member', stored)).toBe('/profile')
    }
  })

  it('keeps a member deep link that a member can open', () => {
    expect(landingPath('member', '/profile/giving')).toBe('/profile/giving')
    expect(landingPath('member', '/join/abc')).toBe('/join/abc')
    expect(landingPath('member', '/checkin/abc')).toBe('/checkin/abc')
  })

  it('leaves other roles as before', () => {
    expect(landingPath('admin', null)).toBe('/admin')
    expect(landingPath('finance', '/finances')).toBe('/finances')
    expect(landingPath(undefined, null)).toBe('/admin')
  })
})

describe('profile links', () => {
  it('closes the admin area to members and unknown roles', () => {
    expect(canOpenAdminArea('member')).toBe(false)
    expect(canOpenAdminArea(undefined)).toBe(false)
    expect(canOpenAdminArea('discipleship')).toBe(true)
  })

  it('opens a record page only with the permission and a non-member role', () => {
    expect(canOpenRecordPage('discipleship', true)).toBe(true)
    expect(canOpenRecordPage('finance', false)).toBe(false)
    expect(canOpenRecordPage('finance', null)).toBe(false)
    expect(canOpenRecordPage('member', true)).toBe(false)
  })
})
