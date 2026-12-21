// Admin dashboard reads of spec-ADM FR-003, FR-009 and FR-010 (ADM079): daily status counts, active collaborations, the ten most
// frequent Agency–Provider pairs and one page of the booking table. Shared contract of AsyncPostgresStore (SQL; only these rows
// leave the database) and of the fixture store, which runs the same rules here on whole tables. Days are Hanoi days, both included;
// a Booking belongs to a period by its created_at (contract admin-dashboard-api).
import type { DemoRow } from '../demo/types'
import { hanoiDate } from '../time/hanoi-time'
import { hanoiStart } from './admin-overview'

/** `providerIds`: the workshops of a UBND village; null = the whole city (HDT). */
export interface AdminPeriodQuery { from: string; to: string; providerIds: readonly string[] | null }
export interface AdminDashboardQuery extends AdminPeriodQuery { prevFrom: string; prevTo: string }
export interface AdminDashboardTotals {
  /** Bookings created on each day of the period, by status now. */
  daily: Array<{ day: string; status: string; count: number }>
  previousBookings: number
  /** Distinct pairs with a Booking that was On hold or Booked at the end of the period / of the previous period (BR-017). */
  activePairs: number
  previousActivePairs: number
  /** UBND: companies with a Booking, Quote Request or Chat (any time) with a workshop of the village (spec-ADM #22); null for HDT. */
  scopeAgencyIds: string[] | null
}
export interface AdminPairQuery extends AdminPeriodQuery { sort: 'Frequency' | 'Recency' }
export interface AdminPairRow { agency_id: string; provider_id: string; bookings: number; last_at: string }
export const TOP_PAIRS = 10
export const COLLABORATION_STATUSES = ['Booked', 'Completed'] as const // BR-018

/** Ids sort by their place in `ranked` (the caller's name order); status sorts in lifecycle order. */
export interface AdminBookingPageQuery extends AdminPeriodQuery {
  by: 'start_at' | 'status' | 'agreed_price_total' | 'agency_id' | 'provider_id' | 'experience_id'
  ranked?: readonly string[]
  dir: 'asc' | 'desc'
  limit: number
  offset: number
}
export const STATUS_LIFECYCLE = ['On hold', 'Booked', 'Completed', 'Cancelled'] as const
export const ADMIN_BOOKING_COLUMNS = ['booking_id', 'agency_id', 'provider_id', 'experience_id', 'start_at', 'status', 'agreed_price_total'] as const
const SORTS = ['start_at', 'status', 'agreed_price_total', 'agency_id', 'provider_id', 'experience_id']

/** First moment after a Hanoi day, as a timestamptz literal. */
export const hanoiEnd = (date: string) => hanoiStart(new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10))

export function checkPeriod(query: AdminPeriodQuery): void {
  if (![query.from, query.to].every(value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))) || query.from > query.to) throw new Error('admin dashboard needs Hanoi dates, from <= to')
}
export function checkBookingPage(query: AdminBookingPageQuery): void {
  checkPeriod(query)
  if (!SORTS.includes(query.by) || !['asc', 'desc'].includes(query.dir)) throw new Error('Invalid sort')
  if (query.by.endsWith('_id') && !query.ranked) throw new Error('Sorting by name needs the ranked ids')
  if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > 100 || !Number.isInteger(query.offset) || query.offset < 0) throw new Error('Invalid page')
}

type Read = (name: string) => Promise<DemoRow[]>
const inScope = (rows: DemoRow[], ids: readonly string[] | null) => (ids === null ? rows : rows.filter(row => ids.includes(row.provider_id)))
const createdIn = (rows: DemoRow[], from: string, to: string) => rows.filter(row => { const day = hanoiDate(row.created_at); return day !== '' && day >= from && day <= to })
const text = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

export async function adminDashboardTotalsIn(read: Read, query: AdminDashboardQuery): Promise<AdminDashboardTotals> {
  checkPeriod(query)
  const [all, history] = await Promise.all([read('bookings'), read('booking_status_history')])
  const bookings = inScope(all, query.providerIds)
  const daily = new Map<string, { day: string; status: string; count: number }>()
  for (const row of createdIn(bookings, query.from, query.to)) {
    const day = hanoiDate(row.created_at), key = `${day}|${row.status}`, entry = daily.get(key) ?? { day, status: row.status, count: 0 }
    entry.count++; daily.set(key, entry)
  }
  const activeAt = (date: string) => {
    const end = Date.parse(hanoiEnd(date)), latest = new Map<string, DemoRow>()
    for (const row of history) {
      if (Date.parse(row.changed_at) >= end) continue
      const seen = latest.get(row.booking_id)
      if (!seen || (Date.parse(row.changed_at) - Date.parse(seen.changed_at) || text(row.history_id, seen.history_id)) > 0) latest.set(row.booking_id, row)
    }
    return new Set(bookings.filter(row => Date.parse(row.created_at) < end && ['On hold', 'Booked'].includes(latest.get(row.booking_id)?.to_status ?? '')).map(row => `${row.agency_id}|${row.provider_id}`)).size
  }
  let scopeAgencyIds: string[] | null = null
  if (query.providerIds !== null) {
    const [chats, quotes, experiences] = await Promise.all([read('chat_sessions'), read('quote_requests'), read('experiences')])
    const ours = new Set(inScope(experiences, query.providerIds).map(row => row.experience_id))
    scopeAgencyIds = [...new Set([...bookings, ...inScope(chats, query.providerIds), ...quotes.filter(row => ours.has(row.experience_id))].map(row => row.agency_id))]
  }
  return { daily: [...daily.values()], previousBookings: createdIn(bookings, query.prevFrom, query.prevTo).length, activePairs: activeAt(query.to), previousActivePairs: activeAt(query.prevTo), scopeAgencyIds }
}

export async function adminTopPairsIn(read: Read, query: AdminPairQuery): Promise<AdminPairRow[]> {
  checkPeriod(query)
  const pairs = new Map<string, AdminPairRow>()
  for (const row of createdIn(inScope(await read('bookings'), query.providerIds), query.from, query.to)) {
    if (!(COLLABORATION_STATUSES as readonly string[]).includes(row.status)) continue
    const key = `${row.agency_id}|${row.provider_id}`, entry = pairs.get(key) ?? { agency_id: row.agency_id, provider_id: row.provider_id, bookings: 0, last_at: row.start_at }
    entry.bookings++
    if (Date.parse(row.start_at) > Date.parse(entry.last_at)) entry.last_at = row.start_at
    pairs.set(key, entry)
  }
  const often = (a: AdminPairRow, b: AdminPairRow) => b.bookings - a.bookings, recent = (a: AdminPairRow, b: AdminPairRow) => Date.parse(b.last_at) - Date.parse(a.last_at)
  const [first, second] = query.sort === 'Recency' ? [recent, often] : [often, recent]
  return [...pairs.values()].sort((a, b) => first(a, b) || second(a, b) || text(a.agency_id, b.agency_id) || text(a.provider_id, b.provider_id)).slice(0, TOP_PAIRS)
}

export async function adminBookingPageIn(read: Read, query: AdminBookingPageQuery): Promise<DemoRow[]> {
  checkBookingPage(query)
  const place = new Map<string, number>((query.by === 'status' ? STATUS_LIFECYCLE as readonly string[] : query.ranked ?? []).map((id, index) => [id, index + 1]))
  const value = (row: DemoRow) => (query.by === 'start_at' ? Date.parse(row.start_at) : query.by === 'agreed_price_total' ? Number(row.agreed_price_total) : place.get(row[query.by]) ?? 0)
  const sign = query.dir === 'asc' ? 1 : -1
  return createdIn(inScope(await read('bookings'), query.providerIds), query.from, query.to)
    .sort((a, b) => sign * (value(a) - value(b)) || text(a.booking_id, b.booking_id))
    .slice(query.offset, query.offset + query.limit)
    .map(row => Object.fromEntries(ADMIN_BOOKING_COLUMNS.map(column => [column, row[column]])) as DemoRow)
}
