// Groups the per-session attendance trend into service, week or month buckets.
// Dates are 'YYYY-MM-DD' strings handled in UTC, so no timezone can shift them.

export type TrendGrouping = 'service' | 'week' | 'month'

export interface TrendPoint {
  session_date: string
  service_name: string
  count: number
  first_timers: number
}

export interface TrendBucket {
  key: string
  label: string
  start: string
  services: number
  total: number
  firstTimers: number
  average: number
  byService: Record<string, number>
  change: number | null
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function dayLabel(date: string): string {
  return `${MONTHS[Number(date.slice(5, 7)) - 1]} ${Number(date.slice(8, 10))}`
}

// Sunday of the week holding the date (weeks run Sunday to Saturday, as on
// Philippine calendars).
export function weekStart(date: string): string {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay()
  return addDays(date, -day)
}

type BucketHead = Pick<TrendBucket, 'key' | 'label' | 'start'>

function bucketHead(point: TrendPoint, grouping: TrendGrouping, index: number): BucketHead {
  const date = point.session_date
  if (grouping === 'week') {
    const start = weekStart(date)
    return { key: start, start, label: `${dayLabel(start)} - ${dayLabel(addDays(start, 6))}` }
  }
  if (grouping === 'month') {
    const key = date.slice(0, 7)
    return { key, start: `${key}-01`, label: `${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}` }
  }
  return { key: `${date}#${index}`, start: date, label: dayLabel(date) }
}

function toBucket(head: BucketHead, points: readonly TrendPoint[]): Omit<TrendBucket, 'change'> {
  const total = points.reduce((sum, p) => sum + p.count, 0)
  return {
    ...head,
    services: points.length,
    total,
    firstTimers: points.reduce((sum, p) => sum + p.first_timers, 0),
    average: Math.round((total / points.length) * 10) / 10,
    byService: Object.fromEntries(
      serviceNames(points).map((name) => [
        name,
        points.filter((p) => p.service_name === name).reduce((sum, p) => sum + p.count, 0),
      ]),
    ),
  }
}

// Buckets sorted oldest first, each with the percent change in total from the one before.
export function groupTrend(points: readonly TrendPoint[], grouping: TrendGrouping): TrendBucket[] {
  const sorted = [...points].sort((a, b) => a.session_date.localeCompare(b.session_date))
  const groups = new Map<string, { head: BucketHead; points: TrendPoint[] }>()
  sorted.forEach((point, index) => {
    const head = bucketHead(point, grouping, index)
    const group = groups.get(head.key)
    groups.set(head.key, { head, points: [...(group?.points ?? []), point] })
  })

  const buckets = [...groups.values()].map((g) => toBucket(g.head, g.points))
  return buckets.map((bucket, i) => {
    const previous = i > 0 ? buckets[i - 1].total : 0
    return {
      ...bucket,
      change: previous === 0 ? null : Math.round(((bucket.total - previous) / previous) * 100),
    }
  })
}

// True when the week or month of the bucket has not ended yet on the given day.
export function bucketInProgress(bucket: Pick<TrendBucket, 'start'>, grouping: TrendGrouping, today: string): boolean {
  if (grouping === 'week') return addDays(bucket.start, 6) >= today && bucket.start <= today
  if (grouping === 'month') return bucket.start.slice(0, 7) === today.slice(0, 7)
  return false
}

// Distinct service names, in first-seen order.
export function serviceNames(points: readonly TrendPoint[]): string[] {
  return [...new Set(points.map((p) => p.service_name))]
}
