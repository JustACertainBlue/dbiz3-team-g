import type { DemoRow } from '../demo/types'
import { hanoiTimestamp } from './clock'
import { findConflict, slotOccupancy } from './conflicts'
import { fitsOperatingHours, isoWeekdayInHanoi, type OperatingHoursRow } from './operating-hours'

// Xưởng B #4: whether a day can take a booking of this Experience, by the same rules the server applies at create time
// (operating hours, time slots of the weekday, overlap with On hold / Booked bookings, capacity, not in the past).
// Pure and client-safe: screen 35 uses it for the note under "Ngày" and for the list of start times.

/** 'soon' (H27, only with holdCutoffHours): every slot still ahead starts within that many hours, so none can be held. */
export type DayState = 'none' | 'open' | 'closed' | 'past' | 'full' | 'soon'
export interface DaySlot { label: string; start: string; end: string; weekdays: number[] }
export interface DayInput {
  experience: { experience_id: string; max_participants: number }
  slots: readonly DaySlot[]
  hours: readonly OperatingHoursRow[]
  /** On hold / Booked bookings of the Provider (other statuses never block). */
  bookings: readonly DemoRow[]
  now: number
  duration: number
  guests: number
  /** H27, screen 35 only: slots starting within this many hours cannot be held; they come back in `soon`. AIT leaves it out. */
  holdCutoffHours?: number
}

const DAY = 86_400_000
const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00+07:00`))

/** `soon` only when holdCutoffHours is given (H27): slots still ahead that start within that many hours. */
export interface DayResult { state: DayState; starts: string[]; soon?: string[] }
export function dayAvailability(input: DayInput & { date: string }): DayResult {
  const { date } = input
  if (!isDate(date)) return { state: 'none', starts: [] }
  const dayStart = Date.parse(`${date}T00:00:00+07:00`)
  if (dayStart + DAY <= input.now) return { state: 'past', starts: [] }
  const weekday = isoWeekdayInHanoi(hanoiTimestamp(dayStart))
  if (!input.hours.some(row => Number(row.weekday) === weekday)) return { state: 'closed', starts: [] }
  if (!input.slots.length) return { state: 'open', starts: [] } // no fixed slots: the Provider types the time, the server checks it
  const candidates = input.slots.filter(slot => slot.weekdays.includes(weekday)).map(slot => slot.start)
  if (!candidates.length) return { state: 'closed', starts: [] }
  const future = candidates.filter(start => dayStart + (Number(start.slice(0, 2)) * 60 + Number(start.slice(3, 5))) * 60_000 > input.now)
  if (!future.length) return { state: 'past', starts: [] }
  const lead = (input.holdCutoffHours ?? 0) * 3_600_000
  const soon = lead ? future.filter(start => dayStart + (Number(start.slice(0, 2)) * 60 + Number(start.slice(3, 5))) * 60_000 - lead <= input.now) : []
  if (lead && soon.length === future.length) return { state: 'soon', starts: [], soon }
  const providerId = input.bookings[0]?.provider_id ?? ''
  const starts = future.filter(start => !soon.includes(start)).filter(start => {
    const from = dayStart + (Number(start.slice(0, 2)) * 60 + Number(start.slice(3, 5))) * 60_000
    const startAt = hanoiTimestamp(from), endAt = hanoiTimestamp(from + input.duration * 60_000)
    return fitsOperatingHours(input.hours, startAt, endAt)
      && !findConflict(input.bookings, providerId, startAt, endAt)
      && slotOccupancy(input.bookings, input.experience.experience_id, startAt, endAt) + input.guests <= input.experience.max_participants
  })
  const extra = lead ? { soon } : {}
  return starts.length ? { state: 'open', starts, ...extra } : { state: 'full', starts: [], ...extra }
}

/** The nearest date, today included, within `days` days (default 30) on which the Experience can still take a booking; '' when none. */
export function nextOpenDate(input: DayInput, days = 30): string {
  const today = Date.parse(`${hanoiTimestamp(input.now).slice(0, 10)}T00:00:00+07:00`)
  for (let offset = 0; offset < days; offset++) {
    const date = hanoiTimestamp(today + offset * DAY).slice(0, 10)
    if (dayAvailability({ ...input, date }).state === 'open') return date
  }
  return ''
}
