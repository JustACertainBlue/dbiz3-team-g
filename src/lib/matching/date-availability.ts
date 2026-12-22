// Whether an experience can still take this group on the wanted date, by the same rules a booking is created with
// (operating hours, time slots, overlap with On hold / Booked bookings, capacity per slot, not in the past).
// Bookings are read fresh on every matching request, so a hold another agency released frees the day at once.
// A day blocked only by On hold bookings is "held": the hold may lapse or be released, so it is kept (scored lower,
// with a note) instead of hidden. A weekday without opening hours is "closed": kept, scored lower, with a note. Pure.
// H29: a day whose remaining slots all start within HOLD_CUTOFF_HOURS (24 h, spec-BKG BR-004, the same rule as booking) is "soon":
// no slot can be held, so it is kept with a neutral score and the card says to message the workshop.
import { dayAvailability, type DayInput, type DaySlot } from '@/lib/booking/day-availability'
import { HOLD_CUTOFF_HOURS } from '@/lib/provider/hold-hours'
import { SOON_DAY_NOTE } from './soon-day'
import { hanoiTimestamp } from '@/lib/booking/clock'
import { parseSlots } from '@/lib/explore/vocabulary'
import type { DemoRow } from '@/lib/demo/types'
import type { OperatingHoursRow } from '@/lib/booking/operating-hours'

export type DateState = 'open' | 'held' | 'full' | 'closed' | 'past' | 'soon' | 'unknown'

/** H29: the card note of a "soon" day; also the several-craft notice for such a day. */
export { SOON_DAY_NOTE }
export const dateNoteFor = (state: unknown): string | undefined => (state === 'soon' ? SOON_DAY_NOTE : undefined)
export interface DateFit { state: DateState; next_open?: string }

export interface MatchingCalendar {
  hours: ReadonlyArray<OperatingHoursRow & { provider_id?: string }>
  bookings: readonly DemoRow[]
  slots: readonly DemoRow[]
}

const DAY = 86_400_000
const BLOCKING = new Set(['On hold', 'Booked'])

const toMinutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5))
const toClock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`

/**
 * The experience's published time slots; without any, every half hour of the opening hours at which the whole
 * experience still fits. Without this a workshop with no fixed slots could never show as full, because the booking
 * check leaves the time to the Provider when there are no slots.
 */
function slotsFor(experienceId: string, rows: readonly DemoRow[], hours: ReadonlyArray<OperatingHoursRow>, duration: number): DaySlot[] {
  const published = parseSlots(rows.filter(row => row.experience_id === experienceId) as DemoRow[])
    .map(slot => ({ ...slot, weekdays: slot.weekdays.length ? slot.weekdays : [1, 2, 3, 4, 5, 6, 7] }))
  if (published.length > 0) return published
  const synthetic: DaySlot[] = []
  for (const row of hours) {
    const weekday = Number(row.weekday)
    const open = toMinutes(String(row.local_start)), close = toMinutes(String(row.local_end))
    if (!Number.isInteger(weekday) || !Number.isFinite(open) || !Number.isFinite(close)) continue
    for (let start = open; start + duration <= close; start += 30) {
      synthetic.push({ label: toClock(start), start: toClock(start), end: toClock(start + duration), weekdays: [weekday] })
    }
  }
  return synthetic
}

/** True when the date keeps this experience out of the results: every slot of the day is taken, or the day is over.
 * "closed" (no opening hours that weekday) only lowers the score, because many workshops have not entered every
 * weekday yet and hiding them would hide good matches. */
export const isDateBlocked = (state: DateState) => state === 'full' || state === 'past'

export function dateFitFor(
  candidate: { experience_id: string; provider_id: string; max_participants?: number; max_capacity?: number; duration_minutes?: number },
  date: string,
  guests: number,
  calendar: MatchingCalendar,
  now: number,
  lookAheadDays = 14,
): DateFit {
  const hours = calendar.hours.filter(row => row.provider_id === candidate.provider_id)
  const duration = Number(candidate.duration_minutes)
  const capacity = Number(candidate.max_participants ?? candidate.max_capacity)
  // No published opening hours or duration: the calendar is unknown, never a reason to hide the workshop.
  if (hours.length === 0 || !Number.isFinite(duration) || duration <= 0 || !Number.isFinite(capacity) || capacity <= 0) return { state: 'unknown' }

  const bookings = calendar.bookings.filter(row => row.provider_id === candidate.provider_id && BLOCKING.has(String(row.status)))
  const input: DayInput = {
    experience: { experience_id: candidate.experience_id, max_participants: capacity },
    slots: slotsFor(candidate.experience_id, calendar.slots, hours, duration),
    hours,
    bookings,
    now,
    duration,
    guests: Math.max(1, guests),
    holdCutoffHours: HOLD_CUTOFF_HOURS, // H29: same 24 h rule as booking; also keeps next_open on a day that can still be held
  }
  const day = dayAvailability({ ...input, date })
  if (day.state === 'none') return { state: 'unknown' }
  if (day.state === 'open') return { state: 'open' }
  if (day.state === 'soon') return { state: 'soon' }
  if (day.state === 'full') {
    const withoutHolds = dayAvailability({ ...input, bookings: bookings.filter(row => row.status !== 'On hold'), date })
    if (withoutHolds.state === 'open') return { state: 'held' }
  }
  const start = Date.parse(`${date}T00:00:00+07:00`)
  for (let offset = 1; offset <= lookAheadDays; offset++) {
    const next = hanoiTimestamp(start + offset * DAY).slice(0, 10)
    if (dayAvailability({ ...input, date: next }).state === 'open') return { state: day.state, next_open: next }
  }
  return { state: day.state }
}

/** Completed tours per experience, for the track-record score. */
export function completedToursByExperience(bookings: readonly DemoRow[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const row of bookings) {
    if (row.status !== 'Completed' || typeof row.experience_id !== 'string') continue
    counts.set(row.experience_id, (counts.get(row.experience_id) ?? 0) + 1)
  }
  return counts
}
