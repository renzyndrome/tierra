// Service Attendance management surface: session list, create session, and the
// live projectable QR display. Shared by the standalone /admin/attendance route
// (full page) and the admin dashboard "Attendance" tab (embedded).

import { Link, useNavigate } from '@tanstack/react-router'
import { useState, useEffect, useCallback, useMemo } from 'react'
import { useAuth } from './AuthProvider'
import {
  getSessions,
  getServiceTypes,
  createSession,
  setSessionOpen,
  closeOverdueSessions,
} from '../server/functions/attendance'
import { getSatellites } from '../server/functions/satellites'
import { usePermissionCheck } from '../lib/useLivePermission'
import { MAIN_SATELLITE_NAME } from '../lib/constants'
import { AUTO_CLOSE_AFTER_DAYS } from '../lib/sessionSchedule'
import type { ServiceSessionWithRelations, ServiceType, SatelliteRow, PropheticWordSetSummary } from '../lib/types'
import { getPropheticSets } from '../server/functions/propheticSets'
import { PropheticSetSelect, matchingSet } from './PropheticSetSelect'
import { Card, CardContent } from './ui/card'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Label } from './ui/label'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from './ui/dialog'

function todayLocal(): string {
  // en-CA renders as YYYY-MM-DD in the local timezone.
  return new Date().toLocaleDateString('en-CA')
}

const SESSIONS_PER_PAGE = 10

function formatDate(dateStr: string): string {
  try {
    return new Date(dateStr + 'T00:00:00').toLocaleDateString('en-PH', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  } catch {
    return dateStr
  }
}

interface AttendanceManagerProps {
  // Embedded in the dashboard tab: drop the full-page chrome (min-h-screen
  // background, breadcrumb, and the large page heading).
  embedded?: boolean
}

export function AttendanceManager({ embedded = false }: AttendanceManagerProps) {
  const navigate = useNavigate()
  const { session } = useAuth()
  const accessToken = session?.access_token
  const canWrite = usePermissionCheck()('registration.write') === true

  const [sessions, setSessions] = useState<ServiceSessionWithRelations[]>([])
  const [serviceTypes, setServiceTypes] = useState<ServiceType[]>([])
  const [satellites, setSatellites] = useState<SatelliteRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // Create dialog
  const [showCreate, setShowCreate] = useState(false)
  const [newTypeId, setNewTypeId] = useState('')
  const [newDate, setNewDate] = useState(todayLocal())
  const [newSatelliteId, setNewSatelliteId] = useState('')
  const [newTitle, setNewTitle] = useState('')
  // Saved word sets; null choice = the set meant for this service and date.
  const [wordSets, setWordSets] = useState<PropheticWordSetSummary[]>([])
  const [setChoice, setSetChoice] = useState<string | null>(null)
  const [createBusy, setCreateBusy] = useState(false)
  const [createError, setCreateError] = useState('')

  const [rowBusyId, setRowBusyId] = useState<string | null>(null)
  const [typeFilter, setTypeFilter] = useState('')
  const [reviewOnly, setReviewOnly] = useState(false)
  const [page, setPage] = useState(0)
  const [closingOverdue, setClosingOverdue] = useState(false)

  const load = useCallback(async () => {
    if (!accessToken) return
    setLoading(true)
    setError('')
    try {
      const [s, types, sats] = await Promise.all([
        getSessions({ data: { accessToken } }),
        getServiceTypes({ data: { accessToken } }),
        getSatellites({ data: true }),
      ])
      setSessions(s)
      setServiceTypes(types)
      setSatellites(sats)
      // Word sets are optional: a failure leaves the dropdown at "None".
      if (canWrite) {
        getPropheticSets({ data: { accessToken } })
          .then(setWordSets)
          .catch(() => setWordSets([]))
      }
      // New sessions default to the main satellite until one is picked.
      setNewSatelliteId((prev) => prev || (sats.find((sat) => sat.name === MAIN_SATELLITE_NAME)?.id ?? ''))
      if (types.length > 0 && !newTypeId) setNewTypeId(types[0].id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sessions failed to load. Retry.')
    } finally {
      setLoading(false)
    }
  }, [accessToken, newTypeId, canWrite])

  const autoSet = matchingSet(wordSets, newTypeId, newDate)
  const chosenSetId = setChoice ?? autoSet?.id ?? ''
  const openCreate = () => {
    setSetChoice(null)
    setCreateError('')
    setShowCreate(true)
  }

  useEffect(() => {
    load()
  }, [load])

  const handleCreate = async () => {
    if (!accessToken || !newTypeId) return
    setCreateBusy(true)
    setCreateError('')
    try {
      const created = await createSession({
        data: {
          accessToken,
          serviceTypeId: newTypeId,
          sessionDate: newDate,
          satelliteId: newSatelliteId || null,
          title: newTitle.trim() || null,
          propheticSetId: chosenSetId || null,
        },
      })
      setShowCreate(false)
      setNewTitle('')
      await load()
      navigate({ to: '/admin/attendance/$sessionId', params: { sessionId: created.id } })
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Session not created. Retry.')
    } finally {
      setCreateBusy(false)
    }
  }

  const toggleOpen = async (s: ServiceSessionWithRelations) => {
    if (!accessToken) return
    setRowBusyId(s.id)
    try {
      await setSessionOpen({ data: { accessToken, sessionId: s.id, isOpen: !s.is_open } })
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Session not updated. Retry.')
    } finally {
      setRowBusyId(null)
    }
  }

  const overdueCount = sessions.filter((s) => s.is_overdue).length

  // List filters and pages, so the list stays short.
  const shownSessions = useMemo(
    () =>
      sessions.filter(
        (s) => (!typeFilter || s.service_type_id === typeFilter) && (!reviewOnly || (s.pending_count ?? 0) > 0),
      ),
    [sessions, typeFilter, reviewOnly],
  )
  const pageCount = Math.max(1, Math.ceil(shownSessions.length / SESSIONS_PER_PAGE))
  const currentPage = Math.min(page, pageCount - 1)
  const pageSessions = shownSessions.slice(currentPage * SESSIONS_PER_PAGE, (currentPage + 1) * SESSIONS_PER_PAGE)
  const reviewCount = sessions.filter((s) => (s.pending_count ?? 0) > 0).length

  const handleCloseOverdue = async () => {
    if (!accessToken) return
    setClosingOverdue(true)
    setError('')
    try {
      await closeOverdueSessions({ data: { accessToken } })
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Overdue sessions not closed. Retry.')
    } finally {
      setClosingOverdue(false)
    }
  }

  const body = (
    <>
      <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
        <div>
          {!embedded && (
            <div className="flex items-center gap-2 text-sm text-gray-500 mb-1">
              <Link to="/admin" className="hover:text-[#8B1538]">Dashboard</Link>
              <span>/</span>
              <span>Attendance</span>
            </div>
          )}
          <h1 className={embedded ? 'text-lg font-bold text-gray-900' : 'text-2xl font-bold text-gray-900'}>
            Service Attendance
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/admin/attendance/analytics">
            <Button variant="outline">View analytics</Button>
          </Link>
          <Link to="/admin/attendance/services">
            <Button variant="outline">Services</Button>
          </Link>
          {canWrite && (
            <Link to="/admin/attendance/matching">
              <Button variant="outline">Match names</Button>
            </Link>
          )}
          <Link to="/admin/attendance/words">
            <Button variant="outline">Prophetic words</Button>
          </Link>
          {canWrite && (
            <Button onClick={openCreate} className="bg-[#8B1538] hover:bg-[#6B0F2B]">
              Start a session
            </Button>
          )}
        </div>
      </div>

      {error && <div className="mb-4 p-3 bg-red-50 text-red-700 rounded-lg text-sm">{error}</div>}

      {!loading && overdueCount > 0 && (
        <div className="mb-4 p-3 bg-amber-50 text-amber-800 rounded-lg text-sm flex items-center justify-between gap-3 flex-wrap">
          <span>
            {overdueCount} open {overdueCount === 1 ? 'session' : 'sessions'} past the service date.
            QR check-in stopped. Closes automatically {AUTO_CLOSE_AFTER_DAYS} days after the date.
          </span>
          {canWrite && (
            <Button size="sm" variant="outline" disabled={closingOverdue} onClick={handleCloseOverdue}>
              {closingOverdue ? 'Closing…' : 'Close overdue sessions'}
            </Button>
          )}
        </div>
      )}

      {loading ? (
        <div className="py-20 text-center text-gray-500">Loading sessions…</div>
      ) : sessions.length === 0 ? (
        <Card>
          <CardContent className="py-16 text-center">
            <p className="text-gray-500 mb-4">No service sessions yet.</p>
            {canWrite && (
              <Button onClick={openCreate} className="bg-[#8B1538] hover:bg-[#6B0F2B]">
                Start your first session
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <label htmlFor="session-type-filter" className="sr-only">Service</label>
            <select
              id="session-type-filter"
              value={typeFilter}
              onChange={(e) => { setTypeFilter(e.target.value); setPage(0) }}
              className="min-h-[44px] sm:min-h-0 sm:h-9 rounded-md border border-gray-300 bg-white px-3 text-sm outline-none focus:ring-2 focus:ring-[#8B1538]"
            >
              <option value="">All services</option>
              {serviceTypes.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
            <Button
              variant={reviewOnly ? 'default' : 'outline'}
              size="sm"
              aria-pressed={reviewOnly}
              onClick={() => { setReviewOnly((v) => !v); setPage(0) }}
              className={`min-h-[44px] sm:min-h-0 sm:h-9 ${reviewOnly ? 'bg-[#8B1538] hover:bg-[#6B0F2B]' : ''}`}
            >
              To review ({reviewCount})
            </Button>
            <p className="ml-auto text-sm text-gray-600" aria-live="polite">
              {shownSessions.length === 0
                ? 'No sessions'
                : `${currentPage * SESSIONS_PER_PAGE + 1} to ${currentPage * SESSIONS_PER_PAGE + pageSessions.length} of ${shownSessions.length}`}
            </p>
          </div>

          {shownSessions.length === 0 ? (
            <div className="rounded-lg border border-gray-200 bg-white py-10 text-center text-sm text-gray-600">
              No sessions for these filters.
            </div>
          ) : (
            <ul className="divide-y divide-gray-100 overflow-hidden rounded-lg border border-gray-200 bg-white">
              {pageSessions.map((s) => (
                <li
                  key={s.id}
                  className="relative flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5 hover:bg-gray-50"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {/* The link covers the row, so a click anywhere opens the session. */}
                      <Link
                        to="/admin/attendance/$sessionId"
                        params={{ sessionId: s.id }}
                        className="font-semibold text-gray-900 outline-none after:absolute after:inset-0 hover:text-[#8B1538] focus-visible:underline"
                      >
                        {s.service_type?.name ?? 'Service'}
                      </Link>
                      {s.is_overdue ? (
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-xs font-medium">Overdue</span>
                      ) : s.is_open ? (
                        <span className="px-2 py-0.5 rounded-full bg-green-100 text-green-800 text-xs font-medium">Open</span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-gray-200 text-gray-700 text-xs font-medium">Closed</span>
                      )}
                      {(s.pending_count ?? 0) > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-xs font-medium">
                          {s.pending_count} to review
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-gray-600">
                      {formatDate(s.session_date)}
                      {s.satellite?.name ? ` · ${s.satellite.name}` : ''}
                      {s.title ? ` · ${s.title}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <p className="text-sm text-gray-600">
                      <span className="text-lg font-bold text-[#8B1538]">{s.checkin_count ?? 0}</span> checked in
                    </p>
                    <div className="relative z-10 flex gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        className="min-h-[44px] sm:min-h-0"
                        onClick={() =>
                          window.open(
                            `/display/${s.qr_token}`,
                            '_blank',
                            'popup,noopener,noreferrer,width=1024,height=1200',
                          )
                        }
                      >
                        Show QR
                      </Button>
                      {canWrite && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="min-h-[44px] sm:min-h-0"
                          disabled={rowBusyId === s.id}
                          onClick={() => toggleOpen(s)}
                        >
                          {s.is_open ? 'Close' : 'Reopen'}
                        </Button>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {pageCount > 1 && (
            <div className="mt-3 flex items-center justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                className="min-h-[44px] sm:min-h-0"
                disabled={currentPage === 0}
                onClick={() => setPage(currentPage - 1)}
              >
                Previous
              </Button>
              <span className="text-sm text-gray-600">Page {currentPage + 1} of {pageCount}</span>
              <Button
                variant="outline"
                size="sm"
                className="min-h-[44px] sm:min-h-0"
                disabled={currentPage >= pageCount - 1}
                onClick={() => setPage(currentPage + 1)}
              >
                Next
              </Button>
            </div>
          )}
        </>
      )}

      {/* Create session dialog */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Start a service session</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <Label htmlFor="svc-type">Service</Label>
              <select
                id="svc-type"
                value={newTypeId}
                onChange={(e) => setNewTypeId(e.target.value)}
                className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-[#8B1538] outline-none"
              >
                {serviceTypes.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="svc-date">Date</Label>
              <Input id="svc-date" type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} className="mt-1" />
            </div>
            <div>
              <Label htmlFor="svc-sat">Satellite <span className="text-gray-400 font-normal">(optional)</span></Label>
              <select
                id="svc-sat"
                value={newSatelliteId}
                onChange={(e) => setNewSatelliteId(e.target.value)}
                className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-[#8B1538] outline-none"
              >
                <option value="">All / Main</option>
                {satellites.map((sat) => (
                  <option key={sat.id} value={sat.id}>{sat.name}</option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="svc-title">Label <span className="text-gray-400 font-normal">(optional)</span></Label>
              <Input id="svc-title" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="e.g. Anniversary Sunday" className="mt-1" />
            </div>
            <PropheticSetSelect
              sets={wordSets}
              value={chosenSetId}
              onChange={setSetChoice}
              preselected={setChoice === null && Boolean(autoSet)}
            />
            {createError && <p className="text-sm text-red-600">{createError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={createBusy || !newTypeId} className="bg-[#8B1538] hover:bg-[#6B0F2B]">
              {createBusy ? 'Creating…' : 'Create & open'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )

  if (embedded) {
    return <div className="space-y-2">{body}</div>
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-6xl mx-auto px-4 py-8">{body}</div>
    </div>
  )
}

