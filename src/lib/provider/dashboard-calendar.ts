import { hanoiDate } from '@/lib/booking/clock'
import { snapshotTerms } from '@/lib/booking/booking-terms'
import { isoWeekdayInHanoi } from '@/lib/booking/operating-hours'
import { hanoiClock } from '@/lib/time/hanoi-time'

export type ProviderTripState = 'hold' | 'booked' | 'done'
export type ProviderDayState = ProviderTripState | 'free' | 'closed' | 'past'

export const PROVIDER_STATE_LABEL: Record<ProviderTripState, string> = {
  hold: 'Chờ thanh toán',
  booked: 'Đã thanh toán',
  done: 'Hoàn thành tour',
}

const STATUS_TO_STATE: Record<string, ProviderTripState | undefined> = {
  'On hold': 'hold',
  Booked: 'booked',
  Completed: 'done',
}

const STATE_RANK: Record<ProviderTripState, number> = {
  hold: 0,
  booked: 1,
  done: 2,
}

const WEEKDAY_LONG = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']

type Row = Record<string, string | undefined>

export interface ProviderCalendarEvent {
  bookingId: string
  state: ProviderTripState
  statusLabel: string
  date: string
  weekday: string
  day: string
  startTime: string
  endTime: string
  timeRange: string
  startAtMs: number
  company: string
  experience: string
  location: string
  guests: number
}

export interface ProviderCalendarDay {
  date: string
  day: number
  state: ProviderDayState
  past: boolean
  hasBookings: boolean
  bookingCount: number
}

export interface ProviderCalendarMonth {
  month: string
  title: string
  headingLabel: string
  leading: number
  days: ProviderCalendarDay[]
  events: ProviderCalendarEvent[]
  prev: string
  next: string
}

export function shiftCalendarMonth(month: string, delta: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + delta
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`
}

export function formatVietnameseLongDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  const weekday = WEEKDAY_LONG[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]
  return `${weekday}, ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`
}

export function buildProviderCalendarEvents(seed: {
  bookings: Row[]
  experiences: Row[]
  agencies?: Row[]
  defaultLocation?: string
}): ProviderCalendarEvent[] {
  const expMap = new Map(seed.experiences.map(e => [e.experience_id, e]))
  const agencyMap = new Map((seed.agencies ?? []).map(a => [a.agency_id, a]))

  const events: ProviderCalendarEvent[] = []
  for (const b of seed.bookings) {
    const state = STATUS_TO_STATE[b.status ?? '']
    if (!state || !b.start_at || !b.booking_id) continue
    const startMs = Date.parse(b.start_at)
    if (!Number.isFinite(startMs)) continue

    const exp = expMap.get(b.experience_id)
    const experienceName = exp?.name ?? ''
    const agencyName = (b.agency_id ? agencyMap.get(b.agency_id)?.company_name : undefined) || experienceName
    const durationMin = Number(b.duration_minutes)
    const endMs = Number.isFinite(durationMin) && durationMin > 0
      ? startMs + durationMin * 60_000
      : Date.parse(b.end_at || b.start_at)
    const startTime = hanoiClock(b.start_at)
    const endTime = Number.isFinite(endMs) ? hanoiClock(new Date(endMs).toISOString()) : startTime

    const snap = snapshotTerms(b.conditions_snapshot)
    const location = snap.location_address || exp?.experience_location_address || seed.defaultLocation || ''

    const date = hanoiDate(startMs)
    const [y, m, d] = date.split('-').map(Number)
    const weekday = WEEKDAY_LONG[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]

    events.push({
      bookingId: b.booking_id,
      state,
      statusLabel: PROVIDER_STATE_LABEL[state],
      date,
      weekday,
      day: String(d).padStart(2, '0'),
      startTime,
      endTime,
      timeRange: `${startTime} – ${endTime}`,
      startAtMs: startMs,
      company: agencyName,
      experience: experienceName,
      location,
      guests: Number(b.group_size || 0),
    })
  }

  return events
}

export function sortMonthlyEvents(events: readonly ProviderCalendarEvent[]): ProviderCalendarEvent[] {
  return [...events].sort((a, b) =>
    b.date.localeCompare(a.date)
    || STATE_RANK[a.state] - STATE_RANK[b.state]
    || a.startAtMs - b.startAtMs
    || a.bookingId.localeCompare(b.bookingId),
  )
}

export function buildProviderCalendarMonth(
  allEvents: readonly ProviderCalendarEvent[],
  hoursByWeekday: Record<number, string>,
  month: string,
  today: string,
): ProviderCalendarMonth {
  const year = Number(month.slice(0, 4))
  const mon = Number(month.slice(5, 7))
  const length = new Date(Date.UTC(year, mon, 0)).getUTCDate()
  const leading = (new Date(`${month}-01T00:00:00Z`).getUTCDay() + 6) % 7
  const inMonth = allEvents.filter(e => e.date.startsWith(month))

  const days: ProviderCalendarDay[] = Array.from({ length }, (_, index) => {
    const day = index + 1
    const date = `${month}-${String(day).padStart(2, '0')}`
    const dayBookings = inMonth.filter(e => e.date === date)
    const past = date < today

    let state: ProviderDayState
    if (dayBookings.length > 0) {
      const best = [...dayBookings].sort((a, b) => STATE_RANK[a.state] - STATE_RANK[b.state])[0]
      state = best.state
    } else if (past) {
      state = 'past'
    } else {
      const wd = isoWeekdayInHanoi(`${date}T12:00:00+07:00`)
      state = hoursByWeekday[wd] ? 'free' : 'closed'
    }

    return {
      date,
      day,
      state,
      past,
      hasBookings: dayBookings.length > 0,
      bookingCount: dayBookings.length,
    }
  })

  return {
    month,
    title: `Tháng ${String(mon).padStart(2, '0')}/${year}`,
    headingLabel: `${mon}/${year}`,
    leading,
    days,
    events: sortMonthlyEvents(inMonth),
    prev: shiftCalendarMonth(month, -1),
    next: shiftCalendarMonth(month, 1),
  }
}
