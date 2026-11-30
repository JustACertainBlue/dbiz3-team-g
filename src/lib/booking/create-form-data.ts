import { demoRepository } from '../db/application-store'
import { parseSlots } from '../explore/vocabulary'
import type { DemoRow } from '../demo/types'
import { bookingConditionsFromExperience, type BookingConditions } from './create-booking'
import type { DiscountRule } from './group-price'
import type { OperatingHoursRow } from './operating-hours'
import type { DaySlot } from './day-availability'

// Data of screen 35 (create) and its edit twin for one Provider. Xưởng B: every read is keyed by provider_id or by the
// Provider's own ids (no whole-table read), and only the fields the form needs reach the browser.

export interface FormExperience {
  experience_id: string; name: string; duration_minutes: number; max_participants: number; price_per_person: number
  conditions: BookingConditions; rules: DiscountRule[]; slots: DaySlot[]
}
/** Only booking_id, provider_id, experience_id, status, start_at, end_at and group_size are sent to the browser. */
export type BlockingBooking = DemoRow

export async function loadProviderFormData(providerId: string, now: Date): Promise<{ experiences: FormExperience[]; hours: OperatingHoursRow[]; bookings: BlockingBooking[] }> {
  const repository = demoRepository()
  const rows = (await repository.where('experiences', { provider_id: providerId })).filter(row => !row.archived_at)
  const experiences = await Promise.all(rows.map(async (row): Promise<FormExperience> => {
    const [rules, slotRows] = await Promise.all([
      repository.where('experience_discount_rules', { experience_id: row.experience_id }),
      repository.where('experience_slots', { experience_id: row.experience_id }).catch((): DemoRow[] => []),
    ])
    return {
      experience_id: row.experience_id, name: row.name, duration_minutes: Number(row.duration_minutes), max_participants: Number(row.max_participants),
      price_per_person: Number(row.price_per_person), conditions: bookingConditionsFromExperience(row),
      rules: rules.filter(rule => rule.rule_kind === 'Group Discount').map(rule => ({ pax: Number(rule.pax_threshold), pct: Number(rule.discount_percentage) })),
      slots: parseSlots(slotRows).map(slot => ({ label: slot.label, start: slot.start, end: slot.end, weekdays: slot.weekdays })),
    }
  }))
  const hours = (await repository.where('provider_operating_hours', { provider_id: providerId }))
    .map(row => ({ weekday: row.weekday, local_start: row.local_start, local_end: row.local_end }))
  // Only On hold / Booked bookings that end after today block a day (the same statuses the server's overlap check uses).
  const bookings = (await repository.where('bookings', { provider_id: providerId }))
    .filter(row => (row.status === 'On hold' || row.status === 'Booked') && Date.parse(row.end_at) > now.getTime() - 86_400_000)
    .map(row => ({ booking_id: row.booking_id, provider_id: row.provider_id, experience_id: row.experience_id, status: row.status, start_at: row.start_at, end_at: row.end_at, group_size: row.group_size }))
  return { experiences, hours, bookings }
}
