// The member edit page loads once per member id: a token refresh must not
// reload the record, which would reset the form and wipe typed input.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { ComponentType } from 'react'

const auth = vi.hoisted(() => ({ token: 'token-1' }))
const getMemberWithRelations = vi.hoisted(() => vi.fn())

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: { component: ComponentType }) => ({
    ...options,
    useParams: () => ({ memberId: 'member-1' }),
  }),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
  useNavigate: () => vi.fn(),
}))
vi.mock('../../components/AuthProvider', () => ({
  useAuth: () => ({ session: { access_token: auth.token }, profile: { role: 'admin' } }),
}))
vi.mock('../../lib/useLivePermission', () => ({ useLivePermission: () => true }))
vi.mock('../../components/MemberForm', () => ({ MemberForm: () => <div>member form</div> }))
vi.mock('../../server/functions/members', () => ({
  getMemberWithRelations,
  updateMember: vi.fn(),
  getAllMembersLite: vi.fn(async () => []),
}))
vi.mock('../../server/functions/satellites', () => ({ getSatellites: vi.fn(async () => []) }))
vi.mock('../../server/functions/cellGroups', () => ({
  getAllCellGroups: vi.fn(async () => []),
  addMemberToCellGroup: vi.fn(),
  removeMemberFromCellGroup: vi.fn(),
}))

import { Route } from '../../routes/admin/members/$memberId/edit'

const EditPage = (Route as unknown as { component: ComponentType }).component

describe('member edit page', () => {
  beforeEach(() => {
    auth.token = 'token-1'
    getMemberWithRelations.mockReset()
    getMemberWithRelations.mockResolvedValue({ id: 'member-1', name: 'Test Person', cell_groups: [] })
  })

  it('does not reload the member when the access token changes', async () => {
    const view = render(<EditPage />)
    await screen.findByText('member form')

    auth.token = 'token-2'
    view.rerender(<EditPage />)
    await screen.findByText('member form')

    expect(getMemberWithRelations).toHaveBeenCalledTimes(1)
  })
})
