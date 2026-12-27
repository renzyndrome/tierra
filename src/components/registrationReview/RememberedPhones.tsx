// Phones that check in as this member without typing. members.write only.

import { useCallback, useEffect, useState } from 'react'
import { useConfirm } from '../ui/confirm-dialog'
import { useToast } from '../ui/toast'
import { Button } from '../ui/button'
import {
  getMemberDevices,
  removeMemberDevice,
  type RememberedPhone,
} from '../../server/functions/memberRegistrationAdmin'

const formatDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : 'Never'

export function RememberedPhones({ accessToken, memberId }: { accessToken: string; memberId: string }) {
  const confirm = useConfirm()
  const toast = useToast()
  const [phones, setPhones] = useState<RememberedPhone[] | null>(null)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!accessToken) return
    setError('')
    try {
      setPhones(await getMemberDevices({ data: { accessToken, memberId } }))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Phones failed to load. Retry.')
    }
  }, [accessToken, memberId])

  useEffect(() => {
    setPhones(null)
    load()
  }, [load])

  const remove = async (deviceId: string) => {
    const ok = await confirm({ title: 'Remove phone', confirmLabel: 'Remove', destructive: true })
    if (!ok) return
    setBusyId(deviceId)
    try {
      await removeMemberDevice({ data: { accessToken, memberId, deviceId } })
      toast.success('Phone removed.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Phone not removed. Retry.')
    } finally {
      await load()
      setBusyId(null)
    }
  }

  return (
    <section className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
      <h3 className="px-5 py-3.5 border-b border-gray-100 font-semibold text-gray-900">Remembered phones</h3>
      <div className="px-5 py-4">
        {error ? (
          <div className="space-y-2">
            <p className="text-sm text-red-600">{error}</p>
            <Button variant="outline" size="sm" onClick={load}>
              Retry
            </Button>
          </div>
        ) : !phones ? (
          <p className="text-sm text-gray-500">Loading…</p>
        ) : phones.length === 0 ? (
          <p className="text-sm text-gray-500">No remembered phones.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {phones.map((phone) => (
              <li key={phone.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900 break-words">{phone.label || 'Phone'}</p>
                  <p className="text-xs text-gray-500">First seen: {formatDate(phone.created_at)}</p>
                  <p className="text-xs text-gray-500">Last seen: {formatDate(phone.last_seen_at)}</p>
                </div>
                <Button variant="outline" size="sm" disabled={busyId !== null} onClick={() => remove(phone.id)}>
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
