// Xưởng H5 (design 07/12): data for the yellow "chờ thanh toán" strip of the workshop dashboard. Pure, read-only.
type Row = Record<string, string | undefined>

export interface HoldBanner {
  /** On hold bookings of this workshop that are still inside their hold (hold_expires_at in the future). */
  count: number
  /** The one that expires first. */
  bookingId: string
  company: string
  /** Whole hours left on that one (floored). */
  hoursLeft: number
  underOneHour: boolean
}

/** Null when no live hold: a hold already past hold_expires_at (waiting for the expiry job) never counts. */
export function holdBanner(seed: { bookings: Row[]; agencies?: Row[]; experiences?: Row[] }, providerId: string, now: number): HoldBanner | null {
  const live = seed.bookings
    .filter(b => b.provider_id === providerId && b.status === 'On hold' && Date.parse(b.hold_expires_at ?? '') > now)
    .sort((a, b) => Date.parse(a.hold_expires_at as string) - Date.parse(b.hold_expires_at as string) || (a.booking_id as string).localeCompare(b.booking_id as string))
  if (!live.length) return null
  const first = live[0]
  const left = Date.parse(first.hold_expires_at as string) - now
  const company = seed.agencies?.find(a => a.agency_id === first.agency_id)?.company_name || seed.experiences?.find(e => e.experience_id === first.experience_id)?.name || ''
  return { count: live.length, bookingId: first.booking_id as string, company, hoursLeft: Math.floor(left / 3_600_000), underOneHour: left < 3_600_000 }
}
