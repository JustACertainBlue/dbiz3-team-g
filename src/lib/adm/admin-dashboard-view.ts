// ADM079 on /admin: pure rules of the dashboard view (spec-ADM FR-003, FR-009, FR-010) and its address-bar parameters.
// The village is never a parameter: the signed-in admin decides the scope.
import type { AdminBookingPageQuery } from '@/lib/db/admin-dashboard'
import { STATUS_ORDER, type OverviewStatus } from './v3-overview'

export const TABS = ['charts', 'ranking', 'bookings'] as const
export const BOOKING_COLUMNS = ['date', 'agency', 'provider', 'experience', 'status', 'price'] as const
export type BookingColumn = (typeof BOOKING_COLUMNS)[number]
export const COLUMN_FIELD: Record<BookingColumn, AdminBookingPageQuery['by']> = { date: 'start_at', agency: 'agency_id', provider: 'provider_id', experience: 'experience_id', status: 'status', price: 'agreed_price_total' }
export const BOOKINGS_PER_PAGE = 8

export interface DashboardView { tab: (typeof TABS)[number]; pairSort: 'Frequency' | 'Recency'; by: BookingColumn; dir: 'asc' | 'desc'; page: number }
export interface Period { from: string; to: string }

const one = <T extends string>(allowed: readonly T[], value: string | undefined, fallback: T): T => allowed.find(item => item === value) ?? fallback

export function parseDashboardView(params: Record<string, string | undefined>): DashboardView {
  return {
    tab: one(TABS, params.tab, 'charts'),
    pairSort: params.pairs === 'recency' ? 'Recency' : 'Frequency',
    by: one(BOOKING_COLUMNS, params.sort, 'date'),
    dir: one(['asc', 'desc'] as const, params.dir, 'desc'),
    page: /^[1-9]\d{0,5}$/.test(params.page ?? '') ? Number(params.page) : 1,
  }
}

/** The part of the address that belongs to the open tab ('' for the defaults). */
export function viewQuery(view: Partial<DashboardView>): string {
  if (view.tab === 'ranking') return `&tab=ranking${view.pairSort === 'Recency' ? '&pairs=recency' : ''}`
  if (view.tab !== 'bookings') return ''
  const sort = view.by && (view.by !== 'date' || view.dir !== 'desc') ? `&sort=${view.by}&dir=${view.dir ?? 'asc'}` : ''
  return `&tab=bookings${sort}${view.page && view.page > 1 ? `&page=${view.page}` : ''}`
}
export const dashboardHref = (range: Period, view: Partial<DashboardView>) => `/admin?from=${range.from}&to=${range.to}${viewQuery(view)}`
/** A heading sorts its column ascending, a second click the other way round; always from page 1. */
export const bookingSortHref = (range: Period, view: DashboardView, by: BookingColumn) =>
  dashboardHref(range, { ...view, tab: 'bookings', by, dir: view.by === by && view.dir === 'asc' ? 'desc' : 'asc', page: 1 })

const DAY_MS = 86_400_000
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
const span = ({ from, to }: Period) => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS + 1

/** FR-003: the period immediately before, with the same number of calendar days. */
export const previousRange = (from: string, to: string): Period => ({ from: addDays(from, -span({ from, to })), to: addDays(from, -1) })

type Daily = ReadonlyArray<{ day: string; status: string; count: number }>
/** BR-019: a period of 1–31 days (the longest one the filter allows) has one point per day, 0 when nothing was booked. */
export function dailySeries(from: string, to: string, daily: Daily): Array<{ day: string; count: number }> {
  return Array.from({ length: span({ from, to }) }, (_, index) => addDays(from, index))
    .map(day => ({ day, count: daily.reduce((sum, row) => sum + (row.day === day ? row.count : 0), 0) }))
}

export interface StatusShare { status: OverviewStatus; count: number; pct: number }
/** FR-009 (1): count and percentage (one decimal) of each canonical status. */
export function statusShares(daily: Daily): StatusShare[] {
  const counts = STATUS_ORDER.map(status => daily.reduce((sum, row) => sum + (row.status === status ? row.count : 0), 0))
  const total = counts.reduce((sum, count) => sum + count, 0)
  return STATUS_ORDER.map((status, index) => ({ status, count: counts[index], pct: total === 0 ? 0 : Math.round((counts[index] / total) * 1000) / 10 }))
}
