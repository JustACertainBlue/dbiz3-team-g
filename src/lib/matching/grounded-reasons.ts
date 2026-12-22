// RES-07, FB-03, FB-05, SOFT-02: a recommendation reason is written only from the facts of the candidate
// that was retrieved. The model returns structured claims, and each claim names the fact it relies on.
// Code checks the structure only (the fact id exists and belongs to this candidate); it never reads the
// language of a claim. A claim without a valid fact id is dropped, so it never reaches the card.

export interface CriterionEntry {
  id: string
  label: string
}

export interface RawGroundedClaim {
  text: string
  fact_id: string | null
}

export interface RawCriterionCoverage {
  criterion_id: string
  fact_id: string | null
}

export interface RawGroundedReason {
  claims: RawGroundedClaim[]
  criteria: RawCriterionCoverage[]
}

export const MAX_CLAIMS_PER_REASON = 3

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

const hasValue = (value: unknown): boolean => {
  if (value === undefined || value === null) return false
  if (typeof value === 'string') return value.trim().length > 0
  if (Array.isArray(value)) return value.length > 0
  return true
}

/** The id the model must cite for one fact of one experience. It is built, never invented by the model. */
export const factIdOf = (experienceId: string, key: string): string => `${experienceId}#${key}`

/** Ids of the facts that exist for this experience (a fact with no value cannot be cited). */
export function validFactIds(experienceId: string, facts: Record<string, unknown>): Set<string> {
  return new Set(Object.keys(facts).filter(key => hasValue(facts[key])).map(key => factIdOf(experienceId, key)))
}

/** The shape of the model answer for one experience. Anything else is treated as "no grounded reason". */
export function parseRawGroundedReason(value: unknown): RawGroundedReason | null {
  if (!isPlainObject(value)) return null
  const claims = Array.isArray(value.claims)
    ? value.claims.flatMap((claim): RawGroundedClaim[] => {
      if (!isPlainObject(claim) || typeof claim.text !== 'string') return []
      return [{ text: claim.text, fact_id: typeof claim.fact_id === 'string' ? claim.fact_id : null }]
    })
    : []
  const criteria = Array.isArray(value.criteria)
    ? value.criteria.flatMap((entry): RawCriterionCoverage[] => {
      if (!isPlainObject(entry) || typeof entry.criterion_id !== 'string') return []
      return [{ criterion_id: entry.criterion_id, fact_id: typeof entry.fact_id === 'string' ? entry.fact_id : null }]
    })
    : []
  return { claims, criteria }
}

/** Criteria the search filters on before any card is shown. */
const FILTERED_CRITERIA = new Set(['group_size', 'budget'])

export interface ComposedReason {
  claims: string[]
  /** Labels of the customer criteria that no fact of this experience confirms. */
  unconfirmed: string[]
}

/**
 * Keeps the claims that cite a fact of this experience, and lists the criteria the facts do not confirm.
 * A criterion counts as confirmed only when the model cites a valid fact id for it.
 */
export function composeGroundedReason(
  raw: RawGroundedReason | null | undefined,
  factIds: Set<string>,
  criteria: CriterionEntry[],
): ComposedReason {
  if (!raw) return { claims: [], unconfirmed: [] }
  const seen = new Set<string>()
  const claims: string[] = []
  for (const claim of raw.claims) {
    const text = claim.text.trim()
    if (!text || !claim.fact_id || !factIds.has(claim.fact_id) || seen.has(text)) continue
    seen.add(text)
    claims.push(text)
    if (claims.length === MAX_CLAIMS_PER_REASON) break
  }
  const confirmed = new Set(raw.criteria
    .filter(entry => entry.fact_id !== null && factIds.has(entry.fact_id))
    .map(entry => entry.criterion_id))
  // jade 22/12: the group size and the budget are filters every card has passed, so they are never "not confirmed"
  // ("Chưa xác nhận được: số khách 1, ngân sách tối đa 200.000" on a card that fits both read as a doubt).
  const open = criteria.filter(criterion => !FILTERED_CRITERIA.has(criterion.id))
  const unconfirmed = claims.length === 0
    ? []
    : confirmed.size > 0 && confirmed.size < open.length
      ? open.map(criterion => criterion.label)
      : open.filter(criterion => !confirmed.has(criterion.id)).map(criterion => criterion.label)
  return { claims, unconfirmed }
}

/** The sentence shown when a criterion has no supporting fact. Fixed on purpose: it states a missing fact. */
export function unconfirmedSentence(labels: string[], language: 'vi' | 'en' = 'vi'): string {
  if (labels.length === 0) return ''
  return language === 'en'
    ? `Not confirmed yet: ${labels.join(', ')}.`
    : `Chưa xác nhận được: ${labels.join(', ')}.`
}
