import { describe, it, expect } from 'vitest'
import { hasTypedNameRow, toGuestCheckInResult, repeatWindowStart } from '../../lib/checkin'

describe('hasTypedNameRow', () => {
  const row = (raw_name: string | null, raw_phone: string | null = null, raw_email: string | null = null, invited_by: string | null = null) => ({
    raw_name,
    raw_phone,
    raw_email,
    invited_by,
  })
  const rows = [row('José  Peña'), row(null)]

  it('finds the same name across case, spacing, accents and punctuation', () => {
    expect(hasTypedNameRow(rows, row('jose pena.'))).toBe(true)
  })

  it('does not treat a partial or different name as a repeat', () => {
    expect(hasTypedNameRow(rows, row('Jose'))).toBe(false)
    expect(hasTypedNameRow(rows, row('Maria Pena'))).toBe(false)
  })

  it('takes a different phone, email or inviter as another person', () => {
    const earlier = [row('John Cruz', '0917', 'a@x.test', 'Ana')]
    expect(hasTypedNameRow(earlier, row('John Cruz', '0917', 'A@x.test ', 'ana'))).toBe(true)
    expect(hasTypedNameRow(earlier, row('John Cruz', '0918', 'a@x.test', 'Ana'))).toBe(false)
    expect(hasTypedNameRow(earlier, row('John Cruz', '0917', 'b@x.test', 'Ana'))).toBe(false)
    expect(hasTypedNameRow(earlier, row('John Cruz', '0917', 'a@x.test', null))).toBe(false)
  })

  it('compares names with no Latin letters as typed', () => {
    expect(hasTypedNameRow([row('김  민수')], row('김 민수'))).toBe(true)
    expect(hasTypedNameRow([row('김 민수')], row('이 서연'))).toBe(false)
  })
})

describe('toGuestCheckInResult', () => {
  it('keeps the status and word, shows the typed name, hides record data', () => {
    const word = { kind: 'message' as const, text: 'Welcome' }
    expect(
      toGuestCheckInResult(
        {
          status: 'already_checked_in',
          matched: true,
          displayName: 'Juan Santos Dela Cruz',
          recordId: 'rec-1',
          propheticWord: word as never,
        },
        'juan dela cruz',
      ),
    ).toEqual({
      status: 'already_checked_in',
      matched: false,
      displayName: 'juan dela cruz',
      recordId: '',
      propheticWord: word,
    })
  })
})

describe('repeatWindowStart', () => {
  it('goes back the repeat window from now', () => {
    expect(repeatWindowStart(new Date('2026-12-27T02:00:00.000Z'))).toBe('2026-12-27T01:57:00.000Z')
  })
})
