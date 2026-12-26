// Admin — Data check: active members with gaps in their records. Read only.

import { createFileRoute, Link } from '@tanstack/react-router'
import { useState, useEffect, useCallback, useRef } from 'react'
import { useAuth } from '../../../components/AuthProvider'
import { AdminRoute } from '../../../components/ProtectedRoute'
import { getMemberDataCheck } from '../../../server/functions/memberDataCheck'
import { GAP_KEYS, GAP_LABELS, type DataCheckRow, type GapKey } from '../../../lib/memberDataCheck'
import { searchRows } from '../../../lib/followUp'
import { Card, CardContent } from '../../../components/ui/card'
import { Button } from '../../../components/ui/button'

export const Route = createFileRoute('/admin/members/data-check')({
  component: () => (
    <AdminRoute requiredPermissions={['members.read']}>
      <DataCheckPage />
    </AdminRoute>
  ),
})

function DataCheckPage() {
  const { session } = useAuth()
  const accessToken = session?.access_token
  const [rows, setRows] = useState<DataCheckRow[] | null>(null)
  const [error, setError] = useState('')
  const [gap, setGap] = useState<GapKey>(GAP_KEYS[0])
  const [query, setQuery] = useState('')

  const latestLoad = useRef(0)

  const load = useCallback(async () => {
    if (!accessToken) return
    const id = ++latestLoad.current
    setError('')
    try {
      const result = await getMemberDataCheck({ data: { accessToken } })
      if (id === latestLoad.current) setRows(result)
    } catch (err) {
      console.error('Data check load failed:', err)
      if (id === latestLoad.current) setError('List not loaded. Retry.')
    }
  }, [accessToken])

  useEffect(() => {
    load()
  }, [load])

  const inGap = (rows ?? []).filter((r) => r.gaps.includes(gap))
  const shown = searchRows(inGap, query, ['name'])

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-3xl mx-auto px-4 py-6 space-y-4">
        <h1 className="text-2xl font-bold text-gray-900">Data check</h1>

        {error && (
          <div role="alert" className="p-3 bg-red-50 text-red-700 rounded-lg text-sm flex items-center justify-between gap-3 flex-wrap">
            <span>{error}</span>
            <Button variant="outline" className="min-h-11 sm:min-h-9" onClick={load}>Retry</Button>
          </div>
        )}

        {!rows ? (
          !error && <p className="py-12 text-center text-sm text-gray-500">Loading list…</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Record gap">
              {GAP_KEYS.map((key) => (
                <Button
                  key={key}
                  variant={gap === key ? 'default' : 'outline'}
                  aria-pressed={gap === key}
                  onClick={() => setGap(key)}
                  className={`min-h-11 sm:min-h-9 ${gap === key ? 'bg-[#8B1538] hover:bg-[#6B0F2B]' : ''}`}
                >
                  {GAP_LABELS[key]} ({rows.filter((r) => r.gaps.includes(key)).length})
                </Button>
              ))}
            </div>

            <div className="sm:w-64">
              <label htmlFor="search" className="block text-xs font-medium text-gray-600 mb-1">Search</label>
              <input
                id="search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full min-h-11 sm:min-h-9 px-3 py-1.5 border border-gray-300 rounded-md focus:ring-2 focus:ring-[#8B1538] outline-none text-sm bg-white"
              />
            </div>

            <p className="text-sm text-gray-600" aria-live="polite">{shown.length} of {inGap.length} members</p>

            {shown.length === 0 ? (
              <Card>
                <CardContent className="py-12 text-center text-gray-500">
                  {inGap.length === 0 ? 'No members with this gap.' : 'No match for the search.'}
                </CardContent>
              </Card>
            ) : (
              <ul className="rounded-lg border border-gray-200 bg-white divide-y divide-gray-100">
                {shown.map((row) => (
                  <li key={row.id}>
                    <Link
                      to="/admin/members/$memberId/edit"
                      params={{ memberId: row.id }}
                      className="flex min-h-11 items-center px-3 py-2 text-sm font-medium text-[#8B1538] underline hover:bg-gray-50"
                    >
                      {row.name}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  )
}
