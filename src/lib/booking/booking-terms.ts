import { rulesOf, type DiscountRule } from './group-price'

// Xưởng H17 (decision of Khánh Linh, 09/12; deviation row 52): the workshop may change price, discounts and location while a
// Booking is active, so every Booking keeps its own copy of them in bookings.conditions_snapshot (no migration):
//   price_per_person (number, VND), group_discounts ([{ pax_threshold, discount_percentage }]), location_address (string).
// Readers take the snapshot key by key and fall back to the Experience only for a key that is missing (Bookings made before H17,
// until supabase/manual/h17_booking_terms_fill.sql has filled them). Client-safe: pure functions.

export interface SnapshotTerms {
  price_per_person?: number
  group_discounts?: Array<{ pax_threshold: number; discount_percentage: number }>
  location_address?: string
}

export interface BookingTerms { perGuest: number; rules: DiscountRule[]; address: string }

const isRule = (value: unknown): value is { pax_threshold: number; discount_percentage: number } =>
  !!value && typeof value === 'object' && Number.isFinite(Number((value as Record<string, unknown>).pax_threshold)) && Number.isFinite(Number((value as Record<string, unknown>).discount_percentage))

/** The three H17 keys of a stored conditions_snapshot; a key that is absent or malformed is left out. */
export function snapshotTerms(conditionsSnapshot: string | undefined | null): SnapshotTerms {
  let parsed: unknown
  try { parsed = JSON.parse(conditionsSnapshot ?? '') } catch { return {} }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
  const raw = parsed as Record<string, unknown>
  const terms: SnapshotTerms = {}
  if (typeof raw.price_per_person === 'number' && Number.isFinite(raw.price_per_person)) terms.price_per_person = raw.price_per_person
  if (Array.isArray(raw.group_discounts) && raw.group_discounts.every(isRule)) {
    terms.group_discounts = raw.group_discounts.map(rule => ({ pax_threshold: Number(rule.pax_threshold), discount_percentage: Number(rule.discount_percentage) }))
  }
  if (typeof raw.location_address === 'string') terms.location_address = raw.location_address
  return terms
}

/** What create-booking stores: the Experience's price and address and its Group Discount rules at that moment. */
export function termsOfExperience(experience: { price_per_person?: string; experience_location_address?: string }, ruleRows: readonly Record<string, string>[], experienceId: string): Required<SnapshotTerms> {
  return {
    price_per_person: Number(experience.price_per_person ?? 0),
    group_discounts: rulesOf(ruleRows, experienceId).map(rule => ({ pax_threshold: rule.pax, discount_percentage: rule.pct })),
    location_address: experience.experience_location_address ?? '',
  }
}

/** Snapshot first, key by key; the Experience (and its current rules) only for a missing key. */
export function resolveTerms(booking: { conditions_snapshot?: string }, experience: { price_per_person?: string; experience_location_address?: string } | undefined, rules: readonly DiscountRule[]): BookingTerms {
  const own = snapshotTerms(booking.conditions_snapshot)
  return {
    perGuest: own.price_per_person ?? Number(experience?.price_per_person ?? 0),
    rules: own.group_discounts ? own.group_discounts.map(rule => ({ pax: rule.pax_threshold, pct: rule.discount_percentage })) : [...rules],
    address: own.location_address ?? experience?.experience_location_address ?? '',
  }
}

/** resolveTerms with the experience_discount_rules rows of the Booking's Experience. */
export function bookingTerms(booking: { experience_id: string; conditions_snapshot?: string }, experience: { price_per_person?: string; experience_location_address?: string } | undefined, ruleRows: readonly Record<string, string>[]): BookingTerms {
  return resolveTerms(booking, experience, rulesOf(ruleRows, booking.experience_id))
}
