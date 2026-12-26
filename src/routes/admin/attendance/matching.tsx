// Admin — Name matching: every unmatched check-in across all services, grouped
// by the name typed. One choice links all check-ins of that name to a member.

import { createFileRoute, Link } from '@tanstack/react-router'
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useAuth } from '../../../components/AuthProvider'
import { AdminRoute } from '../../../components/ProtectedRoute'
import {
  getNameGroups,
  linkNameGroup,
  type NameGroupWithSuggestions,
} from '../../../server/functions/attendanceReports'
import { searchMembersForCheckin, createMemberFromCheckin } from '../../../server/functions/attendance'
import { normalizeName } from '../../../lib/nameMatch'
import type { NameSuggestionReason } from '../../../lib/attendanceReport'
import type { CheckinMemberOption } from '../../../lib/types'
import { Card, CardContent } from '../../../components/ui/card'
import { Button } from '../../../components/ui/button'

export const Route = createFileRoute('/admin/attendance/matching')({
  component: () => (
    <AdminRoute requiredPermissions={['registration.write']}>
      <NameMatching />
    </AdminRoute>
  ),
})

const REASON_LABELS: Record<NameSuggestionReason, string> = {
  linked_before: 'Linked before',
  email: 'Same email',
  phone: 'Same phone',
  initials: 'Initials',
  surname: 'Same surname',
  similar: 'Similar name',
  contains: 'Name contains',
}

const inputClass =
  'w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-[#8B1538] outline-none text-sm'

interface GroupCardProps {
  group: NameGroupWithSuggestions
  accessToken: string
  busy: boolean
  onLink: (group: NameGroupWithSuggestions, memberId: string, memberName: string) => void
  onCreate: (group: NameGroupWithSuggestions, name: string, force: boolean) => void
  // Clears the similar-member warning once the name is edited.
  onEditName: () => void
  duplicateNames: string[] | null
}

function GroupCard({ group, accessToken, busy, onLink, onCreate, onEditName, duplicateNames }: GroupCardProps) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<CheckinMemberOption[]>([])
  const [searchError, setSearchError] = useState('')
  const [searching, setSearching] = useState(false)
  const [newName, setNewName] = useState(group.displayName)
  const [showCreate, setShowCreate] = useState(false)
  const latestSearch = useRef(0)
  const searchId = `member-search-${group.key}`
  const nameId = `member-name-${group.key}`

  const search = async (value: string) => {
    setQuery(value)
    setSearchError('')
    const id = ++latestSearch.current
    if (value.trim().length < 2) {
      setResults([])
      setSearching(false)
      return
    }
    setSearching(true)
    try {
      const found = await searchMembersForCheckin({ data: { accessToken, query: value.trim() } })
      if (id === latestSearch.current) setResults(found)
    } catch {
      if (id === latestSearch.current) setSearchError('Member search failed. Retry.')
    } finally {
      if (id === latestSearch.current) setSearching(false)
    }
  }

  const dates =
    group.firstDate === group.lastDate ? group.firstDate : `${group.firstDate} to ${group.lastDate}`

  return (
    <Card>
      <CardContent className="p-4 space-y-3">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <p className="font-semibold text-gray-900">{group.displayName}</p>
            <p className="text-sm text-gray-600">
              {group.count} {group.count === 1 ? 'check-in' : 'check-ins'} · {dates}
            </p>
            <p className="text-xs text-gray-600">{group.services.join(', ')}</p>
            {group.spellings.length > 1 && (
              <p className="text-xs text-gray-600">
                Also typed: {group.spellings.filter((s) => s !== group.displayName).join(', ')}
              </p>
            )}
            {group.repeatedSessions > 0 && (
              <p className="mt-1 text-xs text-amber-800 bg-amber-50 rounded px-2 py-1">
                Typed more than once at {group.repeatedSessions}{' '}
                {group.repeatedSessions === 1 ? 'service' : 'services'}. Possibly different people. One link
                counts one person per service.
              </p>
            )}
          </div>
        </div>

        {group.suggestions.length > 0 && (
          <div>
            <p className="text-xs font-medium text-gray-600 mb-1">Suggested members</p>
            <div className="flex flex-wrap gap-2">
              {group.suggestions.map((s) => (
                <Button
                  key={s.id}
                  variant="outline"
                  disabled={busy}
                  onClick={() => onLink(group, s.id, s.name)}
                  className="h-auto min-h-11 py-1.5 text-left whitespace-normal max-w-full"
                >
                  <span>
                    <span className="block font-medium">{s.name}</span>
                    <span className="block text-xs text-gray-600">
                      {[s.satellite_name, ...s.reasons.map((r) => REASON_LABELS[r])].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </Button>
              ))}
            </div>
          </div>
        )}

        <div>
          <label htmlFor={searchId} className="text-xs font-medium text-gray-600">
            Search members
          </label>
          <input
            id={searchId}
            type="search"
            value={query}
            onChange={(e) => search(e.target.value)}
            placeholder="Name on the member record"
            autoComplete="off"
            className={`${inputClass} mt-1`}
          />
          {searchError && <p role="alert" className="text-xs text-red-700 mt-1">{searchError}</p>}
          {results.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-2">
              {results.map((m) => (
                <Button
                  key={m.id}
                  variant="outline"
                  disabled={busy}
                  onClick={() => onLink(group, m.id, m.name)}
                  className="h-auto min-h-11 py-1.5 text-left whitespace-normal max-w-full"
                >
                  <span>
                    <span className="block font-medium">{m.name}</span>
                    {m.satellite_name && <span className="block text-xs text-gray-600">{m.satellite_name}</span>}
                  </span>
                </Button>
              ))}
            </div>
          )}
          {query.trim().length >= 2 && results.length === 0 && !searchError && !searching && (
            <p className="text-xs text-gray-600 mt-1">No member found.</p>
          )}
        </div>

        {showCreate ? (
          <div className="border-t border-gray-100 pt-3">
            <label htmlFor={nameId} className="text-xs font-medium text-gray-600">
              Full name for the new member record
            </label>
            <div className="flex gap-2 mt-1 flex-wrap">
              <input
                id={nameId}
                value={newName}
                onChange={(e) => {
                  setNewName(e.target.value)
                  onEditName()
                }}
                autoComplete="off"
                className={`${inputClass} flex-1 min-w-48`}
              />
              <Button
                disabled={busy || newName.trim().length < 2}
                onClick={() => onCreate(group, newName.trim(), false)}
                className="bg-[#8B1538] hover:bg-[#6B0F2B] min-h-11"
              >
                Add member
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => setShowCreate(false)} className="min-h-11">
                Cancel
              </Button>
            </div>
            {duplicateNames && (
              <div role="alert" className="mt-2 p-3 bg-amber-50 text-amber-800 rounded-lg text-sm">
                <p>Similar members exist: {duplicateNames.join(', ')}. Link one above, or add a new record.</p>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => onCreate(group, newName.trim(), true)}
                  className="mt-2 min-h-11"
                >
                  Add anyway
                </Button>
              </div>
            )}
          </div>
        ) : (
          <Button variant="outline" disabled={busy} onClick={() => setShowCreate(true)} className="min-h-11">
            Add as member
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

function NameMatching() {
  const { session } = useAuth()
  const accessToken = session?.access_token

  const [groups, setGroups] = useState<NameGroupWithSuggestions[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [filter, setFilter] = useState('')
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [duplicates, setDuplicates] = useState<{ key: string; names: string[] } | null>(null)

  // keepError: reload after a failed action without erasing its message.
  const load = useCallback(
    async (keepError = false) => {
      if (!accessToken) return
      setLoading(true)
      if (!keepError) setError('')
      try {
        setGroups(await getNameGroups({ data: { accessToken } }))
      } catch (err) {
        if (!keepError) setError(err instanceof Error ? err.message : 'Unmatched names failed to load. Retry.')
      } finally {
        setLoading(false)
      }
    },
    [accessToken],
  )

  useEffect(() => {
    load()
  }, [load])

  const visible = useMemo(() => {
    const q = normalizeName(filter)
    return q ? groups.filter((g) => g.key.includes(q)) : groups
  }, [groups, filter])

  const totalCheckins = groups.reduce((sum, g) => sum + g.count, 0)

  const removeGroup = (key: string) => setGroups((prev) => prev.filter((g) => g.key !== key))

  const describe = (linked: number, dupes: number, skipped: number): string =>
    [
      `${linked} linked`,
      dupes > 0 ? `${dupes} already checked in (marked duplicate)` : '',
      skipped > 0 ? `${skipped} handled earlier` : '',
    ]
      .filter(Boolean)
      .join(', ')

  const handleLink = async (group: NameGroupWithSuggestions, memberId: string, memberName: string) => {
    if (!accessToken) return
    setBusyKey(group.key)
    setError('')
    setNotice('')
    try {
      const res = await linkNameGroup({ data: { accessToken, recordIds: group.recordIds, memberId } })
      removeGroup(group.key)
      setNotice(`"${group.displayName}" linked to ${memberName}: ${describe(res.linked, res.duplicates, res.skipped)}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Check-ins not linked. Retry.')
      // Some check-ins may be linked already: show the current list.
      load(true)
    } finally {
      setBusyKey(null)
    }
  }

  const handleCreate = async (group: NameGroupWithSuggestions, name: string, force: boolean) => {
    if (!accessToken) return
    setBusyKey(group.key)
    setError('')
    setNotice('')
    setDuplicates(null)
    let memberAdded = false
    try {
      const [firstId, ...rest] = group.recordIds
      const created = await createMemberFromCheckin({ data: { accessToken, recordId: firstId, name, force } })
      if (created.status === 'possible_duplicate') {
        setDuplicates({ key: group.key, names: created.matches.map((m) => m.name) })
        return
      }
      memberAdded = true
      const res =
        rest.length > 0
          ? await linkNameGroup({ data: { accessToken, recordIds: rest, memberId: created.memberId } })
          : { linked: 0, duplicates: 0, skipped: 0 }
      removeGroup(group.key)
      setNotice(`Member "${name}" added: ${describe(res.linked + 1, res.duplicates, res.skipped)}.`)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Member not added. Retry.'
      setError(
        memberAdded
          ? `Member "${name}" added and 1 check-in linked. Other check-ins not linked: ${message} Link the rest to "${name}" below.`
          : message,
      )
      load(true)
    } finally {
      setBusyKey(null)
    }
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-4xl mx-auto px-4 py-8">
        <div className="flex items-center justify-between flex-wrap gap-3 mb-6">
          <div>
            <div className="flex items-center gap-2 text-sm text-gray-600 mb-1">
              <Link to="/admin/attendance" className="hover:text-[#8B1538]">Attendance</Link>
              <span>/</span>
              <span>Name matching</span>
            </div>
            <h1 className="text-2xl font-bold text-gray-900">Name matching</h1>
            <p className="text-sm text-gray-600 mt-1">
              Unlinked check-ins, grouped by typed name. One link covers every check-in of the name.
            </p>
          </div>
          <Link to="/admin/attendance"><Button variant="outline">Back</Button></Link>
        </div>

        {error && <div role="alert" className="mb-4 p-3 bg-red-50 text-red-700 rounded-lg text-sm">{error}</div>}
        {notice && <div role="status" className="mb-4 p-3 bg-green-50 text-green-800 rounded-lg text-sm">{notice}</div>}

        {loading ? (
          <div className="py-20 text-center text-gray-600">Loading unmatched names…</div>
        ) : error && groups.length === 0 ? (
          <Button variant="outline" onClick={() => load()}>Retry</Button>
        ) : groups.length === 0 ? (
          <Card>
            <CardContent className="py-16 text-center text-gray-600">
              No unmatched names. Every check-in is linked to a member.
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <p className="text-sm text-gray-700">
                {groups.length} {groups.length === 1 ? 'name' : 'names'} · {totalCheckins} check-ins
              </p>
              <div className="w-full sm:w-64">
                <label htmlFor="name-filter" className="sr-only">Filter names</label>
                <input
                  id="name-filter"
                  type="search"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder="Filter names"
                  autoComplete="off"
                  className={inputClass}
                />
              </div>
            </div>
            {visible.length === 0 ? (
              <p className="text-sm text-gray-600">No name matches the filter.</p>
            ) : (
              visible.map((g) => (
                <GroupCard
                  key={g.key}
                  group={g}
                  accessToken={accessToken ?? ''}
                  busy={busyKey !== null}
                  onLink={handleLink}
                  onCreate={handleCreate}
                  onEditName={() => setDuplicates((d) => (d?.key === g.key ? null : d))}
                  duplicateNames={duplicates?.key === g.key ? duplicates.names : null}
                />
              ))
            )}
          </div>
        )}
      </div>
    </div>
  )
}
