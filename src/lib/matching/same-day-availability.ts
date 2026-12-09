import { calculateAvailability } from '@/lib/explore/availability'
import type { ExploreSeed } from '@/lib/explore/catalog'

export type SameDayCombination = 'conflict' | 'unconfirmed'

interface CraftCandidates {
  craft: string
  candidates: Array<{ provider_id: string; duration_minutes?: number }>
}

export function evaluateSameDayCombination(
  crafts: CraftCandidates[],
  date: string,
  calendar: Pick<ExploreSeed, 'provider_operating_hours' | 'bookings'>,
): SameDayCombination {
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
      const fits = availability.available_slots.some(slot =>
        Date.parse(slot.end_at) - Date.parse(slot.start_at) >= duration * 60_000,
      )
      if (fits) hasKnownOpening = true
      else hasKnownConflict = true
    }

    if (!hasKnownOpening && !hasUnknownCalendar && hasKnownConflict) return 'conflict'
  }

  return 'unconfirmed'
}
