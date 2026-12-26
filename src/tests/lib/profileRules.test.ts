import { describe, it, expect } from 'vitest'
import { accountSatelliteId, memberSatelliteId } from '../../lib/profileRules'

describe('accountSatelliteId', () => {
  it('takes the chosen satellite only for a member account without one', () => {
    expect(accountSatelliteId('member', null, 'chosen')).toBe('chosen')
  })

  it('keeps an existing account satellite', () => {
    expect(accountSatelliteId('member', 'set', 'chosen')).toBe('set')
    expect(accountSatelliteId('satellite', 'set', 'chosen')).toBe('set')
  })

  it('never takes the chosen satellite for a non-member role', () => {
    for (const role of ['admin', 'finance', 'satellite', 'registration', 'discipleship'] as const) {
      expect(accountSatelliteId(role, null, 'chosen')).toBeNull()
    }
  })
})

describe('memberSatelliteId', () => {
  it('keeps the satellite on an existing member record', () => {
    expect(memberSatelliteId('record', 'account', 'chosen')).toBe('record')
  })

  it('falls back to the account satellite, then the chosen one', () => {
    expect(memberSatelliteId(null, 'account', 'chosen')).toBe('account')
    expect(memberSatelliteId(null, null, 'chosen')).toBe('chosen')
  })
})
