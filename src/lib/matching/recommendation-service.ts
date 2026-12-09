import { AiServiceUnavailableError, ConversationalAiService } from '@/lib/ai/llm-service'
import { activityOther, activityTypesOf } from './activity-types'
import { classifyCandidateCraft, detectAllCraftPreferences } from '@/lib/matching/craft-taxonomy'
import { logger } from '../log'

export interface RecommendationItem {
  experience_id: string
  provider_id?: string
  experience_name?: string
  provider_name?: string
  rank: number
  match_score: number
  explanation: string
}

export interface RecommendationOutput {
  top_matches: RecommendationItem[]
  additional_suggestions: RecommendationItem[]
}

export interface RelaxationSuggestion {
  criterion: 'Budget' | 'Distance' | 'Dates'
  suggested_value: string | number
}

export interface RelaxationOutput {
  relaxation_suggestions: RelaxationSuggestion[]
  conversation_prompt: string
}

// BR-020, #30: candidates scoring below the no-match threshold are never shown.
export const SCORE_THRESHOLD = 60

export function applyScoreThreshold<T extends { match_score?: number }>(candidates: T[]): T[] {
  return candidates.filter(candidate => candidate.match_score === undefined || candidate.match_score >= SCORE_THRESHOLD)
}

const viNumber = (amount: number) => amount.toLocaleString('vi-VN')

function foldName(value: string): string {
  return value.toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const NAME_STOP_WORDS = new Set(['combo', 'va', 'tham', 'quan', 'xuong', 'trainghiem', 'workshop'])

function nameTokens(item: any): Set<string> {
  return new Set(foldName(item.experience_name || item.name || '')
    .split(' ')
    .filter(word => word.length > 1 && !NAME_STOP_WORDS.has(word)))
}

const EXPERIENCE_ACTIONS = new Set([
  'det', 'dan', 'nhuom', 'nan', 'khau', 've', 'son', 'theu', 'tac', 'dieu', 'khien', 'lam', 'tao',
])

function actionTokens(item: any): Set<string> {
  return new Set([...nameTokens(item)].filter(token => EXPERIENCE_ACTIONS.has(token)))
}

function sameWorkshop(left: any, right: any): boolean {
  if (left.provider_id && left.provider_id === right.provider_id) return true
  const leftName = foldName(left.provider_name || '')
  const rightName = foldName(right.provider_name || '')
  return Boolean(leftName && rightName && leftName === rightName)
}

function experienceFormat(item: any): string {
  const name = foldName(item.experience_name || item.name || '')
  if (/^(xem|tham quan|nghe|quan sat|tim hieu|theo doi)\b/.test(name)) return 'observe'
  if (/\b(lam|dan|nan|ve|khau|tap|son|thuc hanh|tao)\b/.test(name)) return 'hands-on'
  return foldName(activityTypesOf(item)[0] ?? '')
}

function isNearDuplicate(candidate: any, existing: any[]): boolean {
  return existing.some(item => {
    if (candidate.experience_id === item.experience_id) return true
    if (!sameWorkshop(candidate, item) || experienceFormat(candidate) !== experienceFormat(item)) return false
    const candidateTokens = nameTokens(candidate)
    const existingTokens = nameTokens(item)
    if (candidateTokens.size === 0 || existingTokens.size === 0) return false
    const shared = [...candidateTokens].filter(token => existingTokens.has(token)).length
    const candidateActions = actionTokens(candidate)
    const existingActions = actionTokens(item)
    const sharedAction = [...candidateActions].some(action => existingActions.has(action))
    if (candidateActions.size > 0 && existingActions.size > 0 && !sharedAction) return false
    return shared >= 2 || sharedAction
  })
}

function opensLocationChoice(candidate: any, existing: any[]): boolean {
  return existing.every(item =>
    (candidate.provider_id && item.provider_id && candidate.provider_id !== item.provider_id)
    || (candidate.provider_name && item.provider_name && !sameWorkshop(candidate, item))
    || (candidate.village_id && item.village_id && candidate.village_id !== item.village_id),
  )
}

function opensFormatChoice(candidate: any, existing: any[]): boolean {
  const format = experienceFormat(candidate)
  return Boolean(format && existing.length > 0 && existing.every(item => experienceFormat(item) !== format))
}

function offersDifferentDuration(candidate: any, existing: any[]): boolean {
  const duration = Number(candidate.duration_minutes)
  return Number.isFinite(duration) && existing.every(item => Number(item.duration_minutes) !== duration)
}

function compareAdditionalCandidates(left: any, right: any, topMatches: any[]): number {
  const leftPriority = [
    Number(opensLocationChoice(left, topMatches)),
    Number(opensFormatChoice(left, topMatches)),
    Number(offersDifferentDuration(left, topMatches)),
  ]
  const rightPriority = [
    Number(opensLocationChoice(right, topMatches)),
    Number(opensFormatChoice(right, topMatches)),
    Number(offersDifferentDuration(right, topMatches)),
  ]
  for (let index = 0; index < leftPriority.length; index += 1) {
    if (leftPriority[index] !== rightPriority[index]) return rightPriority[index] - leftPriority[index]
  }
  return (Number(left.rank) || 0) - (Number(right.rank) || 0)
}

function topMatchesFor(profile: any, candidates: any[]): any[] {
  if (currentCrafts(profile).length > 0) return candidates.slice(0, 5)

  const remaining = [...candidates]
  const selected: any[] = []
  while (selected.length < 5 && remaining.length > 0) {
    const index = remaining.findIndex(candidate => {
      const craft = classifyCandidateCraft(candidate)
      return Boolean(craft) && !selected.some(item => classifyCandidateCraft(item) === craft)
    })
    selected.push(remaining.splice(index < 0 ? 0 : index, 1)[0])
  }
  return selected
}

function currentCrafts(profile: any): string[] {
  const attributes: unknown[] = Array.isArray(profile?.matching_attributes) ? profile.matching_attributes : []
  const crafts = attributes.flatMap(attribute => {
    if (!attribute || typeof attribute !== 'object') return []
    const record = attribute as Record<string, unknown>
    return record.type === 'craft_preference' && typeof record.value === 'string'
      ? [record.value.toLowerCase()]
      : []
  })
  return [...new Set(crafts)]
}

function requirementsFor(profile: any, crafts: string[]): Record<string, unknown> {
  const hard = profile?.hard_constraints ?? {}
  const date = hard.target_date_or_range ?? {}
  const origin = hard.origin ?? {}
  return {
    craft_preferences: crafts,
    group_size: hard.group_size ?? hard.min_group_size,
    budget_per_person: hard.max_budget_per_person ?? hard.budget_per_person,
    date: date.start_date ?? date.date ?? date.end_date,
    area: origin.origin_address ?? origin.address,
    experience_types: (profile?.matching_attributes ?? [])
      .filter((attribute: any) => attribute?.type === 'experience_type')
      .map((attribute: any) => attribute.value),
  }
}

const stringLines = (value: unknown): string[] => Array.isArray(value) ? value.filter((line): line is string => typeof line === 'string' && line.trim() !== '') : []

export function factsFor(item: any): Record<string, unknown> {
  const other = activityOther(item)
  const types = activityTypesOf(item)
  // H11 "Thông tin thêm": quoted "tên: nội dung" lines of the experience and of the workshop (prepared by loadExperiences).
  const experienceLines = stringLines(item.experience_extra_info), workshopLines = stringLines(item.workshop_extra_info)
  // H15 "Câu hỏi thường gặp": quoted lines of the owner's stored list (NULL adds nothing).
  const experienceFaqLines = stringLines(item.experience_faq), workshopFaqLines = stringLines(item.workshop_faq)
  return item.recommendation_facts ?? {
    experience_name: item.experience_name ?? item.name,
    craft: item.craft_display ?? item.craft_type,
    capacity: item.max_participants ?? item.max_capacity,
    price_per_person: item.price_per_person,
    distance_km: item.distance_km,
    duration_minutes: item.duration_minutes,
    schedule: item.availability?.text ?? item.schedule,
    highlights: item.highlights,
    ...(types.length ? { activity_types: types } : {}),
    ...(other ? { activity_other: other } : {}),
    ...(experienceLines.length ? { experience_extra_info: experienceLines } : {}),
    ...(workshopLines.length ? { workshop_extra_info: workshopLines } : {}),
    ...(experienceFaqLines.length ? { experience_faq: experienceFaqLines } : {}),
    ...(workshopFaqLines.length ? { workshop_faq: workshopFaqLines } : {}),
  }
}

function normalizedAmount(value: string, unit: string): number {
  const amount = Number(value.replace(/[.,]/g, ''))
  return /^(?:k|nghìn|ngàn)$/i.test(unit) ? amount * 1000 : amount
}

function hasUnsupportedNumbers(reason: string, item: any): boolean {
  const facts = factsFor(item)
  const distance = typeof facts.distance_km === 'number' ? facts.distance_km : undefined
  const distances = [...reason.matchAll(/(\d+(?:[.,]\d+)?)\s*km\b/giu)]
  if (distances.some(match => distance === undefined || Number(match[1].replace(',', '.')) !== distance)) return true

  const prices = new Set<number>()
  for (const value of [
    facts.price_per_person,
    (facts.group_price as Record<string, unknown> | undefined)?.total,
    (facts.group_price as Record<string, unknown> | undefined)?.old,
  ]) {
    if (typeof value === 'number' && Number.isFinite(value)) prices.add(value)
  }
  const money = [...reason.matchAll(/(\d[\d.,]*)\s*(₫|đồng|đ|vnd|nghìn|ngàn|k)(?![\p{L}])/giu)]
  return money.some(match => !prices.has(normalizedAmount(match[1], match[2])))
}

function acceptedReason(reason: string, item: any, crafts: string[], usedReasons: Set<string>): string {
  const text = reason.trim()
  if (!text || hasUnsupportedNumbers(text, item)) return ''
  if (detectAllCraftPreferences(text).some(preference => !crafts.includes(preference))) return ''
  const key = foldName(text)
  if (!key || usedReasons.has(key)) return ''
  usedReasons.add(key)
  return text
}

async function generateReasons(items: any[], profile: any): Promise<Map<string, string>> {
  const reasons = new Map<string, string>()
  if (items.length === 0 || !ConversationalAiService.isConfigured()) return reasons

  try {
    const crafts = currentCrafts(profile)
    const generated = await ConversationalAiService.generateRecommendationReasons({
      customer_requirements: requirementsFor(profile, crafts),
      experiences: items.map(item => ({ experience_id: item.experience_id, facts: factsFor(item) })),
    })
    const usedReasons = new Set<string>()
    for (const item of items) {
      const reason = generated[item.experience_id]
      if (reason) reasons.set(item.experience_id, acceptedReason(reason, item, crafts, usedReasons))
    }
  } catch (error) {
    if (!(error instanceof AiServiceUnavailableError)) throw error
    logger.warn('[AIT] could not generate grounded recommendation reasons; omitting them')
  }
  return reasons
}

export async function buildRecommendations(
  rankedCandidates: any[],
  profile?: any
): Promise<RecommendationOutput> {
  const shown = applyScoreThreshold(rankedCandidates)
  const topMatchesRaw = topMatchesFor(profile, shown)
  const topMatchIds = new Set(topMatchesRaw.map(item => item.experience_id))
  const selectedAdditional: any[] = []
  for (const candidate of shown
    .filter(candidate => !topMatchIds.has(candidate.experience_id))
    .sort((a, b) => compareAdditionalCandidates(a, b, topMatchesRaw))) {
    if (isNearDuplicate(candidate, [...topMatchesRaw, ...selectedAdditional])) continue
    selectedAdditional.push(candidate)
    if (selectedAdditional.length === 5) break
  }

  const reasons = await generateReasons([...topMatchesRaw, ...selectedAdditional], profile)
  const formatItem = (item: any, index: number, offset: number): RecommendationItem => ({
    experience_id: item.experience_id,
    provider_id: item.provider_id,
    experience_name: item.experience_name || item.name || `Experience ${item.experience_id}`,
    provider_name: item.provider_name,
    rank: item.rank || offset + index + 1,
    match_score: item.match_score ?? 85,
    explanation: reasons.get(item.experience_id) ?? '',
  })

  const top_matches = topMatchesRaw.map((item, idx) => formatItem(item, idx, 0))
  const additional_suggestions = selectedAdditional.map((item, idx) => formatItem(item, idx, 5))

  return {
    top_matches,
    additional_suggestions,
  }
}

/**
 * FR-012 relaxation (#23, #24). `candidates` are the candidates that pass every hard constraint except
 * the budget; ranked ones carry `match_score` and only those reaching the threshold count (#30).
 */
export async function buildRelaxationSuggestions(
  candidates: any[],
  criteria: any,
  options: { largest_group_size?: number } = {}
): Promise<RelaxationOutput> {
  const suggestions: RelaxationSuggestion[] = []
  const budget = criteria?.max_budget_per_person
  const prices = applyScoreThreshold(candidates || []).map(c => Number(c.price_per_person)).filter(price => Number.isFinite(price))
  const cheapest = prices.length > 0 ? Math.min(...prices) : undefined

  if (budget !== undefined && cheapest !== undefined && cheapest > budget) {
    suggestions.push({
      criterion: 'Budget',
      suggested_value: cheapest,
    })
  }

  suggestions.push({
    criterion: 'Distance',
    suggested_value: 'Expand radius by 15km to include outer craft villages',
  })

  suggestions.push({
    criterion: 'Dates',
    suggested_value: 'Consider flexible dates (+/- 2 days)',
  })

  const groupSize = criteria?.group_size
  const largest = options.largest_group_size
  let conversation_prompt =
    'Chưa có trải nghiệm nào đạt đủ tiêu chí trên 60/100. Bạn có thể nới ngân sách hoặc khoảng cách di chuyển, hoặc đổi số khách để xem thêm lựa chọn.'
  if (groupSize !== undefined && largest !== undefined && groupSize > largest) {
    conversation_prompt = `Chưa có trải nghiệm nào nhận đoàn ${groupSize} khách: đoàn lớn nhất một trải nghiệm phù hợp nhận được là ${largest} khách. Bạn có thể chia đoàn hoặc giảm số khách.`
  } else if (suggestions[0]?.criterion === 'Budget' && cheapest !== undefined) {
    conversation_prompt = `Chưa có trải nghiệm nào có giá trong ngân sách ${viNumber(budget)} ₫/khách. Giá thấp nhất đáp ứng các yêu cầu còn lại là ${viNumber(cheapest)} ₫/khách.`
  }

  return {
    relaxation_suggestions: suggestions,
    conversation_prompt,
  }
}
