// Page guard (src/components/ProtectedRoute.tsx) against the live matrix.

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

const useAuth = vi.fn()
vi.mock('../../components/AuthProvider', () => ({ useAuth: () => useAuth() }))
vi.mock('../../server/functions/rolePermissions', () => ({ getRolePermissions: vi.fn() }))
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }))

import { AdminRoute } from '../../components/ProtectedRoute'

const refreshPermissions = vi.fn()

function signedIn(role: string, permissionMatrix: unknown) {
  useAuth.mockReturnValue({
    user: { id: 'u1' },
    profile: { id: 'u1', role },
    isLoading: false,
    isAuthenticated: true,
    permissionMatrix,
    refreshPermissions,
  })
}

const page = () =>
  render(
    <AdminRoute requiredPermissions={['registration.read']}>
      <p>Page body</p>
    </AdminRoute>,
  )

beforeEach(() => {
  useAuth.mockReset()
  refreshPermissions.mockReset()
})

describe('AdminRoute', () => {
  it('shows the loading state while the matrix loads', () => {
    signedIn('registration', null)
    page()
    expect(screen.getByText('Loading...')).toBeInTheDocument()
    expect(screen.queryByText('Page body')).not.toBeInTheDocument()
    expect(screen.queryByText('Access Denied')).not.toBeInTheDocument()
  })

  it('shows the page when the matrix grants the permission', () => {
    signedIn('registration', { registration: ['registration.read'] })
    page()
    expect(screen.getByText('Page body')).toBeInTheDocument()
  })

  it('denies a role with zero rows', () => {
    signedIn('registration', { registration: [] })
    page()
    expect(screen.getByText('Access Denied')).toBeInTheDocument()
    expect(screen.queryByText('Page body')).not.toBeInTheDocument()
  })

  it('offers a retry after a failed matrix read', () => {
    signedIn('registration', 'error')
    page()
    expect(screen.getByText('Permission check failed.')).toBeInTheDocument()
    expect(screen.queryByText('Page body')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(refreshPermissions).toHaveBeenCalled()
  })

  it('shows the page to an admin while the matrix is still loading', () => {
    signedIn('admin', null)
    page()
    expect(screen.getByText('Page body')).toBeInTheDocument()
  })
})
