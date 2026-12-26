// Admin — Services: pick one service and see who attended it. Read only.

import { createFileRoute, Link } from '@tanstack/react-router'
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { z } from 'zod'
import { useAuth } from '../../../components/AuthProvider'
import { AdminRoute } from '../../../components/ProtectedRoute'
import { getServiceTypes } from '../../../server/functions/attendance'
import { getServiceList, getServiceAttendees } from '../../../server/functions/attendanceServices'
import {
  attendeeCsvRows,
  filterAttendees,
  formatCheckinTime,
  sortAttendees,
  METHOD_LABELS,
  STATUS_LABELS,
  type AttendeeFilter,
  type AttendeeRow,
  type AttendeeSortKey,
  type ServiceListItem,
  type SortDirection,
} from '../../../lib/attendeeTable'
import { downloadWorkbook } from '../../../lib/export'
import { churchToday } from '../../../lib/sessionSchedule'
import type { ServiceType } from '../../../lib/types'
import { Card, CardContent } from '../../../components/ui/card'
import { Button } from '../../../components/ui/button'
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from '../../../components/ui/table'

const sessionParam = z.string().uuid()

export const Route = createFileRoute('/admin/attendance/services')({
  // An invalid id is dropped, so a bad link opens the page with nothing selected.
  validateSearch: (search: Record<string, unknown>): { session?: string } => {
    const parsed = sessionParam.safeParse(search.session)
    return { session: parsed.success ? parsed.data : undefined }
  },
  component: () => (
    <AdminRoute requiredPermissions={['registration.read']}>
      <AttendanceServices />
    </AdminRoute>
  ),
})

const selectClass =
  'w-full min-h-11 sm:min-h-9 px-3 py-1.5 border border-gray-300 rounded-md focus:ring-2 focus:ring-[#8B1538] outline-none text-sm bg-white'

type PeriodKey = 'year' | 'last_year' | 'quarter' | 'all'

const PERIOD_LABELS: Record<PeriodKey, string> = {
  year: 'This year',
  last_year: 'Last year',
  quarter: 'Last 3 months',
  all: 'All time',
}

const FILTER_LABELS: Record<AttendeeFilter, string> = {
  all: 'All',
  in_records: 'In records',
  not_in_records: 'Not in records',
  first_timers: 'First-timers',
}

// First and last service date of a preset period, by the church calendar.
function periodRange(period: PeriodKey, today: string): { from?: string; to?: string } {
  const year = Number(today.slice(0, 4))
  if (period === 'year') return { from: `${year}-01-01`, to: `${year}-12-31` }
  if (period === 'last_year') return { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` }
  if (period === 'quarter') {
    const d = new Date(`${today}T00:00:00Z`)
    d.setUTCDate(1)
    d.setUTCMonth(d.getUTCMonth() - 2)
    return { from: d.toISOString().slice(0, 10), to: today }
  }
  return {}
}

function longDate(dateStr: string): string {
  const date = new Date(`${dateStr}T00:00:00`)
  if (Number.isNaN(date.getTime())) return dateStr
  return date.toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
}

function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="p-3 bg-red-50 text-red-700 rounded-lg text-sm flex items-center justify-between gap-3 flex-wrap">
      <span>{message}</span>
      <Button variant="outline" className="min-h-11 sm:min-h-9" onClick={onRetry}>Retry</Button>
    </div>
  )
}

function AttendanceServices() {
  const { session } = useAuth()
  const accessToken = session?.access_token
  const { session: selectedId } = Route.useSearch()

  const [services, setServices] = useState<ServiceListItem[]>([])
  const [serviceTypes, setServiceTypes] = useState<ServiceType[]>([])
  const [period, setPeriod] = useState<PeriodKey>('year')
  const [serviceFilter, setServiceFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // Only the latest request may update the screen (fast filter changes).
  const latestLoad = useRef(0)

  const load = useCallback(async () => {
    if (!accessToken) return
    const id = ++latestLoad.current
    setLoading(true)
    setError('')
    try {
      const [list, types] = await Promise.all([
        getServiceList({
          data: {
            accessToken,
            ...periodRange(period, churchToday()),
            serviceTypeId: serviceFilter || undefined,
          },
        }),
        getServiceTypes({ data: { accessToken } }),
      ])
      if (id !== latestLoad.current) return
      setServices(list)
      setServiceTypes(types)
    } catch (err) {
      console.error('Service list load failed:', err)
      if (id === latestLoad.current) setError('Services failed to load. Retry.')
    } finally {
      if (id === latestLoad.current) setLoading(false)
    }
  }, [accessToken, period, serviceFilter])

  useEffect(() => {
    load()
  }, [load])

  // With no service in the link, the latest service with attendees opens.
  const navigate = Route.useNavigate()
  useEffect(() => {
    if (selectedId) return
    const latest = services.find((s) => s.attendance > 0)
    if (latest) navigate({ search: { session: latest.id }, replace: true })
  }, [selectedId, services, navigate])

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-7xl mx-auto px-4 py-6">
        <div className="flex items-center justify-between flex-wrap gap-3 mb-6">
          <div>
            <div className="flex items-center gap-2 text-sm text-gray-500 mb-1">
              <Link to="/admin/attendance" className="hover:text-[#8B1538]">Attendance</Link>
              <span>/</span>
              <span>Services</span>
            </div>
            <h1 className="text-2xl font-bold text-gray-900">Services</h1>
          </div>
          <Link to="/admin/attendance"><Button variant="outline" className="min-h-11 sm:min-h-9">Back</Button></Link>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)] gap-6 items-start">
          <aside className="min-w-0 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="min-w-0">
                <label htmlFor="period" className="block text-xs font-medium text-gray-600 mb-1">Period</label>
                <select id="period" value={period} onChange={(e) => setPeriod(e.target.value as PeriodKey)} className={selectClass}>
                  {(Object.keys(PERIOD_LABELS) as PeriodKey[]).map((key) => (
                    <option key={key} value={key}>{PERIOD_LABELS[key]}</option>
                  ))}
                </select>
              </div>
              <div className="min-w-0">
                <label htmlFor="service" className="block text-xs font-medium text-gray-600 mb-1">Service type</label>
                <select id="service" value={serviceFilter} onChange={(e) => setServiceFilter(e.target.value)} className={selectClass}>
                  <option value="">All services</option>
                  {serviceTypes.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
            </div>

            {error ? (
              <LoadError message={error} onRetry={load} />
            ) : loading ? (
              <p className="py-8 text-center text-sm text-gray-500">Loading services…</p>
            ) : services.length === 0 ? (
              <p className="py-8 text-center text-sm text-gray-500">No services in this period.</p>
            ) : (
              <ul className="max-h-72 lg:max-h-[70vh] overflow-y-auto rounded-lg border border-gray-200 bg-white divide-y divide-gray-100">
                {services.map((s) => {
                  const selected = s.id === selectedId
                  return (
                    <li key={s.id}>
                      <Link
                        to="/admin/attendance/services"
                        search={{ session: s.id }}
                        aria-current={selected ? 'true' : undefined}
                        className={`relative flex min-h-11 sm:min-h-9 items-center justify-between gap-3 px-3 py-2 border-l-4 ${
                          selected ? 'border-[#8B1538] bg-[#8B1538]/10' : 'border-transparent hover:bg-gray-50'
                        }`}
                      >
                        <span className="min-w-0">
                          <span className="block text-sm font-medium text-gray-900">{longDate(s.session_date)}</span>
                          <span className="block text-xs text-gray-600 break-words">
                            {[s.service_name, s.satellite_name].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-2">
                          {s.is_open && (
                            <span className="rounded bg-green-100 px-1.5 py-0.5 text-xs text-green-800">Open</span>
                          )}
                          <span className="text-sm font-semibold text-gray-900">
                            {s.attendance}
                            <span className="sr-only"> attendance</span>
                          </span>
                        </span>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            )}
          </aside>

          <main className="min-w-0">
            {selectedId && accessToken ? (
              // Keyed: search, filter and sort start fresh for each service.
              <ServiceDetail key={selectedId} sessionId={selectedId} accessToken={accessToken} />
            ) : (
              <Card>
                <CardContent className="py-16 text-center text-gray-500">Service not selected.</CardContent>
              </Card>
            )}
          </main>
        </div>
      </div>
    </div>
  )
}

interface SortState {
  key: AttendeeSortKey
  direction: SortDirection
}

interface SortHeadProps {
  label: string
  column: AttendeeSortKey
  sort: SortState
  onSort: (column: AttendeeSortKey) => void
}

function SortHead({ label, column, sort, onSort }: SortHeadProps) {
  const active = sort.key === column
  return (
    <TableHead aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button
        type="button"
        onClick={() => onSort(column)}
        className="inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-0 items-center gap-1 font-medium hover:text-[#8B1538]"
      >
        {label}
        <span aria-hidden="true" className="inline-block w-3">
          {active ? (sort.direction === 'asc' ? '↑' : '↓') : ''}
        </span>
      </button>
    </TableHead>
  )
}

function ServiceDetail({ sessionId, accessToken }: { sessionId: string; accessToken: string }) {
  const [detail, setDetail] = useState<{ service: ServiceListItem; attendees: AttendeeRow[] } | null>(null)
  const [error, setError] = useState('')
  const [exportError, setExportError] = useState('')
  const [exporting, setExporting] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<AttendeeFilter>('all')
  const [sort, setSort] = useState<SortState>({ key: 'time', direction: 'asc' })

  const latestLoad = useRef(0)

  const load = useCallback(async () => {
    const id = ++latestLoad.current
    setError('')
    try {
      const result = await getServiceAttendees({ data: { accessToken, sessionId } })
      if (id === latestLoad.current) setDetail(result)
    } catch (err) {
      console.error('Attendee load failed:', err)
      if (id !== latestLoad.current) return
      const missing = err instanceof Error && err.message === 'Service not found'
      setError(missing ? 'Service not found. Select another service.' : 'Attendees failed to load. Retry.')
    }
  }, [accessToken, sessionId])

  useEffect(() => {
    load()
  }, [load])

  const attendees = detail?.attendees
  const counts = useMemo(() => {
    const keys = Object.keys(FILTER_LABELS) as AttendeeFilter[]
    return new Map(keys.map((key) => [key, filterAttendees(attendees ?? [], '', key).length]))
  }, [attendees])
  const shown = useMemo(
    () => sortAttendees(filterAttendees(attendees ?? [], query, filter), sort.key, sort.direction),
    [attendees, query, filter, sort],
  )

  const toggleSort = (column: AttendeeSortKey) => {
    setSort((current) => ({
      key: column,
      direction: current.key === column && current.direction === 'asc' ? 'desc' : 'asc',
    }))
  }

  if (!detail) {
    return error ? (
      <LoadError message={error} onRetry={load} />
    ) : (
      <p className="py-20 text-center text-gray-500">Loading attendees…</p>
    )
  }

  const { service } = detail

  // The file holds the rows on screen: same search, filter and order.
  const handleExport = async () => {
    setExporting(true)
    setExportError('')
    try {
      await downloadWorkbook(`attendance-${service.session_date}`, [
        { name: 'Attendees', rows: attendeeCsvRows(shown) },
      ])
    } catch (err) {
      console.error('Attendee export failed:', err)
      setExportError('Export failed. Retry.')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="space-y-4">
      {error && <LoadError message={error} onRetry={load} />}

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-bold text-gray-900 break-words">{service.service_name}</h2>
          <p className="text-sm text-gray-600 break-words">
            {[longDate(service.session_date), service.satellite_name, service.title].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            className="min-h-11 sm:min-h-9"
            disabled={exporting || shown.length === 0}
            onClick={handleExport}
          >
            {exporting ? 'Exporting…' : 'Export to Excel'}
          </Button>
          <Link to="/admin/attendance/$sessionId" params={{ sessionId }}>
            <Button variant="outline" className="min-h-11 sm:min-h-9">Manage service</Button>
          </Link>
        </div>
      </div>
      {exportError && <p role="alert" className="text-sm text-red-700">{exportError}</p>}

      <div className="flex flex-wrap items-end gap-2">
        <div className="w-full sm:w-64">
          <label htmlFor="attendee-search" className="block text-xs font-medium text-gray-600 mb-1">
            Search attendees
          </label>
          <input
            id="attendee-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={selectClass}
          />
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Attendee filter">
          {(Object.keys(FILTER_LABELS) as AttendeeFilter[]).map((key) => (
            <Button
              key={key}
              variant={filter === key ? 'default' : 'outline'}
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
              className={`min-h-11 sm:min-h-9 ${filter === key ? 'bg-[#8B1538] hover:bg-[#6B0F2B]' : ''}`}
            >
              {FILTER_LABELS[key]} ({counts.get(key) ?? 0})
            </Button>
          ))}
        </div>
      </div>

      <p className="text-sm text-gray-600" aria-live="polite">
        {shown.length} of {detail.attendees.length} attendees
      </p>

      {shown.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-gray-500">
            {detail.attendees.length === 0
              ? 'No check-ins for this service.'
              : query.trim()
                ? 'No attendee matches the search.'
                : 'No attendee in this filter.'}
          </CardContent>
        </Card>
      ) : (
        <div className="relative min-w-0 overflow-x-auto rounded-lg border border-gray-200 bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>#</TableHead>
                <SortHead label="Name" column="name" sort={sort} onSort={toggleSort} />
                <SortHead label="Satellite" column="satellite" sort={sort} onSort={toggleSort} />
                <SortHead label="Status" column="status" sort={sort} onSort={toggleSort} />
                <SortHead label="Check-in by" column="method" sort={sort} onSort={toggleSort} />
                <TableHead>First-timer</TableHead>
                <TableHead>Invited by</TableHead>
                <SortHead label="Time" column="time" sort={sort} onSort={toggleSort} />
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((a, i) => (
                <TableRow key={a.id}>
                  <TableCell className="text-gray-500">{i + 1}</TableCell>
                  <TableCell>
                    {a.member_id ? (
                      <Link
                        to="/directory/members/$memberId"
                        params={{ memberId: a.member_id }}
                        className="inline-flex min-h-11 sm:min-h-8 items-center font-medium text-[#8B1538] underline"
                      >
                        {a.name}
                      </Link>
                    ) : (
                      <span className="inline-flex min-h-11 sm:min-h-8 items-center font-medium text-gray-900">{a.name}</span>
                    )}
                    {a.typed_name && a.typed_name !== a.name && (
                      <span className="block text-xs text-gray-600">Typed: {a.typed_name}</span>
                    )}
                  </TableCell>
                  <TableCell>{a.satellite_name ?? '-'}</TableCell>
                  <TableCell>
                    <span
                      className={`rounded px-2 py-0.5 text-xs ${
                        a.in_records ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {STATUS_LABELS[a.status]}
                    </span>
                  </TableCell>
                  <TableCell>{METHOD_LABELS[a.method]}</TableCell>
                  <TableCell>{a.is_first_timer ? 'Yes' : 'No'}</TableCell>
                  <TableCell>{a.invited_by || '-'}</TableCell>
                  <TableCell>{formatCheckinTime(a.checked_in_at)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
