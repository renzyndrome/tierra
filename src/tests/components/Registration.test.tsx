// Birth year field on the form and the discipler match line on the admin card.

import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('../../server/functions/memberRegistration', () => ({
  getRegistrationOptions: vi.fn(async () => ({ satellites: [], ministries: [] })),
  submitRegistration: vi.fn(),
}))
vi.mock('../../server/functions/members', () => ({ searchMembers: vi.fn() }))

import { RegistrationForm } from '../../components/registration/RegistrationForm'
import { RegistrationCard } from '../../components/registrationReview/RegistrationCard'
import type { RegistrationItem } from '../../server/functions/memberRegistrationAdmin'

const item = (discipler_candidates: RegistrationItem['discipler_candidates']): RegistrationItem => ({
  registration: {
    id: 'r1', device_id: null, session_id: null, first_name: 'Testa', last_name: 'Sample', birthday_month: 3,
    birthday_day: 5, birth_year: 1990, phone: '09170000000', email: 'testa@example.com', satellite_id: null,
    cell_group_id: null, discipler_name: 'Guide Typed', ministry_ids: [], year_joined: null, status: 'pending',
    matched_member_id: null, top_score: null, auto_linked: false, resolved_by: null, resolved_at: null, note: null,
    created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
  },
  satellite_name: null,
  circle_name: null,
  ministry_names: [],
  service_label: null,
  matched_member_name: null,
  has_account: false,
  candidates: [],
  discipler_candidates,
})

const noop = () => {}
const card = (candidates: RegistrationItem['discipler_candidates']) =>
  render(
    <RegistrationCard
      item={item(candidates)}
      accessToken="token"
      canWrite={false}
      canInvite={false}
      busy={false}
      onLink={noop}
      onNewMember={noop}
      onReject={noop}
      onSendLogin={noop}
    />,
  )

describe('RegistrationForm', () => {
  it('asks for a numeric birth year', async () => {
    render(<RegistrationForm qrToken="t" onClose={noop} />)
    const input = await screen.findByLabelText('Birth year')
    expect(input.getAttribute('inputmode')).toBe('numeric')
    expect(input.getAttribute('maxlength')).toBe('4')
    expect(input.hasAttribute('required')).toBe(true)
  })
})

describe('RegistrationCard', () => {
  it('shows the full birthday and the best discipler match', () => {
    card([{ id: 'm2', name: 'Guide Record', satellite_name: null, score: 0.9 }])
    expect(screen.getByText('Mar 5, 1990')).toBeTruthy()
    expect(screen.getByText('Guide Typed')).toBeTruthy()
    expect(screen.getByText('Record match: Guide Record (90%)')).toBeTruthy()
  })

  it('states when no record matches the typed discipler', () => {
    card([])
    expect(screen.getByText('No record match')).toBeTruthy()
  })
})
