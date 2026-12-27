import { describe, it, expect, vi } from 'vitest'
import {
  registrationSchema,
  passesAutoLink,
  pickAutoLink,
  topRegistrationScore,
  registrationLimitError,
  checkInAnswers,
  showSetupCard,
  firstNameOf,
  namesMatch,
  autoLinkHeld,
  registrationSessionError,
  checkInsOfRegistrant,
  phoneLinkFilter,
  type RegistrationMember,
} from '../../lib/registration'

const form = {
  firstName: 'Testa',
  lastName: 'Sample',
  birthdayMonth: '3',
  birthdayDay: '14',
  birthYear: '1990',
  phone: '0917 000 0001',
  email: 'testa@example.com',
  satelliteId: '00000000-0000-4000-8000-000000000001',
  cellGroupId: '',
  disciplerName: '',
  ministryIds: [],
  yearJoined: '',
}
const submission = registrationSchema.parse(form)

const member = (over: Partial<RegistrationMember> = {}): RegistrationMember => ({
  id: 'm1',
  name: 'Testa Sample',
  email: null,
  phone: null,
  birthday: null,
  satellite_id: null,
  is_archived: false,
  ...over,
})

describe('registrationSchema', () => {
  it('turns blank optional fields into null', () => {
    expect(submission).toMatchObject({
      birthdayMonth: 3,
      birthdayDay: 14,
      birthYear: 1990,
      cellGroupId: null,
      disciplerName: null,
      yearJoined: null,
    })
  })

  it.each([
    ['firstName', ''],
    ['lastName', ' '],
    ['birthdayMonth', ''],
    ['birthdayDay', '32'],
    ['phone', '123'],
    ['phone', 'abcdefghijk'],
    ['email', 'testa@'],
    ['satelliteId', ''],
    ['birthYear', ''],
    ['birthYear', '1800'],
    ['birthYear', '1899'],
    ['birthYear', '90'],
    ['birthYear', '1.99e3'],
    ['birthYear', String(new Date().getFullYear() + 1)],
  ])('rejects %s "%s"', (field, value) => {
    const parsed = registrationSchema.safeParse({ ...form, [field]: value })
    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues[0].path[0]).toBe(field)
  })

  it('accepts only a real date for the given year', () => {
    const ok = (birthYear: string, birthdayMonth: string, birthdayDay: string) =>
      registrationSchema.safeParse({ ...form, birthYear, birthdayMonth, birthdayDay }).success
    expect(ok('1990', '2', '31')).toBe(false)
    expect(ok('1990', '4', '31')).toBe(false)
    expect(ok('1990', '2', '29')).toBe(false)
    expect(ok('1992', '2', '29')).toBe(true)
    expect(ok('1900', '1', '1')).toBe(true)
  })

  it('rejects a date after today in Manila', () => {
    vi.useFakeTimers()
    // 27 December in UTC, already 28 December in Manila.
    vi.setSystemTime(new Date('2026-12-27T20:00:00Z'))
    const day = (birthdayDay: string) =>
      registrationSchema.safeParse({ ...form, birthYear: '2026', birthdayMonth: '12', birthdayDay }).success
    expect(day('28')).toBe(true)
    expect(day('29')).toBe(false)
    vi.useRealTimers()
  })
})

describe('auto-link rules', () => {
  it('needs a proof besides the name', () => {
    expect(passesAutoLink(submission, member())).toBe(false)
  })

  it('passes on name plus birthday when the record has no contact', () => {
    expect(passesAutoLink(submission, member({ birthday: '1990-03-14' }))).toBe(true)
  })

  it.each([
    ['phone', { phone: '+63 917 000 0001' }],
    ['email', { email: 'TESTA@example.com' }],
  ])('does not pass on name plus %s alone', (_, over) => {
    expect(passesAutoLink(submission, member(over))).toBe(false)
  })

  it.each([
    [{ phone: '+63 917 000 0001' }, true],
    [{ email: 'TESTA@example.com' }, true],
    [{ phone: '09999999999', email: 'testa@example.com' }, true],
    [{ phone: '09999999999' }, false],
    [{ email: 'other@example.com' }, false],
    [{ phone: '09999999999', email: 'other@example.com' }, false],
  ])('needs a contact of the record to be equal: %o', (over, passes) => {
    expect(passesAutoLink(submission, member({ birthday: '1990-03-14', ...over }))).toBe(passes)
  })

  it('needs the full birthday, year included', () => {
    expect(passesAutoLink(submission, member({ birthday: '1985-03-14' }))).toBe(false)
    expect(passesAutoLink(submission, member({ birthday: '1990-03-15' }))).toBe(false)
  })

  it('needs a confident name even with every proof', () => {
    const other = member({ name: 'Other Person', birthday: '1990-03-14', email: 'testa@example.com' })
    expect(passesAutoLink(submission, other)).toBe(false)
  })

  it('links the only passing record', () => {
    const records = [member({ birthday: '1990-03-14' }), member({ id: 'm2' })]
    expect(pickAutoLink(submission, records)?.id).toBe('m1')
  })

  it('links nothing when two records pass', () => {
    const records = [member({ birthday: '1990-03-14' }), member({ id: 'm2', birthday: '1990-03-14' })]
    expect(pickAutoLink(submission, records)).toBeNull()
  })

  it('links nothing when the passing record is archived', () => {
    expect(pickAutoLink(submission, [member({ birthday: '1990-03-14', is_archived: true })])).toBeNull()
  })

  it('scores the best un-archived record, null when none is close', () => {
    expect(topRegistrationScore(submission, [member()])).toBeCloseTo(0.85)
    expect(topRegistrationScore(submission, [member({ birthday: '1990-03-14' })])).toBeCloseTo(0.95)
    expect(topRegistrationScore(submission, [member({ is_archived: true })])).toBeNull()
    expect(topRegistrationScore(submission, [member({ name: 'Zed Other' })])).toBeNull()
  })
})

describe('registrationLimitError', () => {
  const now = new Date('2026-12-27T12:00:00Z')
  const row = (status: 'pending' | 'rejected', hoursAgo: number) => ({
    status,
    created_at: new Date(now.getTime() - hoursAgo * 3_600_000).toISOString(),
  })

  it('allows one pending registration per phone', () => {
    expect(registrationLimitError([row('pending', 48)], now)).toBe('Registration under review.')
  })

  it('allows three submissions a day', () => {
    expect(registrationLimitError([row('rejected', 1), row('rejected', 2)], now)).toBeNull()
    expect(registrationLimitError([row('rejected', 1), row('rejected', 2), row('rejected', 3)], now)).toBe(
      'Daily limit reached. Retry tomorrow.',
    )
    expect(registrationLimitError([row('rejected', 1), row('rejected', 2), row('rejected', 25)], now)).toBeNull()
  })
})

describe('check-in page rules', () => {
  it('keeps the inviter only for a ticked first timer', () => {
    expect(checkInAnswers(true, ' Inviter ')).toEqual({ is_first_timer: true, invited_by: 'Inviter' })
    expect(checkInAnswers(undefined, 'Inviter')).toEqual({ is_first_timer: false, invited_by: null })
  })

  it('offers phone setup only to a new phone without the first-timer tick', () => {
    expect(showSetupCard('new', false)).toBe(true)
    expect(showSetupCard('new', true)).toBe(false)
    expect(showSetupCard('pending', false)).toBe(false)
    expect(showSetupCard('linked', false)).toBe(false)
    expect(showSetupCard('unavailable', false)).toBe(false)
  })

  it('takes the stored first name, else the first word of the name', () => {
    expect(firstNameOf({ first_name: 'Mary Ann', name: 'Mary Ann Sample' })).toBe('Mary Ann')
    expect(firstNameOf({ first_name: null, name: ' Testa Sample' })).toBe('Testa')
  })
})

describe('namesMatch', () => {
  const typed = (firstName: string, lastName: string) => ({ firstName, lastName })
  const record = { name: 'Testa Middle Sample', first_name: 'Testa', last_name: 'Sample' }

  it('matches first and last separately', () => {
    expect(namesMatch(typed('testa', 'SAMPLE'), record)).toBe(true)
    expect(namesMatch(typed('Testa', 'Sample'), { name: 'Testa Sample' })).toBe(true)
  })

  it.each([
    ['Sample', 'Sample'],
    ['Other', 'Sample'],
    ['Testa', 'Other'],
    ['Testa Other Third', 'Sample'],
    ['Testa', 'Sample Other Third'],
  ])('refuses "%s" "%s"', (first, last) => {
    expect(namesMatch(typed(first, last), record)).toBe(false)
  })

  it('refuses names added to a two-word first name', () => {
    const two = { name: 'Testa Duo Sample', first_name: 'Testa Duo', last_name: 'Sample' }
    expect(namesMatch(typed('Testa Duo', 'Sample'), two)).toBe(true)
    expect(namesMatch(typed('Testa Duo Other Third', 'Sample'), two)).toBe(false)
  })
})

describe('autoLinkHeld', () => {
  const match = member({ name: 'Testa Sample' })
  const same = { firstName: 'Testa', lastName: 'Sample' }
  const free = { match, hasAccount: false, otherDevices: 0, recentNames: [same, same] }

  it('holds a record with an account, another phone or three attempts', () => {
    expect(autoLinkHeld(free)).toBe(false)
    expect(autoLinkHeld({ ...free, hasAccount: true })).toBe(true)
    expect(autoLinkHeld({ ...free, otherDevices: 1 })).toBe(true)
    expect(autoLinkHeld({ ...free, recentNames: [same, same, same] })).toBe(true)
    const other = { firstName: 'Other', lastName: 'Person' }
    expect(autoLinkHeld({ ...free, recentNames: [same, same, other] })).toBe(false)
  })
})

describe('registrationSessionError', () => {
  it('closes a service at 150 registrations', () => {
    expect(registrationSessionError(149)).toBeNull()
    expect(registrationSessionError(150)).toBe('Registration closed for this service. Retry later.')
  })
})

describe('checkInsOfRegistrant', () => {
  it('keeps only rows under the registrant name', () => {
    const rows = [
      { id: 'a', raw_name: 'Testa Sample' },
      { id: 'b', raw_name: 'Other Sample' },
      { id: 'c', raw_name: null },
      { id: 'd', raw_name: 'sample testa' },
    ]
    expect(checkInsOfRegistrant(rows, 'Testa', 'Sample').map((r) => r.id)).toEqual(['a', 'd'])
  })
})

describe('phoneLinkFilter', () => {
  it('allows an unlinked phone or the same member', () => {
    expect(phoneLinkFilter('m1')).toBe('member_id.is.null,member_id.eq.m1')
  })
})
