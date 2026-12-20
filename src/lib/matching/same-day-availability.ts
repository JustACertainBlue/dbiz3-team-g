import { calculateAvailability } from '@/lib/explore/availability'
import type { ExploreSeed } from '@/lib/explore/catalog'
import { HOLD_CUTOFF_HOURS, slotTiming } from '@/lib/provider/hold-hours'

/** 'soon' (H29): a craft fits that day only in slots starting within 24 h of `now` (nothing can be held; message the workshop). */
export type SameDayCombination = 'conflict' | 'unconfirmed' | 'soon'

interface CraftCandidates {
  craft: string
  candidates: Array<{ provider_id: string; duration_minutes?: number }>
}

export function evaluateSameDayCombination(
  crafts: CraftCandidates[],
  date: string,
  calendar: Pick<ExploreSeed, 'provider_operating_hours' | 'bookings'>,
  /** H29: the current time; without it the 24 h rule is not applied (as before) */
  now?: number,
): SameDayCombination {
  const earliest = typeof now === 'number' ? now + HOLD_CUTOFF_HOURS * 3_600_000 : -Infinity
  let soon = false
  if (crafts.length < 2 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'unconfirmed'
  const parsedDate = new Date(`${date}T00:00:00Z`)
  if (!Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) return 'unconfirmed'
  const weekday = (parsedDate.getUTCDay() + 6) % 7 + 1
  const operatingHours = calendar.provider_operating_hours ?? []
  const bookings = calendar.bookings ?? []

  for (const craft of crafts) {
    if (craft.candidates.length === 0) return 'unconfirmed'
    let hasUnknownCalendar = false
    let hasKnownOpening = false
    let hasKnownConflict = false
    let hasSoonOnly = false

    for (const candidate of craft.candidates) {
      const providerHours = operatingHours.filter(row => row.provider_id === candidate.provider_id)
      const duration = Number(candidate.duration_minutes)
      if (providerHours.length === 0 || !Number.isFinite(duration) || duration <= 0) {
        hasUnknownCalendar = true
        continue
      }

      const weekdayHours = providerHours.filter(row => Number(row.weekday) === weekday)
      if (weekdayHours.length === 0) {
        hasKnownConflict = true
        continue
      }

      const availability = calculateAvailability(
        candidate.provider_id,
        weekdayHours,
        bookings,
        { from: date, to: date },
      )
      // H29: the first start that can still be held, by H28's slotTiming (exactly 24 h away is 'soon'; one minute later is not).
      const fitsFrom = (from: number) => availability.available_slots.some(slot => {
        let start = Math.max(Date.parse(slot.start_at), from)
        if (typeof now === 'number' && from > -Infinity && slotTiming(now, start) !== 'open') start += 60_000
        return Date.parse(slot.end_at) - start >= duration * 60_000
      })
      if (fitsFrom(earliest)) hasKnownOpening = true
      else if (fitsFrom(-Infinity)) hasSoonOnly = true
      else hasKnownConflict = true
    }

    if (!hasKnownOpening && !hasUnknownCalendar && !hasSoonOnly && hasKnownConflict) return 'conflict'
    if (!hasKnownOpening && !hasUnknownCalendar && hasSoonOnly) soon = true
  }

  return soon ? 'soon' : 'unconfirmed'
}
