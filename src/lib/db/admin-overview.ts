// Egress round 6: the totals behind the admin overview (ADM079, mockup v3 screen 38), shared by the fixture store (computed
// here from whole tables, exactly as buildOverview did) and AsyncPostgresStore (SQL aggregates; only these totals leave the
// database). Days and months are Hanoi time (Asia/Ho_Chi_Minh, UTC+7, no daylight saving).
import type { DemoRow } from '../demo/types'
import { hanoiDate } from '../time/hanoi-time'

export interface AdminOverviewQuery {
  /** Hanoi dates, YYYY-MM-DD, both included. */
  from: string
  to: string
  /** Hanoi date of today: its month is the "Đặt chỗ tháng m" card. */
  today: string
  /** The workshops of a UBND village; null = the whole city (HDT). */
  providerIds: readonly string[] | null
}

export interface AdminOverviewTotals {
  /** Bookings created in the range, by Hanoi month (YYYY-MM) and status. */
  monthly: Array<{ month: string; status: string; count: number }>
  /** Chats started in the range and those of them with a booking created in the range (any / paid / completed). */
  funnel: { chats: number; withBooking: number; paid: number; completed: number }
  /** Bookings created in the range and not Cancelled, with their guests, per workshop and per company. */
  providerTotals: Array<{ provider_id: string; bookings: number; guests: number }>
  agencyTotals: Array<{ agency_id: string; bookings: number; guests: number }>
  /** Bookings now Booked whose latest move to Booked falls in the Hanoi month of `to`. */
  transactions: { count: number; total: number }
  /** Bookings created in the Hanoi month of `today` (any status). */
  bookingsThisMonth: number
  /** UBND: companies with a booking or chat (any time) with a workshop of the village; null for HDT. */
  scopeAgencyIds: string[] | null
}

const DAY_MS = 86_400_000
const nextDay = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10)
const nextMonth = (month: string) => { let [year, value] = month.split('-').map(Number); if (++value > 12) { value = 1; year++ } return `${year}-${String(value).padStart(2, '0')}` }
/** Start of a Hanoi day as a timestamptz literal. */
export const hanoiStart = (date: string) => `${date}T00:00:00+07:00`

/** [start, end) of the range, the month of `to` and the month of `today`, as Hanoi timestamptz literals. */
export function overviewBounds(query: AdminOverviewQuery) {
  const txMonth = query.to.slice(0, 7), thisMonth = query.today.slice(0, 7)
  return {
    rangeStart: hanoiStart(query.from), rangeEnd: hanoiStart(nextDay(query.to)),
    txStart: hanoiStart(`${txMonth}-01`), txEnd: hanoiStart(`${nextMonth(txMonth)}-01`),
    monthStart: hanoiStart(`${thisMonth}-01`), monthEnd: hanoiStart(`${nextMonth(thisMonth)}-01`),
  }
}

export function checkOverviewQuery(query: AdminOverviewQuery): void {
  const date = /^\d{4}-\d{2}-\d{2}$/
  if (![query.from, query.to, query.today].every(value => date.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)))) throw new Error('adminOverview() needs Hanoi dates YYYY-MM-DD')
  if (query.from > query.to) throw new Error('adminOverview() needs from <= to')
  if (query.providerIds !== null && query.providerIds.some(id => typeof id !== 'string' || !id)) throw new Error('adminOverview() needs workshop ids')
}

const total = <K extends string>(rows: DemoRow[], key: 'provider_id' | 'agency_id') => {
  const out = new Map<string, { bookings: number; guests: number }>()
  for (const row of rows) {
    const entry = out.get(row[key]) ?? { bookings: 0, guests: 0 }
    entry.bookings++; entry.guests += parseInt(String(row.group_size || '1'), 10)
    out.set(row[key], entry)
  }
  return [...out].map(([id, value]) => ({ [key]: id, ...value }) as { [P in K]: string } & { bookings: number; guests: number })
}

/** The same totals from whole tables (fixture store, and stores without SQL): the rules of buildOverview (v3-overview.ts). */
export async function adminOverviewIn(read: (name: string) => Promise<DemoRow[]>, query: AdminOverviewQuery): Promise<AdminOverviewTotals> {
  checkOverviewQuery(query)
  const [bookings, chats, history] = await Promise.all([read('bookings'), read('chat_sessions'), read('booking_status_history')])
  const scope = query.providerIds === null ? null : new Set(query.providerIds)
  const bookingsAll = scope ? bookings.filter(row => scope.has(row.provider_id)) : bookings
  const chatsAll = scope ? chats.filter(row => scope.has(row.provider_id)) : chats
  const inRange = (value: string) => { const day = hanoiDate(value); return day !== '' && day >= query.from && day <= query.to }
  const inRangeBookings = bookingsAll.filter(row => inRange(row.created_at))
  const inRangeChats = chatsAll.filter(row => inRange(row.started_at || row.created_at))

  const monthly = new Map<string, { month: string; status: string; count: number }>()
  for (const row of inRangeBookings) {
    const month = hanoiDate(row.created_at).slice(0, 7), key = `${month}|${row.status}`
    const entry = monthly.get(key) ?? { month, status: row.status, count: 0 }
    entry.count++; monthly.set(key, entry)
  }

  const chatIds = new Set(inRangeChats.map(row => row.chat_session_id))
  const fromChat = inRangeBookings.filter(row => row.source_chat_session_id && chatIds.has(row.source_chat_session_id))
  const distinctChats = (rows: DemoRow[]) => new Set(rows.map(row => row.source_chat_session_id)).size

  const bookedAt = new Map<string, string>()
  for (const change of history) {
    if (change.to_status !== 'Booked') continue
    const day = hanoiDate(change.changed_at)
    if (day && day > (bookedAt.get(change.booking_id) ?? '')) bookedAt.set(change.booking_id, day)
  }
  const txMonth = query.to.slice(0, 7), thisMonth = query.today.slice(0, 7)
  const paidInMonth = bookingsAll.filter(row => row.status === 'Booked' && (bookedAt.get(row.booking_id) ?? '').slice(0, 7) === txMonth)
  const active = inRangeBookings.filter(row => row.status !== 'Cancelled')

  return {
    monthly: [...monthly.values()],
    funnel: {
      chats: inRangeChats.length,
      withBooking: distinctChats(fromChat),
      paid: distinctChats(fromChat.filter(row => row.status === 'Booked' || row.status === 'Completed')),
      completed: distinctChats(fromChat.filter(row => row.status === 'Completed')),
    },
    providerTotals: total<'provider_id'>(active, 'provider_id'),
    agencyTotals: total<'agency_id'>(active, 'agency_id'),
    transactions: { count: paidInMonth.length, total: paidInMonth.reduce((sum, row) => sum + parseFloat(String(row.agreed_price_total || '0')), 0) },
    bookingsThisMonth: bookingsAll.filter(row => hanoiDate(row.created_at).slice(0, 7) === thisMonth).length,
    scopeAgencyIds: scope ? [...new Set([...bookingsAll.map(row => row.agency_id), ...chatsAll.map(row => row.agency_id)])] : null,
  }
}

/** Egress round 6: the first Agency message (sent_at, then message_id) of each AI matching session; three columns only. */
export async function firstAgencyMessagesIn(read: (name: string) => Promise<DemoRow[]>, sessionIds: readonly string[]): Promise<DemoRow[]> {
  if (!sessionIds.length) return []
  const ids = new Set(sessionIds), first = new Map<string, DemoRow>()
  for (const row of await read('matching_messages')) {
    if (row.sender !== 'Agency' || !ids.has(row.matching_session_id)) continue
    const seen = first.get(row.matching_session_id)
    if (!seen || (Date.parse(row.sent_at) - Date.parse(seen.sent_at) || row.message_id.localeCompare(seen.message_id)) < 0) first.set(row.matching_session_id, row)
  }
  return [...first.values()].map(row => ({ matching_session_id: row.matching_session_id, sent_at: row.sent_at, text: row.text }))
}
