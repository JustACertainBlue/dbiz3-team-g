import type { DemoRow } from '../demo/types'

// Workshop booking list (H14): the filter, order, count and page of one Provider's Bookings run in the database.
// This file holds the shared contract and the JS twin used by the isolated test fixtures (same rules as the SQL).

/** start: start_at ASC · hold: hold_expires_at ASC, then start_at · group: upcoming (nearest first), then past (newest first). */
export type ProviderListOrder = 'start' | 'hold' | 'group'

export interface ProviderBookingFilter {
  providerId: string
  status?: string
  /** start_at >= from (inclusive) and start_at < to (exclusive) */
  from?: Date
  to?: Date
  /** company or experience name contains this text, case-insensitive; '' = no search */
  search?: string
}

export interface ProviderBookingPageQuery extends ProviderBookingFilter {
  order: ProviderListOrder
  /** Hanoi midnight of today: start_at >= todayStart is "upcoming" */
  todayStart: Date
  limit: number
  offset: number
}

/** Columns that leave the database for one list row. */
export const PROVIDER_LIST_COLUMNS = ['booking_id', 'agency_id', 'experience_id', 'start_at', 'end_at', 'group_size', 'agreed_price_total', 'status', 'hold_expires_at', 'paid_reported_at'] as const

/** LIKE pattern for "contains": % _ and \ in the text are plain characters. */
export const containsPattern = (text: string) => `%${text.replace(/[\\%_]/g, '\\$&')}%`

const time = (value: string) => Date.parse(value)
const byId = (a: DemoRow, b: DemoRow) => (a.booking_id < b.booking_id ? -1 : a.booking_id > b.booking_id ? 1 : 0)

function matching(bookings: readonly DemoRow[], names: { experiences: ReadonlyMap<string, string>; agencies: ReadonlyMap<string, string> }, filter: ProviderBookingFilter, withStatus: boolean): DemoRow[] {
  const needle = (filter.search ?? '').toLowerCase()
  return bookings.filter(row => row.provider_id === filter.providerId
    && (!withStatus || !filter.status || row.status === filter.status)
    && (!filter.from || time(row.start_at) >= filter.from.getTime())
    && (!filter.to || time(row.start_at) < filter.to.getTime())
    && (!needle || (names.experiences.get(row.experience_id) ?? '').toLowerCase().includes(needle) || (names.agencies.get(row.agency_id) ?? '').toLowerCase().includes(needle)))
}

const nameMaps = (experiences: readonly DemoRow[], agencies: readonly DemoRow[]) => ({
  experiences: new Map(experiences.map(row => [row.experience_id, row.name] as const)),
  agencies: new Map(agencies.map(row => [row.agency_id, row.company_name] as const)),
})

/** JS twin of the counts query: one count per status, ignoring `filter.status`. */
export function fixtureProviderBookingCounts(bookings: readonly DemoRow[], experiences: readonly DemoRow[], agencies: readonly DemoRow[], filter: ProviderBookingFilter): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const row of matching(bookings, nameMaps(experiences, agencies), filter, false)) counts[row.status] = (counts[row.status] ?? 0) + 1
  return counts
}

/** JS twin of the page query. */
export function fixtureProviderBookingPage(bookings: readonly DemoRow[], experiences: readonly DemoRow[], agencies: readonly DemoRow[], query: ProviderBookingPageQuery): DemoRow[] {
  const names = nameMaps(experiences, agencies), today = query.todayStart.getTime()
  const key = (row: DemoRow): [number, number] => {
    const start = time(row.start_at)
    if (query.order === 'hold') return [time(row.hold_expires_at), start]
    if (query.order === 'group') return start >= today ? [0, start] : [1, -start]
    return [start, 0]
  }
  return matching(bookings, names, query, true)
    .sort((a, b) => key(a)[0] - key(b)[0] || key(a)[1] - key(b)[1] || byId(a, b))
    .slice(query.offset, query.offset + query.limit)
    .map(row => ({
      ...Object.fromEntries(PROVIDER_LIST_COLUMNS.map(column => [column, row[column] ?? ''])),
      experience_name: names.experiences.get(row.experience_id) ?? '',
      agency_name: names.agencies.get(row.agency_id) ?? '',
    }))
}
