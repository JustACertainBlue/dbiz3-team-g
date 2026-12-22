// One price rule for AI matching, the Explore card and the reasons: the price the group really pays.
// A "Group Discount" rule of the experience (experience_discount_rules) applies once the group reaches its
// pax_threshold; the best reached rule wins. Without a group size the base price stands.

export interface DiscountRuleRow {
  experience_id?: unknown
  rule_kind?: unknown
  pax_threshold?: unknown
  discount_percentage?: unknown
}

export interface GroupDiscountRule { pax: number; pct: number }

export interface EffectivePrice {
  /** Price per guest after the reached group discount (not rounded; compare budgets with it). */
  per_person: number
  /** Total for the group after discount, rounded to whole VND; null without a group size. */
  total: number | null
  base_per_person: number
  /** 0 when no rule is reached. */
  discount_pct: number
}

export function groupDiscountRules(experienceId: string, rules: readonly DiscountRuleRow[] = []): GroupDiscountRule[] {
  return rules
    .filter(rule => rule.experience_id === experienceId && rule.rule_kind === 'Group Discount')
    .map(rule => ({ pax: Number(rule.pax_threshold), pct: Number(rule.discount_percentage) }))
    .filter(rule => Number.isFinite(rule.pax) && rule.pax > 0 && Number.isFinite(rule.pct) && rule.pct > 0 && rule.pct < 100)
    .sort((a, b) => a.pax - b.pax)
}

/** The best discount the group reaches; undefined when none. */
export function reachedGroupDiscount(rules: readonly GroupDiscountRule[], guests: number | null | undefined): GroupDiscountRule | undefined {
  if (!guests || !Number.isFinite(guests) || guests <= 0) return undefined
  return rules.filter(rule => guests >= rule.pax).sort((a, b) => b.pct - a.pct)[0]
}

export function effectivePrice(
  basePerPerson: number,
  guests: number | null | undefined,
  rules: readonly GroupDiscountRule[] = [],
): EffectivePrice {
  const base = Number(basePerPerson)
  const reached = reachedGroupDiscount(rules, guests)
  const pct = reached?.pct ?? 0
  const perPerson = base * (100 - pct) / 100
  const total = guests && guests > 0 ? Math.round(base * guests * (100 - pct) / 100) : null
  return { per_person: perPerson, total, base_per_person: base, discount_pct: pct }
}

/** The price a candidate is filtered and sorted by: the effective one when known, else the base price. */
export function candidatePrice(candidate: { effective_price_per_person?: unknown; price_per_person?: unknown }): number {
  const effective = Number(candidate.effective_price_per_person)
  if (candidate.effective_price_per_person !== undefined && Number.isFinite(effective)) return effective
  const base = Number(candidate.price_per_person)
  return Number.isFinite(base) ? base : Number.POSITIVE_INFINITY
}
