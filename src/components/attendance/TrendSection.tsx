// Attendance trend card (chart and table by service, week or month) and the
// highlight tiles for the analytics page.

import { useMemo, useState } from 'react'
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts'
import {
  groupTrend,
  serviceNames,
  bucketInProgress,
  type TrendBucket,
  type TrendGrouping,
  type TrendPoint,
} from '../../lib/attendanceTrend'
import { churchToday } from '../../lib/sessionSchedule'
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table'

const GROUPINGS: { value: TrendGrouping; label: string }[] = [
  { value: 'service', label: 'By service' },
  { value: 'week', label: 'By week' },
  { value: 'month', label: 'By month' },
]

const SERVICE_COLORS = ['#8B1538', '#D97706', '#2563EB', '#059669', '#7C3AED', '#6B7280']

function ChangeText({ change }: { change: number | null }) {
  if (change === null) return null
  if (change === 0) return <span className="text-gray-600">0%</span>
  return change > 0 ? (
    <span className="text-green-700"><span aria-hidden="true">↑ </span>+{change}%</span>
  ) : (
    <span className="text-red-700"><span aria-hidden="true">↓ </span>{change}%</span>
  )
}

function HighlightTile({ label, value, detail }: { label: string; value: number; detail: string }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white px-3 py-2.5">
      <p className="text-xs text-gray-600">{label}</p>
      <p className="text-sm text-gray-700">
        <span className="text-2xl font-bold leading-tight text-[#8B1538] mr-2">{value}</span>
        {detail}
      </p>
    </div>
  )
}

export function TrendHighlights({ points }: { points: readonly TrendPoint[] }) {
  const months = useMemo(() => groupTrend(points, 'month'), [points])
  if (months.length === 0) return null
  const today = churchToday()
  // A month still in progress is not a fair lowest month.
  const ended = months.filter((m) => !bucketInProgress(m, 'month', today))

  // Ties go to the earliest month or service.
  const best = months.reduce((top, m) => (m.total > top.total ? m : top))
  const lowest = ended.length > 1 ? ended.reduce((low, m) => (m.total < low.total ? m : low)) : null
  const services = groupTrend(points, 'service')
  const topService = services.reduce((top, s) => (s.total > top.total ? s : top))

  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
      <HighlightTile label="Best month" value={best.total} detail={best.label} />
      {lowest && <HighlightTile label="Lowest month" value={lowest.total} detail={lowest.label} />}
      <HighlightTile
        label="Best service day"
        value={topService.total}
        detail={`${topService.label}, ${topService.start.slice(0, 4)}: ${Object.keys(topService.byService)[0]}`}
      />
    </div>
  )
}

function TrendChart({ buckets, names, grouping }: { buckets: TrendBucket[]; names: string[]; grouping: TrendGrouping }) {
  // The axis runs on unique keys, so repeated day labels stay separate.
  const labels = new Map(buckets.map((b) => [b.key, b.label]))
  const labelOf = (key: unknown) => labels.get(String(key)) ?? ''
  const margin = { top: 5, right: 10, left: -20, bottom: 5 }

  return (
    <ResponsiveContainer width="100%" height="100%">
      {grouping === 'service' ? (
        <LineChart data={buckets} margin={margin}>
          <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
          <XAxis dataKey="key" tickFormatter={labelOf} fontSize={12} />
          <YAxis fontSize={12} allowDecimals={false} />
          <Tooltip labelFormatter={labelOf} />
          <Legend />
          <Line type="monotone" dataKey="total" name="Attendance" stroke="#8B1538" strokeWidth={2} dot={{ r: 3 }} />
          <Line type="monotone" dataKey="firstTimers" name="First-timers" stroke="#DC2626" strokeWidth={2} strokeDasharray="4 2" dot={{ r: 3 }} />
        </LineChart>
      ) : (
        <BarChart data={buckets} margin={margin}>
          <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
          <XAxis dataKey="key" tickFormatter={labelOf} fontSize={12} />
          <YAxis fontSize={12} allowDecimals={false} />
          <Tooltip labelFormatter={labelOf} />
          <Legend />
          {names.map((name, i) => (
            // A function key, because a dot in a service name reads as a path.
            <Bar
              key={name}
              name={name}
              dataKey={(b: TrendBucket) => b.byService[name] ?? 0}
              stackId="services"
              fill={SERVICE_COLORS[i % SERVICE_COLORS.length]}
            />
          ))}
        </BarChart>
      )}
    </ResponsiveContainer>
  )
}

export function TrendSection({ points }: { points: readonly TrendPoint[] }) {
  const [grouping, setGrouping] = useState<TrendGrouping>('week')
  const buckets = useMemo(() => groupTrend(points, grouping), [points, grouping])
  const names = useMemo(() => serviceNames(points), [points])
  const newestFirst = [...buckets].reverse()
  const today = churchToday()
  // Service rows compare different service types, so a change there has no meaning.
  const showChange = grouping !== 'service'

  return (
    <Card className="gap-3 py-4">
      <CardHeader><CardTitle>Attendance trend</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <div role="group" aria-label="Trend grouping" className="inline-flex flex-wrap rounded-md border border-gray-300 overflow-hidden">
          {GROUPINGS.map((g) => (
            <button
              key={g.value}
              type="button"
              aria-pressed={grouping === g.value}
              onClick={() => setGrouping(g.value)}
              className={`min-h-[44px] sm:min-h-0 sm:h-9 px-4 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#8B1538] ${
                grouping === g.value
                  ? 'bg-[#8B1538] text-white focus-visible:ring-white'
                  : 'bg-white text-gray-700 hover:bg-gray-100'
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>

        <div className="h-64">
          <TrendChart buckets={buckets} names={names} grouping={grouping} />
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Period</TableHead>
                <TableHead className="text-right">Services</TableHead>
                <TableHead className="text-right">Attendance</TableHead>
                <TableHead className="text-right">Average</TableHead>
                <TableHead className="text-right">First-timers</TableHead>
                {showChange && <TableHead className="text-right">Change</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {newestFirst.map((b) => (
                <TableRow key={b.key}>
                  <TableCell>
                    {b.label}
                    {grouping !== 'month' && <span className="text-gray-600">, {b.start.slice(0, 4)}</span>}
                    {grouping === 'service' && <span className="block text-gray-600">{Object.keys(b.byService)[0]}</span>}
                  </TableCell>
                  <TableCell className="text-right">{b.services}</TableCell>
                  <TableCell className="text-right">{b.total}</TableCell>
                  <TableCell className="text-right">{b.average}</TableCell>
                  <TableCell className="text-right">{b.firstTimers}</TableCell>
                  {showChange && (
                    <TableCell className="text-right">
                      {bucketInProgress(b, grouping, today) ? (
                        <span className="text-gray-600">In progress</span>
                      ) : (
                        <ChangeText change={b.change} />
                      )}
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  )
}
