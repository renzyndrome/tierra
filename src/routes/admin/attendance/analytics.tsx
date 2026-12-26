// Admin — Service Attendance analytics: trends, per-service / per-satellite
// breakdowns, first-timer detection, and top attendees.

import { createFileRoute, Link } from '@tanstack/react-router'
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts'
import { useAuth } from '../../../components/AuthProvider'
import { AdminRoute } from '../../../components/ProtectedRoute'
import { getAttendanceStats, getServiceTypes } from '../../../server/functions/attendance'
import { getAttendanceExport } from '../../../server/functions/attendanceReports'
import { getSatellites } from '../../../server/functions/satellites'
import { buildAttendanceSheets } from '../../../lib/attendanceReport'
import { downloadWorkbook } from '../../../lib/export'
import { churchToday } from '../../../lib/sessionSchedule'
import { usePermissionCheck } from '../../../lib/useLivePermission'
import type { AttendanceStats, ServiceType } from '../../../lib/types'
import { Card, CardContent, CardHeader, CardTitle } from '../../../components/ui/card'
import { Button } from '../../../components/ui/button'
import { TrendHighlights, TrendSection } from '../../../components/attendance/TrendSection'

export const Route = createFileRoute('/admin/attendance/analytics')({
  component: () => (
    <AdminRoute requiredPermissions={['registration.read']}>
      <AttendanceAnalytics />
    </AdminRoute>
  ),
})

function StatTile({ label, value, tone }: { label: string; value: string | number; tone?: string }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white px-3 py-2.5">
      <p className="text-xs text-gray-600">{label}</p>
      <p className={`text-2xl font-bold leading-tight ${tone ?? 'text-[#8B1538]'}`}>{value}</p>
    </div>
  )
}

const selectClass =
  'min-h-[44px] sm:min-h-0 sm:h-9 px-3 py-1.5 border border-gray-300 rounded-md focus:ring-2 focus:ring-[#8B1538] outline-none text-sm bg-white'

type PeriodKey = 'year' | 'last_year' | 'quarter' | 'all' | 'custom'

const PERIOD_LABELS: Record<PeriodKey, string> = {
  year: 'This year',
  last_year: 'Last year',
  quarter: 'Last 3 months',
  all: 'All time',
  custom: 'Custom dates',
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

function AttendanceAnalytics() {
  const { session } = useAuth()
  const accessToken = session?.access_token
  const can = usePermissionCheck()
  const canMatch = can('registration.write') === true

  const [stats, setStats] = useState<AttendanceStats | null>(null)
  const [serviceTypes, setServiceTypes] = useState<ServiceType[]>([])
  const [satellites, setSatellites] = useState<{ id: string; name: string }[]>([])
  const [serviceFilter, setServiceFilter] = useState('')
  const [satelliteFilter, setSatelliteFilter] = useState('')
  const [period, setPeriod] = useState<PeriodKey>('year')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')

  const range = useMemo(
    () =>
      period === 'custom'
        ? { from: customFrom || undefined, to: customTo || undefined }
        : periodRange(period, churchToday()),
    [period, customFrom, customTo],
  )
  const filters = useMemo(
    () => ({
      serviceTypeId: serviceFilter || undefined,
      satelliteId: satelliteFilter || undefined,
      from: range.from,
      to: range.to,
    }),
    [serviceFilter, satelliteFilter, range],
  )

  // Only the latest request may update the screen (fast filter changes).
  const latestLoad = useRef(0)

  const load = useCallback(async () => {
    if (!accessToken) return
    const id = ++latestLoad.current
    setLoading(true)
    setError('')
    try {
      const [s, types] = await Promise.all([
        getAttendanceStats({ data: { accessToken, ...filters } }),
        getServiceTypes({ data: { accessToken } }),
      ])
      if (id !== latestLoad.current) return
      setStats(s)
      setServiceTypes(types)
    } catch (err) {
      if (id === latestLoad.current) setError(err instanceof Error ? err.message : 'Analytics failed to load. Retry.')
    } finally {
      if (id === latestLoad.current) setLoading(false)
    }
  }, [accessToken, filters])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    // Satellite names are public-read; a failed load only hides the filter.
    getSatellites({ data: false })
      .then((list) => setSatellites(list.map((s) => ({ id: s.id, name: s.name }))))
      .catch(() => setSatellites([]))
  }, [])

  const handleExport = async () => {
    if (!accessToken) return
    setExporting(true)
    setError('')
    try {
      const data = await getAttendanceExport({ data: { accessToken, ...filters } })
      if (data.sessions.length === 0) {
        setError('No services in this period. Change the filters.')
        return
      }
      await downloadWorkbook('attendance-report', buildAttendanceSheets(data))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed. Retry.')
    } finally {
      setExporting(false)
    }
  }

  const serviceData =
    stats?.byService.map((s) => ({ name: s.service_name, Attendance: s.count })) ?? []

  const satelliteData =
    stats?.bySatellite.map((s) => ({ name: s.satellite_name, Attendance: s.count })) ?? []

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-6xl mx-auto px-4 py-6">
        <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
          <div>
            <div className="flex items-center gap-2 text-sm text-gray-600 mb-1">
              <Link to="/admin/attendance" className="hover:text-[#8B1538]">Attendance</Link>
              <span>/</span>
              <span>Analytics</span>
            </div>
            <h1 className="text-2xl font-bold text-gray-900">Attendance Analytics</h1>
          </div>
          <div className="flex items-center gap-2">
            <Button
              onClick={handleExport}
              disabled={exporting || loading}
              className="min-h-[44px] sm:min-h-0 bg-[#8B1538] hover:bg-[#6B0F2B]"
            >
              {exporting ? 'Exporting…' : 'Export to Excel'}
            </Button>
            <Link to="/admin/attendance"><Button variant="outline" className="min-h-[44px] sm:min-h-0">Back</Button></Link>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3 mb-4">
          <div>
            <label htmlFor="period" className="block text-xs font-medium text-gray-600 mb-1">Period</label>
            <select id="period" value={period} onChange={(e) => setPeriod(e.target.value as PeriodKey)} className={selectClass}>
              {(Object.keys(PERIOD_LABELS) as PeriodKey[]).map((key) => (
                <option key={key} value={key}>{PERIOD_LABELS[key]}</option>
              ))}
            </select>
          </div>
          {period === 'custom' && (
            <>
              <div>
                <label htmlFor="from" className="block text-xs font-medium text-gray-600 mb-1">From</label>
                <input id="from" type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className={selectClass} />
              </div>
              <div>
                <label htmlFor="to" className="block text-xs font-medium text-gray-600 mb-1">To</label>
                <input id="to" type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className={selectClass} />
              </div>
            </>
          )}
          <div>
            <label htmlFor="service" className="block text-xs font-medium text-gray-600 mb-1">Service</label>
            <select id="service" value={serviceFilter} onChange={(e) => setServiceFilter(e.target.value)} className={selectClass}>
              <option value="">All services</option>
              {serviceTypes.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </div>
          {satellites.length > 0 && (
            <div>
              <label htmlFor="satellite" className="block text-xs font-medium text-gray-600 mb-1">Satellite</label>
              <select id="satellite" value={satelliteFilter} onChange={(e) => setSatelliteFilter(e.target.value)} className={selectClass}>
                <option value="">All satellites</option>
                {satellites.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
          )}
        </div>

        {error && <div role="alert" className="mb-4 p-3 bg-red-50 text-red-700 rounded-lg text-sm">{error}</div>}

        {loading && !stats ? (
          <div className="py-20 text-center text-gray-600">Loading analytics…</div>
        ) : !stats || stats.totalCheckins === 0 ? (
          <Card aria-busy={loading} className={loading ? 'opacity-50' : undefined}>
            <CardContent className="py-16 text-center text-gray-600">
              No check-ins for these filters.
            </CardContent>
          </Card>
        ) : (
          <div aria-busy={loading} className={`space-y-4 transition-opacity ${loading ? 'opacity-50' : ''}`}>
            {/* Stat tiles */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
              <StatTile label="Total check-ins" value={stats.totalCheckins} />
              <StatTile label="Services held" value={stats.servicesHeld} />
              <StatTile
                label="Average per service"
                value={stats.servicesHeld > 0 ? Math.round(stats.totalCheckins / stats.servicesHeld) : 0}
              />
              <StatTile label="Unique members" value={stats.uniqueMembers} />
              <StatTile
                label="Matched"
                value={`${stats.totalCheckins > 0 ? Math.round((stats.matchedCheckins / stats.totalCheckins) * 100) : 0}%`}
                tone="text-green-700"
              />
              <StatTile
                label="Check-ins not linked"
                value={stats.pendingCount}
                tone={stats.pendingCount > 0 ? 'text-amber-700' : 'text-gray-600'}
              />
              <StatTile
                label="Names not in records"
                value={stats.unmatchedNames}
                tone={stats.unmatchedNames > 0 ? 'text-amber-700' : 'text-gray-600'}
              />
            </div>

            {stats.pendingCount > 0 && (
              <div className="px-3 py-2 bg-amber-50 text-amber-800 rounded-lg text-sm flex items-center justify-between gap-3 flex-wrap">
                <span>
                  {stats.pendingCount} check-ins under {stats.unmatchedNames} typed names not linked to a member.
                  The export lists them as "Not in records".
                </span>
                {canMatch && (
                  <Link to="/admin/attendance/matching">
                    <Button variant="outline" size="sm" className="min-h-[44px] sm:min-h-0">Match names</Button>
                  </Link>
                )}
              </div>
            )}

            <TrendHighlights points={stats.trend} />

            <TrendSection points={stats.trend} />

            <div className="grid md:grid-cols-2 gap-4">
              {/* By service */}
              <Card className="gap-3 py-4">
                <CardHeader><CardTitle>By service</CardTitle></CardHeader>
                <CardContent>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={serviceData} margin={{ top: 5, right: 10, left: -20, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
                        <XAxis dataKey="name" fontSize={11} />
                        <YAxis fontSize={12} allowDecimals={false} />
                        <Tooltip />
                        <Bar dataKey="Attendance" fill="#8B1538" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>

              {/* By satellite */}
              <Card className="gap-3 py-4">
                <CardHeader><CardTitle>By satellite</CardTitle></CardHeader>
                <CardContent>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={satelliteData} margin={{ top: 5, right: 10, left: -20, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
                        <XAxis dataKey="name" fontSize={11} />
                        <YAxis fontSize={12} allowDecimals={false} />
                        <Tooltip />
                        <Bar dataKey="Attendance" fill="#B91C3C" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Top attendees */}
            {stats.topAttendees.length > 0 && (
              <Card className="gap-3 py-4">
                <CardHeader><CardTitle>Most consistent attendees</CardTitle></CardHeader>
                <CardContent>
                  <div className="grid gap-2">
                    {stats.topAttendees.map((a, i) => (
                      <div key={a.member_id} className="flex items-center justify-between py-1.5 border-b last:border-0 border-gray-100">
                        <div className="flex items-center gap-3">
                          <span className="w-6 h-6 rounded-full bg-[#8B1538]/10 text-[#8B1538] text-xs font-bold flex items-center justify-center">
                            {i + 1}
                          </span>
                          <Link
                            to="/directory/members/$memberId"
                            params={{ memberId: a.member_id }}
                            className="font-medium text-gray-800 hover:text-[#8B1538]"
                          >
                            {a.name}
                          </Link>
                        </div>
                        <span className="text-sm text-gray-600">{a.count} services</span>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
