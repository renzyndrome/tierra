// Member search box: type a name, pick one record.

import { useEffect, useState } from 'react'
import { searchMembers } from '../../server/functions/members'
import { Input } from '../ui/input'
import { Label } from '../ui/label'

export interface PickedMember {
  id: string
  name: string
}

export function MemberPicker({
  id,
  label,
  accessToken,
  selected,
  onSelect,
  excludeId,
}: {
  id: string
  label: string
  accessToken: string
  selected: PickedMember | null
  onSelect: (member: PickedMember | null) => void
  excludeId?: string
}) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<PickedMember[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    setResults(null)
    setError('')
    const q = query.trim()
    if (q.length < 2) return
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const members = await searchMembers({ data: { accessToken, query: q, limit: 8 } })
        if (!cancelled) setResults(members.map((m) => ({ id: m.id, name: m.name })))
      } catch {
        if (!cancelled) setError('Search failed. Retry.')
      }
    }, 300)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [query, accessToken])

  if (selected) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-gray-500">{label}:</span>
        <span className="font-medium text-gray-900 break-words">{selected.name}</span>
        <button
          type="button"
          onClick={() => onSelect(null)}
          className="min-h-11 px-2 font-semibold text-[#8B1538] hover:underline"
        >
          Change
        </button>
      </div>
    )
  }

  const options = results?.filter((m) => m.id !== excludeId) ?? null
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} value={query} placeholder="Member name" onChange={(e) => setQuery(e.target.value)} />
      {error && <p className="text-sm text-red-600">{error}</p>}
      {options && options.length === 0 && <p className="text-sm text-gray-500">No matching record.</p>}
      {options && options.length > 0 && (
        <ul className="max-h-48 overflow-y-auto rounded-md border border-gray-200 divide-y divide-gray-100">
          {options.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => {
                  onSelect(m)
                  setQuery('')
                }}
                className="w-full min-h-11 px-3 py-2 text-left text-sm hover:bg-gray-50"
              >
                {m.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
