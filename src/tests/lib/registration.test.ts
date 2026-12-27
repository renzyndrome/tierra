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

  it.each([
    ['birthday', { birthday: '1990-03-14' }],
    ['phone', { phone: '+63 917 000 0001' }],
    ['email', { email: 'TESTA@example.com' }],
  ])('passes on name plus %s', (_, over) => {
    expect(passesAutoLink(submission, member(over))).toBe(true)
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
    const records = [member({ birthday: '1990-03-14' }), member({ id: 'm2', phone: '09170000001' })]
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
