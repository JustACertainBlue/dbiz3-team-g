import { groupPrice, type DiscountRule } from './group-price'

// Xưởng B #3: agreed_price_total = price per guest × guests × (1 − discount % / 100), computed on the server.
// The discount is a whole percent (0–100) typed by the Provider; its default is the Group Discount rule of the guests.

const MAX_PER_GUEST = 1_000_000_000

/** Whole VND. */
export const agreedTotal = (perGuest: number, guests: number, percent: number): number => Math.round(perGuest * guests * (100 - percent) / 100)

/** The Group Discount % of the Experience for this many guests (0 when no rule is reached). */
export const ruleDiscountPct = (guests: number, rules: readonly DiscountRule[]): number => groupPrice(1, guests, rules).pct

/**
 * Reads `price_per_guest` + `discount_percent` of a create / update body.
 * null: neither field is present (legacy `agreed_price` or the list price applies);
 * { error }: the fields are wrong or mixed with a client total; { total }: the computed total.
 */
export function parsePriceFields(input: Record<string, unknown>, guests: number): { total: number } | { error: string } | null {
  const hasPerGuest = input.price_per_guest !== undefined, hasPercent = input.discount_percent !== undefined
  if (!hasPerGuest && !hasPercent) return null
  if (input.agreed_price !== undefined) return { error: 'send agreed_price or price_per_guest with discount_percent, not both' }
  if (!hasPerGuest || !hasPercent) return { error: 'price_per_guest and discount_percent must be sent together' }
  const perGuest = input.price_per_guest, percent = input.discount_percent
  if (typeof perGuest !== 'number' || !Number.isFinite(perGuest) || perGuest <= 0 || perGuest > MAX_PER_GUEST) return { error: `price_per_guest must be a number > 0 and <= ${MAX_PER_GUEST}` }
  if (typeof percent !== 'number' || !Number.isInteger(percent) || percent < 0 || percent > 100) return { error: 'discount_percent must be a whole number from 0 to 100' }
  const total = agreedTotal(perGuest, guests, percent)
  if (!(total > 0)) return { error: 'the agreed total must be > 0' }
  return { total }
}
