export type BudgetScope = 'per_person' | 'total' | 'unspecified'

export interface NormalizedBudget {
  per_person?: number
  basis: 'per_person' | 'group_total'
}

/**
 * Pure arithmetic normalization after the LLM returns a numeric VND amount and scope.
 * Defaults "unspecified" to per-person, and divides "total" by group_size when known.
 */
export function normalizeBudgetVnd(
  amountVnd: number | null | undefined,
  scope: BudgetScope = 'unspecified',
  groupSize?: number,
): NormalizedBudget {
  if (typeof amountVnd !== 'number' || !Number.isFinite(amountVnd) || amountVnd <= 0) {
    return { basis: scope === 'total' ? 'group_total' : 'per_person' }
  }
  const rounded = Math.round(amountVnd)
  if (scope === 'total') {
    if (typeof groupSize === 'number' && Number.isInteger(groupSize) && groupSize > 0) {
      return { per_person: Math.max(1, Math.round(rounded / groupSize)), basis: 'group_total' }
    }
    return { basis: 'group_total' }
  }
  return { per_person: rounded, basis: 'per_person' }
}
