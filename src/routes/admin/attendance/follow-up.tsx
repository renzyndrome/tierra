// Admin — Follow-up: first-timers and absent members. Read only.

import { createFileRoute, Link } from '@tanstack/react-router'
import { useState, useEffect, useCallback, useRef } from 'react'
import { useAuth } from '../../../components/AuthProvider'
import { AdminRoute } from '../../../components/ProtectedRoute'
import { getFirstTimers, getAbsentMembers } from '../../../server/functions/attendanceFollowUp'
import {
  ABSENT_WEEKS,
  defaultRange,
  searchRows,
  sortRows,
  toCsv,
  type AbsentRow,
  type AbsentWeeks,
  type FirstTimerRow,
  type SortDirection,
} from '../../../lib/followUp'
import { churchToday } from '../../../lib/sessionSchedule'
import { Card, CardContent } from '../../../components/ui/card'
import { Button } from '../../../components/ui/button'
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from '../../../components/ui/table'

export const Route = createFileRoute('/admin/attendance/follow-up')({
  component: () => (
    <AdminRoute requiredPermissions={['registration.read']}>
      <FollowUpPage />
    </AdminRoute>
  ),
})

const inputClass =
  'w-full min-h-11 sm:min-h-9 px-3 py-1.5 border border-gray-300 rounded-md focus:ring-2 focus:ring-[#8B1538] outline-none text-sm bg-white'
const labelClass = 'block text-xs font-medium text-gray-600 mb-1'

type Tab = 'first_timers' | 'absent'
const TAB_LABELS: Record<Tab, string> = { first_timers: 'First-timers', absent: 'Absent' }

interface Column<T> {
  key: keyof T & string
  label: string
}

const FIRST_TIMER_COLUMNS: Column<FirstTimerRow>[] = [
  { key: 'name', label: 'Name' },
  { key: 'service_date', label: 'Service date' },
  { key: 'invited_by', label: 'Invited by' },
  { key: 'times_since', label: 'Seen since' },
]

const ABSENT_COLUMNS: Column<AbsentRow>[] = [
  { key: 'name', label: 'Name' },
  { key: 'last_seen', label: 'Last seen' },
  { key: 'services', label: 'Services' },
  { key: 'circle', label: 'Quest Circle' },
  { key: 'leader', label: 'Leader' },
]

const CONTACT_COLUMNS = [
  { key: 'phone', label: 'Phone' },
  { key: 'email', label: 'Email address' },
] as const

function FollowUpPage() {
  const { session } = useAuth()
  const accessToken = session?.access_token
  const [tab, setTab] = useState<Tab>('first_timers')
  const [range, setRange] = useState(() => defaultRange(churchToday()))
  const [weeks, setWeeks] = useState<AbsentWeeks>(ABSENT_WEEKS[0])

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-7xl mx-auto px-4 py-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm text-gray-500 mb-1">
              <Link to="/admin/attendance" className="hover:text-[#8B1538]">Attendance</Link>
              <span>/</span>
              <span>Follow-up</span>
            </div>
            <h1 className="text-2xl font-bold text-gray-900">Follow-up</h1>
          </div>
          <Link to="/admin/attendance"><Button variant="outline" className="min-h-11 sm:min-h-9">Back</Button></Link>
        </div>

        <div className="flex flex-wrap gap-2" role="group" aria-label="List">
          {(Object.keys(TAB_LABELS) as Tab[]).map((key) => (
            <Button
              key={key}
              variant={tab === key ? 'default' : 'outline'}
              aria-pressed={tab === key}
              onClick={() => setTab(key)}
              className={`min-h-11 sm:min-h-9 ${tab === key ? 'bg-[#8B1538] hover:bg-[#6B0F2B]' : ''}`}
            >
              {TAB_LABELS[key]}
            </Button>
          ))}
        </div>

        {tab === 'first_timers' ? (
          <>
            <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
              <div className="min-w-0">
                <label htmlFor="from" className={labelClass}>From</label>
                <input
                  id="from"
                  type="date"
                  value={range.from}
                  max={range.to}
                  onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div className="min-w-0">
                <label htmlFor="to" className={labelClass}>To</label>
                <input
                  id="to"
                  type="date"
                  value={range.to}
                  min={range.from}
                  onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })}
                  className={inputClass}
                />
              </div>
            </div>
            {accessToken && <FirstTimers accessToken={accessToken} from={range.from} to={range.to} />}
          </>
        ) : (
          <>
            <div className="sm:max-w-48">
              <label htmlFor="weeks" className={labelClass}>Absent for</label>
              <select
                id="weeks"
                value={weeks}
                onChange={(e) => setWeeks(Number(e.target.value) as AbsentWeeks)}
                className={inputClass}
              >
                {ABSENT_WEEKS.map((w) => (
                  <option key={w} value={w}>{w} weeks</option>
                ))}
              </select>
            </div>
            {accessToken && <Absent accessToken={accessToken} weeks={weeks} />}
          </>
        )}
      </div>
    </div>
  )
}

function FirstTimers({ accessToken, from, to }: { accessToken: string; from: string; to: string }) {
  const fetchList = useCallback(
    () => getFirstTimers({ data: { accessToken, from, to } }),
    [accessToken, from, to],
  )
  return (
    <FollowUpList
      fetchList={fetchList}
      columns={FIRST_TIMER_COLUMNS}
      file="first-timers"
      empty="No first-timers in this period."
    />
  )
}

function Absent({ accessToken, weeks }: { accessToken: string; weeks: AbsentWeeks }) {
  const fetchList = useCallback(
    () => getAbsentMembers({ data: { accessToken, weeks } }),
    [accessToken, weeks],
  )
  return (
    <FollowUpList fetchList={fetchList} columns={ABSENT_COLUMNS} file="absent" empty="No absent members." />
  )
}

interface ListRow {
  id: string
  member_id: string | null
  name: string
  phone?: string | null
  email?: string | null
}

function FollowUpList<T extends ListRow>({
  fetchList,
  columns: baseColumns,
  file,
  empty,
}: {
  fetchList: () => Promise<{ canSeeContact: boolean; rows: T[] }>
  columns: Column<T>[]
  file: string
  empty: string
}) {
  const [list, setList] = useState<{ canSeeContact: boolean; rows: T[] } | null>(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<{ key: keyof T & string; direction: SortDirection } | null>(null)

  // Only the latest request may update the screen (fast filter changes).
  const latestLoad = useRef(0)

  const load = useCallback(async () => {
    const id = ++latestLoad.current
    setError('')
    setList(null)
    try {
      const result = await fetchList()
      if (id === latestLoad.current) setList(result)
    } catch (err) {
      console.error('Follow-up list load failed:', err)
      if (id === latestLoad.current) setError('List not loaded. Retry.')
    }
  }, [fetchList])

  useEffect(() => {
    load()
  }, [load])

  if (error) {
    return (
      <div role="alert" className="p-3 bg-red-50 text-red-700 rounded-lg text-sm flex items-center justify-between gap-3 flex-wrap">
        <span>{error}</span>
        <Button variant="outline" className="min-h-11 sm:min-h-9" onClick={load}>Retry</Button>
      </div>
    )
  }
  if (!list) return <p className="py-12 text-center text-sm text-gray-500">Loading list…</p>

  const columns: Column<T>[] = list.canSeeContact
    ? [...baseColumns, ...(CONTACT_COLUMNS as unknown as Column<T>[])]
    : baseColumns
  const found = searchRows(list.rows, query, columns.map((c) => c.key))
  const shown = sort ? sortRows(found, sort.key, sort.direction) : found

  const toggleSort = (key: keyof T & string) =>
    setSort({ key, direction: sort?.key === key && sort.direction === 'asc' ? 'desc' : 'asc' })

  // The file holds the rows on screen: same search and order.
  const handleExport = () => {
    const csv = toCsv(
      columns.map((c) => c.label),
      shown.map((row) => columns.map((c) => row[c.key] as string | number | null)),
    )
    const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8;' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `${file}-${churchToday()}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="w-full sm:w-64">
          <label htmlFor="search" className={labelClass}>Search</label>
          <input id="search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} className={inputClass} />
        </div>
        <Button variant="outline" className="min-h-11 sm:min-h-9" disabled={shown.length === 0} onClick={handleExport}>
          Export CSV
        </Button>
      </div>

      <p className="text-sm text-gray-600" aria-live="polite">{shown.length} of {list.rows.length} people</p>

      {shown.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-gray-500">
            {list.rows.length === 0 ? empty : 'No match for the search.'}
          </CardContent>
        </Card>
      ) : (
        <div className="relative min-w-0 overflow-x-auto rounded-lg border border-gray-200 bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                {columns.map((c) => (
                  <TableHead
                    key={c.key}
                    aria-sort={sort?.key === c.key ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort(c.key)}
                      className="inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-0 items-center gap-1 font-medium hover:text-[#8B1538]"
                    >
                      {c.label}
                      <span aria-hidden="true" className="inline-block w-3">
                        {sort?.key === c.key ? (sort.direction === 'asc' ? '↑' : '↓') : ''}
                      </span>
                    </button>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((row) => (
                <TableRow key={row.id}>
                  {columns.map((c) => (
                    <TableCell key={c.key}>
                      {c.key === 'name' && row.member_id ? (
                        <Link
                          to="/directory/members/$memberId"
                          params={{ memberId: row.member_id }}
                          className="inline-flex min-h-11 sm:min-h-8 items-center font-medium text-[#8B1538] underline"
                        >
                          {row.name}
                        </Link>
                      ) : (
                        String(row[c.key] ?? '') || '-'
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
