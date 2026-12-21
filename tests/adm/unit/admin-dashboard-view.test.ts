// ADM079 on /admin, pure rules: spec-ADM FR-003 (comparable previous period, BR-011), FR-009 (counts and percentages,
// daily trend for 1–31 days, BR-019; sortable columns) and FR-010 (sort by Frequency or Recency).
import { describe, expect, it } from 'vitest'
import { BOOKING_COLUMNS, bookingSortHref, dailySeries, dashboardHref, parseDashboardView, previousRange, statusShares } from '@/lib/adm/admin-dashboard-view'

describe('FR-003 | comparable previous period', () => {
  it('is the period just before, with the same number of days', () => {
    expect(previousRange('2026-12-01', '2026-12-31')).toEqual({ from: '2026-10-31', to: '2026-11-30' })
    expect(previousRange('2026-03-01', '2026-03-01')).toEqual({ from: '2026-02-28', to: '2026-02-28' })
  })
})

describe('FR-009 | trend and status breakdown', () => {
  const daily = [
    { day: '2026-12-01', status: 'Booked', count: 2 }, { day: '2026-12-01', status: 'Cancelled', count: 1 },
    { day: '2026-12-03', status: 'On hold', count: 4 }, { day: '2026-12-03', status: 'Completed', count: 0 },
  ]
  it('BR-019: one point for each day, days without a booking are 0', () => {
    expect(dailySeries('2026-12-01', '2026-12-04', daily)).toEqual([
      { day: '2026-12-01', count: 3 }, { day: '2026-12-02', count: 0 }, { day: '2026-12-03', count: 4 }, { day: '2026-12-04', count: 0 },
    ])
  })
  it('all four statuses are listed with count and percentage (one decimal)', () => {
    const shares = statusShares(daily)
    expect(shares.map(s => [s.status, s.count, s.pct])).toEqual([['Completed', 0, 0], ['Booked', 2, 28.6], ['On hold', 4, 57.1], ['Cancelled', 1, 14.3]])
  })
  it('no bookings: every share is 0, never NaN', () => {
    expect(statusShares([]).every(s => s.count === 0 && s.pct === 0)).toBe(true)
  })
})

describe('view parameters of the address bar', () => {
  it('defaults: charts, Frequency, newest tour date first, page 1', () => {
    expect(parseDashboardView({})).toEqual({ tab: 'charts', pairSort: 'Frequency', by: 'date', dir: 'desc', page: 1 })
  })
  it('reads valid values and ignores anything else', () => {
    expect(parseDashboardView({ tab: 'bookings', sort: 'price', dir: 'asc', page: '3' })).toMatchObject({ tab: 'bookings', by: 'price', dir: 'asc', page: 3 })
    expect(parseDashboardView({ tab: 'ranking', pairs: 'recency' })).toMatchObject({ tab: 'ranking', pairSort: 'Recency' })
    expect(parseDashboardView({ tab: 'x', pairs: 'x', sort: 'booking_id; drop', dir: 'x', page: '-1' })).toEqual(parseDashboardView({}))
    expect(parseDashboardView({ page: '1e9' }).page).toBe(1)
  })
  it('FR-009: the table has exactly Date, Agency, Provider, Experience, Status, Price', () => {
    expect(BOOKING_COLUMNS).toEqual(['date', 'agency', 'provider', 'experience', 'status', 'price'])
  })
  it('links keep the period and the tab', () => {
    const range = { from: '2026-12-01', to: '2026-12-20' }
    expect(dashboardHref(range, { tab: 'charts' })).toBe('/admin?from=2026-12-01&to=2026-12-20')
    expect(dashboardHref(range, { tab: 'ranking', pairSort: 'Recency' })).toBe('/admin?from=2026-12-01&to=2026-12-20&tab=ranking&pairs=recency')
  })
  it('a column heading sorts ascending first, then the other way, and goes back to page 1', () => {
    const range = { from: '2026-12-01', to: '2026-12-20' }, view = parseDashboardView({ tab: 'bookings', page: '4' })
    expect(bookingSortHref(range, view, 'agency')).toContain('sort=agency&dir=asc')
    expect(bookingSortHref(range, { ...view, by: 'agency', dir: 'asc' }, 'agency')).toContain('sort=agency&dir=desc')
    expect(bookingSortHref(range, view, 'agency')).not.toContain('page=')
  })
})
