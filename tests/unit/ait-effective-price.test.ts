import { describe, expect, it } from 'vitest'
import { candidatePrice, effectivePrice, groupDiscountRules } from '@/lib/matching/effective-price'
import { applyHardConstraints } from '@/lib/matching/constraint-engine'
import { rankCandidates } from '@/lib/matching/scoring-engine'

const rules = groupDiscountRules('exp-1', [
  { experience_id: 'exp-1', rule_kind: 'Group Discount', pax_threshold: '20', discount_percentage: '10' },
  { experience_id: 'exp-1', rule_kind: 'Group Discount', pax_threshold: '30', discount_percentage: '15' },
  { experience_id: 'exp-2', rule_kind: 'Group Discount', pax_threshold: '5', discount_percentage: '50' },
  { experience_id: 'exp-1', rule_kind: 'Early Bird', pax_threshold: '1', discount_percentage: '40' },
])

const candidate = (id: string, price: number, guests: number | null, rulesFor = rules) => ({
  experience_id: id,
  provider_id: `p-${id}`,
  price_per_person: price,
  max_participants: 40,
  effective_price_per_person: effectivePrice(price, guests, rulesFor).per_person,
})

describe('effectivePrice: the price the group really pays', () => {
  it('applies the best reached group discount of the experience only', () => {
    expect(effectivePrice(220_000, 25, rules)).toEqual({ per_person: 198_000, total: 4_950_000, base_per_person: 220_000, discount_pct: 10 })
    expect(effectivePrice(220_000, 30, rules).discount_pct).toBe(15)
    expect(effectivePrice(220_000, 15, rules)).toEqual({ per_person: 220_000, total: 3_300_000, base_per_person: 220_000, discount_pct: 0 })
    expect(effectivePrice(220_000, null, rules)).toEqual({ per_person: 220_000, total: null, base_per_person: 220_000, discount_pct: 0 })
  })

  it('falls back to the base price when no effective price is known', () => {
    expect(candidatePrice({ price_per_person: 150_000 })).toBe(150_000)
    expect(candidatePrice({ price_per_person: 150_000, effective_price_per_person: 120_000 })).toBe(120_000)
  })
})

describe('budget filter and "rẻ nhất" use the discounted price', () => {
  it('keeps a 220k experience under a 200k budget for 25 guests (198k), drops it for 15 guests', async () => {
    const for25 = await applyHardConstraints([candidate('exp-1', 220_000, 25)], { group_size: 25, max_budget_per_person: 200_000 })
    expect(for25.eligible_candidates.map(c => c.experience_id)).toEqual(['exp-1'])
    const for15 = await applyHardConstraints([candidate('exp-1', 220_000, 15)], { group_size: 15, max_budget_per_person: 200_000 })
    expect(for15.eligible_candidates).toEqual([])
  })

  it('orders "rẻ nhất" by the discounted price', async () => {
    const ranked = await rankCandidates([
      candidate('exp-3', 200_000, 25, []),
      candidate('exp-1', 220_000, 25),
    ], { ranking_preferences: { cheapest: true } })
    expect(ranked.map(c => c.experience_id)).toEqual(['exp-1', 'exp-3'])
  })
})
