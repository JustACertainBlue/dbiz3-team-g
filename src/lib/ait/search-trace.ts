/** What one search did, in counts taken from the search itself. Shown by the "thinking" line of Ghép tour AI. */
export type SearchCriterion = 'craft' | 'village' | 'guests' | 'budget' | 'excluded'

export interface SearchTrace {
  /** The criteria understood so far, in words; empty when the Agency gave none. */
  understood: string
  /** Verified, listed experiences the search started from. */
  considered: number
  /** Left out because they were shown in the last two answers. */
  skipped_shown: number
  /** Only with a wanted date: how many the calendar removed (day full or over). */
  date?: { wanted: string; blocked: number }
  /** The criteria the filter really used. */
  criteria: SearchCriterion[]
  /** Set when too few fitted the budget and it was widened. */
  budget_widened_pct?: number
  /** Left after the filter. */
  fitting: number
  top: number
  more: number
}

/** The criteria `applyHardConstraints` used with these constraints. */
export function criteriaUsed(constraints: any): SearchCriterion[] {
  const used: SearchCriterion[] = []
  if (constraints?.craft_preferences?.length) used.push('craft')
  if (constraints?.included_village_ids?.length) used.push('village')
  if ((constraints?.group_size || constraints?.min_group_size || 0) > 0) used.push('guests')
  if ((constraints?.max_budget_per_person ?? constraints?.budget_per_person) !== undefined) used.push('budget')
  if (constraints?.excluded_village_ids?.length || constraints?.excluded_crafts?.length) used.push('excluded')
  return used
}
