import { describe, it, expect } from 'vitest'
import { bucketInProgress, groupTrend, serviceNames, weekStart, type TrendPoint } from '../../lib/attendanceTrend'

const point = (session_date: string, count: number, service_name = 'Sunday', first_timers = 0): TrendPoint => ({
  session_date,
  service_name,
  count,
  first_timers,
})

describe('weekStart', () => {
  it('keeps a Sunday', () => {
    expect(weekStart('2026-10-11')).toBe('2026-10-11')
  })

  it('puts a Saturday in the week of the Sunday before it', () => {
    expect(weekStart('2026-10-17')).toBe('2026-10-11')
    expect(weekStart('2026-10-05')).toBe('2026-10-04')
  })

  it('crosses a year boundary', () => {
    expect(weekStart('2026-01-01')).toBe('2025-12-28')
  })
})

describe('groupTrend by week', () => {
  it('puts a Sunday and the Saturday after it in one bucket', () => {
    const buckets = groupTrend(
      [point('2026-10-17', 11, 'Youth', 1), point('2026-10-11', 30, 'Sunday', 2)],
      'week',
    )
    expect(buckets).toEqual([
      {
        key: '2026-10-11',
        label: 'Oct 11 - Oct 17',
        start: '2026-10-11',
        services: 2,
        total: 41,
        firstTimers: 3,
        average: 20.5,
        byService: { Sunday: 30, Youth: 11 },
        change: null,
      },
    ])
  })

  it('labels a week that spans two years', () => {
    expect(groupTrend([point('2026-01-01', 5)], 'week')[0].label).toBe('Dec 28 - Jan 3')
  })
})

describe('groupTrend by month', () => {
  it('buckets months across a year change, oldest first', () => {
    const buckets = groupTrend([point('2027-01-03', 5), point('2026-12-27', 8), point('2026-01-04', 3)], 'month')
    expect(buckets.map((b) => [b.key, b.label, b.start, b.total])).toEqual([
      ['2026-01', 'Jan 2026', '2026-01-01', 3],
      ['2026-12', 'Dec 2026', '2026-12-01', 8],
      ['2027-01', 'Jan 2027', '2027-01-01', 5],
    ])
  })

  it('rounds the average to one decimal and totals per service', () => {
    const [bucket] = groupTrend(
      [point('2026-10-04', 10), point('2026-10-10', 10, 'Youth'), point('2026-10-11', 11)],
      'month',
    )
    expect(bucket.average).toBe(10.3)
    expect(bucket.byService).toEqual({ Sunday: 21, Youth: 10 })
  })

  it('computes the change from the previous bucket', () => {
    const buckets = groupTrend(
      [
        point('2026-01-04', 30),
        point('2026-02-01', 40),
        point('2026-03-01', 37),
        point('2026-04-05', 0),
        point('2026-05-03', 12),
      ],
      'month',
    )
    expect(buckets.map((b) => b.change)).toEqual([null, 33, -7, -100, null])
  })
})

describe('groupTrend by service', () => {
  it('keeps two services on one date apart with unique keys', () => {
    const buckets = groupTrend([point('2026-10-04', 10, 'Morning'), point('2026-10-04', 15, 'Evening')], 'service')
    expect(buckets.map((b) => [b.label, b.total, b.change])).toEqual([
      ['Oct 4', 10, null],
      ['Oct 4', 15, 50],
    ])
    expect(new Set(buckets.map((b) => b.key)).size).toBe(2)
  })

  it('sorts oldest first without changing the input', () => {
    const input = Object.freeze([point('2026-10-11', 2), point('2026-10-04', 1)])
    expect(groupTrend(input, 'service').map((b) => b.start)).toEqual(['2026-10-04', '2026-10-11'])
    expect(input[0].session_date).toBe('2026-10-11')
  })
})

describe('empty input', () => {
  it('gives no buckets and no names', () => {
    expect(groupTrend([], 'service')).toEqual([])
    expect(groupTrend([], 'week')).toEqual([])
    expect(groupTrend([], 'month')).toEqual([])
    expect(serviceNames([])).toEqual([])
  })
})

describe('serviceNames', () => {
  it('lists distinct names in first-seen order', () => {
    expect(
      serviceNames([point('2026-10-10', 1, 'Youth'), point('2026-10-11', 1), point('2026-10-17', 1, 'Youth')]),
    ).toEqual(['Youth', 'Sunday'])
  })
})

describe('bucketInProgress', () => {
  it('flags the week and month that hold today', () => {
    expect(bucketInProgress({ start: '2026-12-21' }, 'week', '2026-12-26')).toBe(true)
    expect(bucketInProgress({ start: '2026-12-01' }, 'month', '2026-12-26')).toBe(true)
  })

  it('does not flag ended periods or service rows', () => {
    expect(bucketInProgress({ start: '2026-12-14' }, 'week', '2026-12-26')).toBe(false)
    expect(bucketInProgress({ start: '2026-11-01' }, 'month', '2026-12-26')).toBe(false)
    expect(bucketInProgress({ start: '2026-12-26' }, 'service', '2026-12-26')).toBe(false)
  })

  it('treats the last day of a week as in progress', () => {
    expect(bucketInProgress({ start: '2026-12-21' }, 'week', '2026-12-27')).toBe(true)
  })
})
