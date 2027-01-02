import type { SessionLike } from '../auth/session'
import { demoRepository } from '../db/application-store'
import { bookingActions } from './booking-actions'
import { authorizeProviderList } from './booking-access'
import { hanoiDate, systemClock, type Clock } from './clock'
import type { ProviderListOrder } from '../db/booking-list-query'
import { invalid } from './create-booking'
import { expireDueHolds } from './expire-holds'
import { paymentReported } from './list-tabs'

// F-SCHED-10 List Bookings (spec-BKG US-6). Contract: specs/012-bkg-list/contracts/list-bookings-api.md

export const BOOKING_STATUSES = ['On hold', 'Booked', 'Completed', 'Cancelled'] as const
export type StatusCounts = Record<(typeof BOOKING_STATUSES)[number], number>

export interface ListedBooking {
  booking_id: string
  experience_name: string
  agency_name: string
  start_at: string
  end_at: string
  group_size: number
  status: string
  hold_expires_at?: string
  requires_action: boolean
  /** On hold and the Tour Agency reported the payment; absent otherwise */
  payment_reported?: true
  agreed_price?: number
  /** H14: 'upcoming' when the tour day (Hanoi) is today or later, else 'past' */
  group?: 'upcoming' | 'past'
}

export interface BookingList {
  bookings: ListedBooking[]
  status_counts: StatusCounts
  total_count: number
}

// Query values arrive as URL strings; an empty string means "not set" (e.g. after "Xoá bộ lọc").
export type ListQuery = Partial<Record<'provider_id' | 'status' | 'tab' | 'date_from' | 'date_to' | 'page' | 'page_size' | 'order' | 'q', unknown>>

interface ValidQuery {
  status?: string
  todo: boolean
  date_from?: string
  date_to?: string
  order: ProviderListOrder
  search: string
  page: number
  page_size: number
}

const DEFAULT_PAGE_SIZE = 20
const MAX_PAGE_SIZE = 100 // #63

const present = (value: unknown): value is string => typeof value === 'string' && value !== ''

function validDate(value: unknown, name: string): string | undefined {
  if (!present(value)) return undefined
  // YYYY-MM-DD and a real calendar date (#62).
  const parsed = new Date(`${value}T00:00:00Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    invalid(`${name} must be a date YYYY-MM-DD`)
  }
  return value
}

function validInteger(value: unknown, name: string, fallback: number, max = Infinity): number {
  if (value === undefined || value === '') return fallback
  const text = String(value)
  const number = Number(text)
  if (!/^\d+$/.test(text) || number < 1 || number > max) invalid(`${name} must be an integer from 1${max === Infinity ? '' : ` to ${max}`}`)
  return number
}

function validateQuery(query: ListQuery): ValidQuery {
  const status = present(query.status) ? query.status : undefined
  if (status && !(BOOKING_STATUSES as readonly string[]).includes(status)) invalid(`status must be one of ${BOOKING_STATUSES.join(', ')}`)
  // Screen 34 tab "Cần xử lý" (UI v3 decision #10): On hold only, soonest hold_expires_at first.
  if (present(query.tab) && query.tab !== 'todo') invalid('tab must be todo')
  const todo = query.tab === 'todo'
  const date_from = validDate(query.date_from, 'date_from')
  const date_to = validDate(query.date_to, 'date_to')
  if (date_from && date_to && date_from > date_to) invalid('date_from must not be after date_to') // #62
  // H14 order=group (workshop list): upcoming nearest first, then past newest first. Only the page asks for it; the API keeps start_at ascending (#60).
  if (present(query.order) && query.order !== 'group') invalid('order must be group')
  const search = present(query.q) ? query.q.trim() : ''
  if (search.length > 100) invalid('q must be at most 100 characters')
  return {
    status: todo ? 'On hold' : status, todo, date_from, date_to, search,
    order: todo ? 'hold' : query.order === 'group' ? 'group' : 'start',
    page: validInteger(query.page, 'page', 1),
    page_size: validInteger(query.page_size, 'page_size', DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE),
  }
}

export async function listProviderBookings(session: SessionLike, query: ListQuery, options: { now?: Clock } = {}): Promise<BookingList> {
  // Order is mandatory (#64, #67): authorize, validate, expire, read. A rejected request writes nothing.
  const providerId = (await authorizeProviderList(session, present(query.provider_id) ? query.provider_id : null))
  const valid = validateQuery(query)
  const now = (options.now ?? systemClock)()
  await expireDueHolds(now)

  // H14: counts, order, search and paging run in the database; only one page of rows and one count per status come back.
  const repository = demoRepository()
  const todayStart = new Date(`${hanoiDate(now.getTime())}T00:00:00+07:00`) // Hanoi has no daylight saving
  const filter = {
    providerId, search: valid.search || undefined,
    from: valid.date_from ? new Date(`${valid.date_from}T00:00:00+07:00`) : undefined,
    to: valid.date_to ? new Date(Date.parse(`${valid.date_to}T00:00:00+07:00`) + 86_400_000) : undefined, // date_to is inclusive
  }
  // #61: counts cover Provider + date range (+ search) and ignore the status filter; all four keys present.
  const status_counts = Object.fromEntries(BOOKING_STATUSES.map(status => [status, 0])) as StatusCounts
  for (const [status, count] of Object.entries(await repository.providerBookingCounts(filter))) if (status in status_counts) status_counts[status as keyof StatusCounts] = count
  const total_count = valid.status ? status_counts[valid.status as keyof StatusCounts] : Object.values(status_counts).reduce((sum, value) => sum + value, 0)
  const offset = (valid.page - 1) * valid.page_size // #63
  const rows = offset >= total_count ? [] : await repository.providerBookingPage({ ...filter, status: valid.status, order: valid.order, todayStart, limit: valid.page_size, offset })

  const bookings = rows.map(row => {
    const actions = bookingActions(row.status, now, row.start_at, 'provider') // #59: same rule as BKG135
    const listed: ListedBooking = {
      booking_id: row.booking_id,
      experience_name: row.experience_name ?? '',
      agency_name: row.agency_name ?? '',
      start_at: row.start_at,
      end_at: row.end_at,
      group_size: Number(row.group_size),
      status: row.status,
      requires_action: actions.confirm || actions.mark_arrival,
      agreed_price: Number(row.agreed_price_total),
      group: Date.parse(row.start_at) >= todayStart.getTime() ? 'upcoming' : 'past',
    }
    if (row.status === 'On hold') listed.hold_expires_at = row.hold_expires_at
    if (paymentReported(row)) listed.payment_reported = true
    return listed
  })
  return { bookings, status_counts, total_count }
}

// Every page of a query, MAX_PAGE_SIZE at a time (#63 caps one page).
async function allPages(session: SessionLike, query: ListQuery, options: { now?: Clock }): Promise<{ rows: ListedBooking[]; status_counts: StatusCounts }> {
  const rows: ListedBooking[] = []
  let page = 1
  for (;;) {
    const result = await listProviderBookings(session, { ...query, page: String(page), page_size: String(MAX_PAGE_SIZE) }, options)
    rows.push(...result.bookings)
    if (rows.length >= result.total_count || result.bookings.length === 0) return { rows, status_counts: result.status_counts }
    page += 1
  }
}

// DSH018 "Own booking action summary" over all of the Provider's Bookings (#65).
export async function providerBookingSummary(session: SessionLike, options: { now?: Clock } = {}): Promise<{ status_counts: StatusCounts; requires_action_count: number }> {
  const { rows, status_counts } = await allPages(session, {}, options)
  return { status_counts, requires_action_count: rows.filter(row => row.requires_action).length }
}

// BKG133: Bookings that need action but are hidden by the current filter (analyze H2).
export async function countActionsOutsideFilter(session: SessionLike, query: ListQuery, options: { now?: Clock } = {}): Promise<number> {
  const { requires_action_count } = await providerBookingSummary(session, options)
  const { page: _page, page_size: _pageSize, ...filter } = query
  const { rows } = await allPages(session, filter, options)
  return requires_action_count - rows.filter(row => row.requires_action).length
}
