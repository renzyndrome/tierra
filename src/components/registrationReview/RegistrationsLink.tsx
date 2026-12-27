// Dashboard link to the Registrations tab, with the pending count.

import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useAuth } from '../AuthProvider'
import { Button } from '../ui/button'
import { getPendingRegistrationCount } from '../../server/functions/memberRegistrationAdmin'

export function RegistrationsLink() {
  const { session } = useAuth()
  const accessToken = session?.access_token
  const [count, setCount] = useState(0)

  useEffect(() => {
    if (!accessToken) return
    // The link works without the count.
    getPendingRegistrationCount({ data: { accessToken } })
      .then(setCount)
      .catch((err) => console.error('Error loading registration count:', err))
  }, [accessToken])

  return (
    <Link to="/admin/claims" search={{ tab: 'registrations' }}>
      <Button variant="outline">{count > 0 ? `Registrations (${count})` : 'Registrations'}</Button>
    </Link>
  )
}
