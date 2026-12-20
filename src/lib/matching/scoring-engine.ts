import { candidatePrice } from '@/lib/matching/effective-price'
import { classifyCandidateCraft, craftLabel, craftTypeForPreference } from '@/lib/matching/craft-taxonomy'
import { activityTypesOf } from '@/lib/matching/activity-types'
import { softScore, type SoftRanking } from '@/lib/ait/v2/soft'

export interface MatchFactors {
  craft?: { preference: string; label: string; craft_type?: string; matched: boolean }
  experience_types?: { requested: string[]; matched: boolean }
  group_size?: number
  max_participants?: number
  budget_per_person?: number
  price_per_person?: number
  distance_km?: number
  origin?: string
}

export interface ScoredCandidate {
  experience_id: string
  provider_id: string
  village_id?: string
  name?: string
  experience_name?: string
  provider_name?: string
  category?: string
  experience_type?: string
  price_per_person?: number
  distance_km?: number
  travel_time_minutes?: number
  match_score: number
  experience_fit_score: number
  rank?: number
  [key: string]: any
}

/** Default weights (plan "Lọc và chấm điểm"): fit 30, route 25, track record 20, calendar 15, agency signals 10. */
export const DEFAULT_SCORE_WEIGHTS = { experience_fit: 0.3, route_convenience: 0.25, track_record: 0.2, calendar: 0.15, agency_preferences: 0.1 }

/** Score every unknown factor gets, so a new workshop with no history is neither rewarded nor punished. */
export const NEUTRAL_SCORE = 70
/** Weight of the neutral prior in the track-record average: a workshop needs about this many tours to move far from 70. */
export const TRACK_RECORD_PRIOR = 5

/** Bayesian average of completed tours against the neutral prior: 0 tours → 70, 5 → 85, 20 → 94. */
export function trackRecordScore(completedTours: unknown): number {
  const n = typeof completedTours === 'number' && Number.isFinite(completedTours) && completedTours > 0 ? Math.floor(completedTours) : 0
  return (n * 100 + TRACK_RECORD_PRIOR * NEUTRAL_SCORE) / (n + TRACK_RECORD_PRIOR)
}

/** open → 100, held only by an On hold booking that may still lapse → 60, no opening hours that weekday → 40,
 * unknown, no date or "soon" (H29: every slot within 24 h, nothing can be held) → neutral. */
export function calendarScore(state: unknown): number {
  if (state === 'open') return 100
  if (state === 'held') return 60
  if (state === 'closed') return 40
  return NEUTRAL_SCORE
}

function weightsFor(profile: any): typeof DEFAULT_SCORE_WEIGHTS {
  const custom = profile?.preference_weights
  if (!custom || typeof custom !== 'object') return DEFAULT_SCORE_WEIGHTS
  // Older weight sets (experience_fit / route_convenience / agency_preferences / provider_quality) still apply:
  // provider_quality now weighs the track record, and the calendar keeps its default share.
  const merged = {
    experience_fit: Number(custom.experience_fit ?? DEFAULT_SCORE_WEIGHTS.experience_fit),
    route_convenience: Number(custom.route_convenience ?? DEFAULT_SCORE_WEIGHTS.route_convenience),
    track_record: Number(custom.track_record ?? custom.provider_quality ?? DEFAULT_SCORE_WEIGHTS.track_record),
    calendar: Number(custom.calendar ?? DEFAULT_SCORE_WEIGHTS.calendar),
    agency_preferences: Number(custom.agency_preferences ?? DEFAULT_SCORE_WEIGHTS.agency_preferences),
  }
  const total = Object.values(merged).reduce((sum, value) => sum + (Number.isFinite(value) && value > 0 ? value : 0), 0)
  if (total <= 0) return DEFAULT_SCORE_WEIGHTS
  return Object.fromEntries(Object.entries(merged).map(([key, value]) => [key, (Number.isFinite(value) && value > 0 ? value : 0) / total])) as typeof DEFAULT_SCORE_WEIGHTS
}

export async function scoreCandidate(
  candidate: any,
  profile: any
): Promise<ScoredCandidate> {
  const weights = weightsFor(profile)

  // 1. Experience fit: craft (by the Provider's published craft_type, #26, #32) and activity kind; the mean of the
  // parts the customer asked for, neutral when they asked for neither.
  const matchingAttr = profile?.matching_attributes || []
  const requestedTypes = matchingAttr
    .filter((a: any) => a.type === 'experience_type')
    .map((a: any) => a.value)
  const candidateTypes = activityTypesOf(candidate) // H4: every type of the experience; any one of them may be the wanted one
  const typeMatched = candidateTypes.some(type => requestedTypes.includes(type))
  const craftAttr = matchingAttr.find((a: any) => a.type === 'craft_preference')?.value?.toLowerCase()
  const wantedCraftType = craftAttr ? craftTypeForPreference(craftAttr) : undefined
  const craftMatched = Boolean(wantedCraftType) && candidate.craft_type === wantedCraftType
  const fitParts: number[] = []
  if (craftAttr) fitParts.push(craftMatched ? 100 : 65)
  if (requestedTypes.length > 0) fitParts.push(typeMatched ? 88 : 45)
  const experienceFitScore = fitParts.length ? Math.round(fitParts.reduce((a, b) => a + b, 0) / fitParts.length) : NEUTRAL_SCORE

  // 2. Route convenience (shorter distance → higher), neutral when the distance is unknown.
  const distanceKm = typeof candidate.distance_km === 'number' ? candidate.distance_km : undefined
  const routeScore = distanceKm === undefined ? NEUTRAL_SCORE : Math.max(20, Math.min(100, 100 - distanceKm * 2))

  // 3. Track record from completed tours (no guessing from the experience name), 4. calendar on the wanted date,
  // 5. the agency's own learned preference.
  const trackScore = trackRecordScore(candidate.completed_tours)
  const dateScore = calendarScore(candidate.date_state)
  const agencyPrefScore = typeof candidate.historical_agency_preference_weight === 'number'
    ? candidate.historical_agency_preference_weight * 100
    : NEUTRAL_SCORE

  const totalScore =
    experienceFitScore * weights.experience_fit +
    routeScore * weights.route_convenience +
    trackScore * weights.track_record +
    dateScore * weights.calendar +
    agencyPrefScore * weights.agency_preferences

  const normalizedScore = Math.round(Math.max(0, Math.min(100, totalScore)) * 10) / 10

  // Factors actually evaluated for this candidate; the explanation is built from these only (#25).
  const hard = profile?.hard_constraints || {}
  const matchFactors: MatchFactors = {
    craft: craftAttr ? { preference: craftAttr, label: craftLabel(craftAttr), craft_type: wantedCraftType, matched: craftMatched } : undefined,
    experience_types: requestedTypes.length > 0 ? { requested: requestedTypes, matched: typeMatched } : undefined,
    group_size: hard.group_size,
    max_participants: candidate.max_participants ?? candidate.max_capacity,
    budget_per_person: hard.max_budget_per_person,
    price_per_person: candidate.price_per_person,
    distance_km: distanceKm,
    origin: hard.origin?.origin_address,
  }

  return {
    ...candidate,
    match_score: normalizedScore,
    experience_fit_score: experienceFitScore,
    match_factors: matchFactors,
  }
}

export async function rankCandidates(
  candidates: any[],
  profile: any
): Promise<ScoredCandidate[]> {
  const scored = await Promise.all(candidates.map(c => scoreCandidate(c, profile)))

  // The craft the Agency asked for comes first: a workshop of another craft never outranks a matching one because of
  // distance or track record. Scores are not changed.
  const craftFirst = (c: ScoredCandidate) => (c.match_factors?.craft && !c.match_factors.craft.matched ? 1 : 0)
  // On equal scores, the workshop whose own craft is exactly the one asked for (silk weaving for "silk", not embroidery
  // of the same craft type) goes first.
  const inexact = (c: ScoredCandidate) => {
    const wanted = c.match_factors?.craft?.preference
    return wanted && classifyCandidateCraft(c) !== wanted ? 1 : 0
  }
  scored.sort((a, b) => craftFirst(a) - craftFirst(b) || b.match_score - a.match_score || inexact(a) - inexact(b))

  // AI matching v2 step 4 (jade 16/12): soft ideas from a vague message ("chi phí sương sương", "có gì mang về") order
  // the list by how many ideas each workshop meets; nothing is hidden and the scores are not changed.
  const soft = profile?.ranking_preferences?.soft as SoftRanking | undefined
  if (soft) {
    const points = new Map(scored.map(c => [c, softScore(c, soft)]))
    const cheaper = (a: ScoredCandidate, b: ScoredCandidate) => (soft.cheap_first ? candidatePrice(a) - candidatePrice(b) : 0)
    scored.sort((a, b) => craftFirst(a) - craftFirst(b) || points.get(b)! - points.get(a)! || cheaper(a, b))
  }

  // "rẻ nhất": the Agency asked for the lowest price, so price orders the list and the fit score
  // breaks ties. The scores themselves are not changed.
  if (profile?.ranking_preferences?.cheapest === true) {
    const price = (c: ScoredCandidate) => candidatePrice(c)
    scored.sort((a, b) => price(a) - price(b) || b.match_score - a.match_score)
  } else if (profile?.ranking_preferences?.nearest === true) {
    const distance = (c: ScoredCandidate & { distance_km?: number }) =>
      typeof c.distance_km === 'number' ? c.distance_km : Number.POSITIVE_INFINITY
    scored.sort((a, b) => distance(a) - distance(b) || b.match_score - a.match_score)
  }

  // No craft named: the first three cards come from three different crafts (step 4), keeping the order otherwise.
  if (soft?.diverse_crafts) diversifyTop(scored, 3)

  return scored.map((candidate, index) => ({
    ...candidate,
    rank: index + 1,
  }))
}

/** Moves the best workshop of a craft not yet in the first `count` places up, one craft per place. */
export function diversifyTop<T>(list: T[], count: number): void {
  const craftOf = (c: T) => classifyCandidateCraft(c as any) ?? `other:${(c as any).craft_type ?? ''}`
  for (let place = 1; place < Math.min(count, list.length); place += 1) {
    const used = new Set(list.slice(0, place).map(craftOf))
    if (!used.has(craftOf(list[place]))) continue
    const next = list.findIndex((c, index) => index > place && !used.has(craftOf(c)))
    if (next > place) list.splice(place, 0, ...list.splice(next, 1))
  }
}

export const scoreAndRankCandidates = rankCandidates
