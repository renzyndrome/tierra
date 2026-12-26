import { describe, it, expect } from 'vitest'
import {
  claimAutoLinkMember,
  claimLinkToRemove,
  isClaimPending,
  isLookupFailure,
  leaderMayConfirm,
  needsCirclePlacement,
} from '../../lib/claimRules'
import { candidateForViewer, maskEmail, maskPhone } from '../../lib/claimView'
import type { ClaimCandidateView } from '../../lib/types'

describe('claimAutoLinkMember', () => {
  const records = [
    { id: 'm1', email: ' Test.One@Example.com ' },
    { id: 'm2', email: null },
    { id: 'm3', email: '' },
  ]
  const none = new Set<string>()

  it('matches the record email, ignoring case and spaces', () => {
    expect(claimAutoLinkMember('test.one@example.com  ', records, none)?.id).toBe('m1')
  })
  it('never matches a different email or an empty one', () => {
    expect(claimAutoLinkMember('other@example.com', records, none)).toBeNull()
    expect(claimAutoLinkMember('', records, none)).toBeNull()
    expect(claimAutoLinkMember(null, records, none)).toBeNull()
  })
  it('refuses a record already linked', () => {
    expect(claimAutoLinkMember('test.one@example.com', records, new Set(['m1']))).toBeNull()
  })
  it('refuses when two records carry the email', () => {
    const two = [...records, { id: 'm4', email: 'test.one@example.com' }]
    expect(claimAutoLinkMember('test.one@example.com', two, none)).toBeNull()
  })
})

describe('isClaimPending', () => {
  it('accepts only pending', () => {
    expect(isClaimPending('pending')).toBe(true)
    for (const s of ['auto_linked', 'confirmed', 'new_member', 'rejected'] as const) {
      expect(isClaimPending(s)).toBe(false)
    }
  })
})

describe('leaderMayConfirm', () => {
  const candidates = [
    { member: { id: 'in' }, reasons: ['name_strong', 'in_group'] },
    { member: { id: 'out' }, reasons: ['name_strong'] },
  ]
  it('allows a scored candidate of the circle', () => {
    expect(leaderMayConfirm(candidates, 'in')).toBe(true)
  })
  it('refuses a candidate outside the circle', () => {
    expect(leaderMayConfirm(candidates, 'out')).toBe(false)
  })
  it('refuses a member that is not a candidate', () => {
    expect(leaderMayConfirm(candidates, 'other')).toBe(false)
  })
})

describe('claimLinkToRemove', () => {
  it('removes only the link the claim made', () => {
    expect(claimLinkToRemove('m1', 'm1')).toBe('m1')
    expect(claimLinkToRemove('m1', 'm2')).toBeNull()
    expect(claimLinkToRemove(null, 'm2')).toBeNull()
    expect(claimLinkToRemove('m1', null)).toBeNull()
  })
})

describe('needsCirclePlacement', () => {
  const signedUp = '2026-05-10T00:00:00+00:00'
  it('is true with no membership row', () => {
    expect(needsCirclePlacement(null, signedUp)).toBe(true)
  })
  it('is false with an active row', () => {
    expect(needsCirclePlacement({ is_active: true, left_at: null }, signedUp)).toBe(false)
  })
  it('is true when removed before the sign-up', () => {
    const row = { is_active: false, left_at: '2026-01-01T00:00:00+00:00' }
    expect(needsCirclePlacement(row, signedUp)).toBe(true)
  })
  it('is false when removed after the sign-up', () => {
    const row = { is_active: false, left_at: '2026-06-01T00:00:00+00:00' }
    expect(needsCirclePlacement(row, signedUp)).toBe(false)
  })
})

describe('isLookupFailure', () => {
  it('treats no row as not found', () => {
    expect(isLookupFailure(null)).toBe(false)
    expect(isLookupFailure({ code: 'PGRST116' })).toBe(false)
  })
  it('treats any other error as a failure', () => {
    expect(isLookupFailure({ code: '57014' })).toBe(true)
    expect(isLookupFailure({})).toBe(true)
  })
})

describe('masking', () => {
  it('masks an email to first letter and domain', () => {
    expect(maskEmail('juan@example.com')).toBe('j***@example.com')
    expect(maskEmail('broken')).toBe('***')
    expect(maskEmail(null)).toBeNull()
  })
  it('keeps the last 4 phone digits only', () => {
    expect(maskPhone('0917 000 4567')).toBe('***4567')
    expect(maskPhone('123')).toBe('***')
    expect(maskPhone(null)).toBeNull()
  })
})

describe('candidateForViewer', () => {
  const view: ClaimCandidateView = {
    id: 'm1',
    name: 'Test Person',
    email: 'test@example.com',
    phone: '09170004567',
    satellite_name: null,
    score: 0.9,
    reasons: [],
    giving_total: 500,
    already_linked: false,
  }
  it('omits the giving total without finance access', () => {
    const out = candidateForViewer(view, { giving: false, contacts: true })
    expect('giving_total' in out).toBe(false)
    expect(out.email).toBe('test@example.com')
  })
  it('masks contacts without directory access', () => {
    const out = candidateForViewer(view, { giving: true, contacts: false })
    expect(out.giving_total).toBe(500)
    expect(out.email).toBe('t***@example.com')
    expect(out.phone).toBe('***4567')
    expect(view.email).toBe('test@example.com')
  })
})
