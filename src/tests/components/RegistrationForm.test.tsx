import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

const SAT = '11111111-1111-4111-8111-111111111111'
const CIRCLE = '22222222-2222-4222-8222-222222222222'
const MINISTRY = '33333333-3333-4333-8333-333333333333'

const submit = vi.hoisted(() => vi.fn(async (_: unknown) => ({ status: 'pending' as const })))

vi.mock('../../server/functions/memberRegistration', () => ({
  getRegistrationOptions: vi.fn(async () => ({
    satellites: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'North',
        circles: [
          { id: '22222222-2222-4222-8222-222222222222', name: 'Alpha' },
          { id: '44444444-4444-4444-8444-444444444444', name: 'Bravo' },
        ],
      },
    ],
    ministries: [{ id: '33333333-3333-4333-8333-333333333333', name: 'Music' }],
  })),
  submitRegistration: submit,
}))

import { RegistrationForm } from '../../components/registration/RegistrationForm'
import { daysInMonth, registrationStepErrors } from '../../lib/registration'

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

async function open() {
  render(<RegistrationForm qrToken="t" onClose={() => {}} />)
  await screen.findByText('Step 1 of 3')
}

function fillName() {
  type('First name', 'Testa')
  type('Last name', 'Sample')
  type('Month', '3')
  type('Day', '5')
  type('Year', '1990')
  press('Next')
}

function fillContact() {
  type('Mobile number', '+63 917 123 4567')
  type('Email address', 'testa@example.com')
  press('Next')
}

beforeEach(() => submit.mockClear())

describe('RegistrationForm', () => {
  it('blocks Next, marks the fields and focuses the first one', async () => {
    await open()
    press('Next')
    expect(screen.getByText('Step 1 of 3')).toBeTruthy()
    const first = screen.getByLabelText('First name')
    expect(document.activeElement).toBe(first)
    expect(first.getAttribute('aria-invalid')).toBe('true')
    expect(first.getAttribute('aria-describedby')).toBe('reg-firstName-error')
    expect(screen.getByText('Birth year required.')).toBeTruthy()
  })

  it('matches the day list to the month and year', async () => {
    await open()
    const days = () => (screen.getByLabelText('Day') as HTMLSelectElement).options.length - 1
    type('Month', '2')
    type('Year', '2024')
    expect(days()).toBe(29)
    type('Day', '29')
    type('Year', '2023')
    expect(days()).toBe(28)
    expect((screen.getByLabelText('Day') as HTMLSelectElement).value).toBe('')
    type('Month', '4')
    expect(days()).toBe(30)
  })

  it('keeps typed values across Back and Next', async () => {
    await open()
    fillName()
    type('Mobile number', '09171234567')
    press('Back')
    expect((screen.getByLabelText('First name') as HTMLInputElement).value).toBe('Testa')
    expect((screen.getByLabelText('Day') as HTMLSelectElement).value).toBe('5')
    press('Next')
    expect((screen.getByLabelText('Mobile number') as HTMLInputElement).value).toBe('09171234567')
  })

  it('filters circles and submits the unchanged payload shape', async () => {
    await open()
    fillName()
    fillContact()
    const circle = screen.getByLabelText(/^Quest Circle/) as HTMLInputElement
    expect(circle.disabled).toBe(true)
    expect(screen.getByText('Satellite first')).toBeTruthy()
    type('Satellite', SAT)
    fireEvent.focus(circle)
    fireEvent.change(circle, { target: { value: 'alp' } })
    const names = screen.getAllByRole('option').map((o) => o.textContent)
    expect(names).toContain('No circle')
    expect(names).toContain('Alpha')
    expect(names).not.toContain('Bravo')
    fireEvent.keyDown(circle, { key: 'Enter' })
    expect(circle.value).toBe('Alpha')
    press('Music')
    expect(screen.getByRole('button', { name: 'Music' }).getAttribute('aria-pressed')).toBe('true')
    press('Submit registration')
    await screen.findByText('Registration under review.')
    expect(submit).toHaveBeenCalledWith({
      data: {
        qrToken: 't',
        deviceKey: expect.any(String),
        form: {
          firstName: 'Testa',
          lastName: 'Sample',
          birthdayMonth: '3',
          birthdayDay: '5',
          birthYear: '1990',
          phone: '+63 917 123 4567',
          email: 'testa@example.com',
          satelliteId: SAT,
          cellGroupId: CIRCLE,
          disciplerName: '',
          yearJoined: '',
          ministryIds: [MINISTRY],
        },
      },
    })
  })
})

describe('registration step rules', () => {
  const form = { birthdayMonth: '', birthdayDay: '', birthYear: '', phone: '', email: 'a@example.com' }
  const phoneError = (phone: string) => registrationStepErrors(1, { ...form, phone }).phone

  it('accepts local, +63 and foreign numbers, and rejects short ones', () => {
    for (const ok of ['09171234567', '+63 917 123 4567', '+1 415 555 0100']) expect(phoneError(ok)).toBeUndefined()
    for (const bad of ['0917123456', '12345', 'abc']) expect(phoneError(bad)).toBe('Mobile number invalid.')
    expect(phoneError('')).toBe('Mobile number required.')
  })

  it('rejects a future birthday before other steps are filled', () => {
    const year = String(new Date().getFullYear())
    const errors = registrationStepErrors(0, { ...form, birthYear: year, birthdayMonth: '12', birthdayDay: '31' })
    // 31 December is today on one day of the year.
    if (!new Date().toISOString().startsWith(`${year}-12-31`)) expect(errors.birthdayDay).toBe('Birthday in the future.')
  })

  it('counts the days of a month', () => {
    expect(daysInMonth('2000', '2')).toBe(29)
    expect(daysInMonth('1900', '2')).toBe(28)
    expect(daysInMonth('', '')).toBe(31)
  })

  it('filters birth years by prefix and fills the picked row', async () => {
    await open()
    const year = screen.getByLabelText('Year') as HTMLInputElement
    const rows = () => screen.queryAllByRole('option').filter((o) => o.id.startsWith('reg-birthYear-'))
    fireEvent.focus(year)
    expect(rows().at(-1)?.textContent).toBe('1920')
    type('Year', '198')
    expect(rows().map((o) => o.textContent)).toEqual(
      ['1989', '1988', '1987', '1986', '1985', '1984', '1983', '1982', '1981', '1980'],
    )
    fireEvent.click(screen.getByRole('option', { name: '1985' }))
    expect(year.value).toBe('1985')
    expect(year.getAttribute('aria-expanded')).toBe('false')
  })

  it('accepts a typed year and moves through the list by keyboard', async () => {
    await open()
    const year = screen.getByLabelText('Year') as HTMLInputElement
    fireEvent.focus(year)
    type('Year', '1975')
    expect(year.value).toBe('1975')
    expect(year.getAttribute('aria-expanded')).toBe('false')
    fireEvent.keyDown(year, { key: 'ArrowDown' })
    fireEvent.keyDown(year, { key: 'ArrowDown' })
    fireEvent.keyDown(year, { key: 'Enter' })
    expect(year.value).toBe('1974')
    fireEvent.keyDown(year, { key: 'ArrowDown' })
    fireEvent.keyDown(year, { key: 'Escape' })
    expect(year.getAttribute('aria-expanded')).toBe('false')
  })

  it('clears year joined with Not sure and rejects a year before the list', async () => {
    await open()
    fillName()
    fillContact()
    type('Satellite', SAT)
    const joined = screen.getByLabelText(/^Year joined/) as HTMLInputElement
    type(/^Year joined/, '1985')
    press('Submit registration')
    expect(screen.getByText('Year invalid.')).toBeTruthy()
    expect(submit).not.toHaveBeenCalled()
    type(/^Year joined/, '2001')
    expect(joined.value).toBe('2001')
    fireEvent.click(joined)
    fireEvent.click(screen.getByRole('option', { name: 'Not sure' }))
    expect(joined.value).toBe('')
  })
})
