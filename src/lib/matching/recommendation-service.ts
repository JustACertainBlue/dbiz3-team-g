import { AiServiceUnavailableError, ConversationalAiService } from '@/lib/ai/llm-service'
import { INTENT_NEEDS, PURPOSE_LABELS, type Audience, type ExperienceKind, type Purpose } from '@/lib/ait/intent-profile'
import { activityOther, activityTypesOf } from './activity-types'
import { matchesCraftPreferences } from '@/lib/matching/constraint-engine'
import { allocateCraftQuotas } from '@/lib/matching/craft-quota'
import { CATALOG_CRAFTS, classifyCandidateCraft } from '@/lib/matching/craft-taxonomy'
import { composeGroundedReason, unconfirmedSentence, validFactIds, type CriterionEntry } from './grounded-reasons'
import { logger } from '../log'
import { candidatePrice } from '@/lib/matching/effective-price'
import { craftLabelVi } from '@/lib/ai/turn-guards'

export interface RecommendationItem {
  experience_id: string
  provider_id?: string
  experience_name?: string
  provider_name?: string
  craft_label?: string
  craft_preference?: string
  rank: number
  match_score: number
  explanation: string
}

export interface RecommendationOutput {
  top_matches: RecommendationItem[]
  additional_suggestions: RecommendationItem[]
  /** Present when reasons were deferred: everything the reason writer needs, so it can run in a second request. */
  reason_job?: ReasonJob
}

/** Input of one reason-writing call (LLM #2). Facts only; no chat text. */
export interface ReasonJob {
  crafts: string[]
  /** Who the group is, for the "có thể hợp vì…" line when no fact confirms it (jade 22/12). */
  audience?: Audience
  requirements: Record<string, unknown>
  criteria: CriterionEntry[]
  experiences: Array<{ experience_id: string; facts: Record<string, unknown> }>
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

/** Share of the additional suggestions that may repeat the current craft; the rest must come from other crafts. */
const MAX_ADDITIONAL = 5
const MAX_SAME_CRAFT_ADDITIONAL = 2
const MIN_OTHER_CRAFT_ADDITIONAL = 3

/**
 * Other-craft suggestions: crafts the Agency mentioned recently come first (most recent first), then the
 * remaining crafts in ranking order; one experience per craft per round so the list stays varied.
 */
function seededOrder(seed: string, value: string): number {
  let hash = 2166136261
  for (const char of `${seed}:${value}`) {
    hash ^= char.charCodeAt(0)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function pickOtherCraftSuggestions(pool: any[], used: any[], recentCrafts: string[], count: number, seed?: string): any[] {
  const byCraft = new Map<string, any[]>()
  for (const candidate of pool) {
    if (isNearDuplicate(candidate, used)) continue
    const craft = classifyCandidateCraft(candidate) ?? `other:${candidate.craft_type ?? ''}`
    byCraft.set(craft, [...(byCraft.get(craft) ?? []), candidate])
  }
  if (seed) {
    for (const [craft, candidates] of byCraft) {
      byCraft.set(craft, candidates.sort((a, b) =>
        seededOrder(seed, a.experience_id) - seededOrder(seed, b.experience_id),
      ))
    }
  }
  const recentOrder = (craft: string) => {
    const index = recentCrafts.indexOf(craft)
    return index < 0 ? Number.MAX_SAFE_INTEGER : index
  }
  const crafts = [...byCraft.keys()].sort((a, b) => {
    if (seed) return seededOrder(seed, a) - seededOrder(seed, b)
    const byRecent = recentOrder(a) - recentOrder(b)
    if (byRecent !== 0) return byRecent
    return (Number(byCraft.get(a)![0].rank) || 0) - (Number(byCraft.get(b)![0].rank) || 0)
  })
  const picked: any[] = []
  while (picked.length < count) {
    let addedInRound = false
    for (const craft of crafts) {
      const next = byCraft.get(craft)!.find(candidate => !isNearDuplicate(candidate, [...used, ...picked]))
      if (!next) continue
      picked.push(next)
      addedInRound = true
      if (picked.length === count) break
    }
    if (!addedInRound) break
  }
  return picked
}

function topMatchesFor(profile: any, candidates: any[]): any[] {
  const crafts = currentCrafts(profile)
  if (profile?.ranking_preferences?.nearest === true) return candidates.slice(0, 5)
  if (crafts.length > 0) {
    const quotas = allocateCraftQuotas(crafts.length)
    return crafts.flatMap((craft, index) =>
      candidates
        .filter(candidate => matchesCraftPreferences(candidate, [craft]))
        .slice(0, quotas[index]),
    )
  }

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
    // Named for what it is: as "area" the writer took the pickup for the place of the workshops (jade 1/1/2027).
    pickup_point: origin.origin_address ?? origin.address,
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
    price_per_person: item.effective_price_per_person ?? item.price_per_person,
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
    facts.base_price_per_person,
    (facts.group_price as Record<string, unknown> | undefined)?.total,
    (facts.group_price as Record<string, unknown> | undefined)?.old,
  ]) {
    if (typeof value === 'number' && Number.isFinite(value)) prices.add(value)
  }
  const money = [...reason.matchAll(/(\d[\d.,]*)\s*(₫|đồng|đ|vnd|nghìn|ngàn|k)(?![\p{L}])/giu)]
  return money.some(match => !prices.has(normalizedAmount(match[1], match[2])))
}

const REASON_CRAFT_TOKENS: Array<{ preference: string; tokens: string[] }> = [
  { preference: 'pottery', tokens: ['làm gốm', 'gốm'] },
  { preference: 'silk', tokens: ['dệt lụa', 'lụa'] },
  { preference: 'embroidery', tokens: ['thêu tay', 'thêu'] },
  { preference: 'bamboo', tokens: ['mây tre'] },
  { preference: 'conical hat', tokens: ['nón lá'] },
  { preference: 'water puppetry', tokens: ['rối nước'] },
  { preference: 'painting', tokens: ['sơn mài'] },
  { preference: 'woodcarving', tokens: ['chạm gỗ', 'tạc tượng'] },
  { preference: 'metalwork', tokens: ['đúc đồng'] },
  { preference: 'food', tokens: ['ẩm thực'] },
]

function mentionedCatalogCrafts(reason: string): string[] {
  const lower = reason.toLowerCase()
  return REASON_CRAFT_TOKENS
    .filter(c => c.tokens.some(t => lower.includes(t)) || lower.includes(c.preference))
    .map(c => c.preference)
}

function acceptedReason(reason: string, item: any, crafts: string[], usedReasons: Set<string>): string {
  const text = reason.trim()
  if (!text || hasUnsupportedNumbers(text, item)) return ''
  if (crafts.length > 0 && mentionedCatalogCrafts(text).some(preference => !crafts.includes(preference))) return ''
  const key = foldName(text)
  if (!key || usedReasons.has(key)) return ''
  usedReasons.add(key)
  return text
}

/** Who the trip is for and why (from the conversation), so the reasons answer the original ask. */
export interface ReasonIntent {
  audience?: Audience
  purpose?: Purpose
  experience_kinds?: ExperienceKind[]
  /** The group's soft wishes from the conversation (v2 step 4): the reasons answer them first (TC-UI-19, TC-UI-23). */
  wishes?: { kinds?: string[]; take_home?: boolean; storytelling?: boolean; photo?: boolean; max_minutes?: number; culture?: boolean }
}

const WISH_LABELS_VI: Record<string, string> = { hands_on: 'khách tự tay làm', sightseeing: 'tham quan xưởng', combo: 'vừa tham quan vừa làm', show: 'xem biểu diễn' }

/** The group's wishes, in words for the writer (never a filter). */
function wishLines(wishes: ReasonIntent['wishes']): string[] {
  if (!wishes) return []
  return [
    ...(wishes.kinds ?? []).map(kind => WISH_LABELS_VI[kind]).filter(Boolean),
    ...(wishes.take_home ? ['có sản phẩm mang về'] : []),
    ...(wishes.storytelling ? ['nghe nghệ nhân kể chuyện nghề'] : []),
    ...(wishes.photo ? ['có không gian để chụp ảnh'] : []),
    ...(wishes.culture ? ['thiên về văn hoá làng nghề'] : []),
    ...(wishes.max_minutes ? [`thời lượng khoảng ${wishes.max_minutes} phút trở xuống`] : []),
  ]
}

const CATEGORY_KIND: Record<string, string> = { 'Workshop/Hands-on': 'hands_on', Sightseeing: 'sightseeing', Combo: 'combo', 'Cultural Show': 'show' }

/** What this experience offers for each wish, from its own facts only (category, description, highlights, duration). */
function wishParts(item: any, wishes: ReasonIntent['wishes']): string[] {
  if (!wishes) return []
  const kinds = activityTypesOf(item).map(type => CATEGORY_KIND[type]).filter(Boolean)
  const text = [item.description, item.name, item.experience_name, ...(Array.isArray(item.highlights) ? item.highlights : []), ...(Array.isArray(item.recommendation_facts?.highlights) ? item.recommendation_facts.highlights : [])]
    .filter((value): value is string => typeof value === 'string').join(' ').toLowerCase()
  const parts: string[] = []
  const wanted = (wishes.kinds ?? []).find(kind => kinds.includes(kind))
  if (wanted) parts.push(WISH_LABELS_VI[wanted])
  if (wishes.photo && kinds.some(kind => kind === 'sightseeing' || kind === 'combo')) parts.push('có phần tham quan không gian xưởng, hợp với ý muốn chụp ảnh của đoàn')
  if (wishes.take_home && text.includes('mang về')) parts.push('có sản phẩm mang về')
  if (wishes.storytelling && /kể|câu chuyện/.test(text)) parts.push('có phần nghe nghệ nhân kể')
  const minutes = Number(item.duration_minutes)
  if (wishes.max_minutes && Number.isFinite(minutes) && minutes > 0 && minutes <= wishes.max_minutes) parts.push(`chỉ ${minutes} phút`)
  return parts
}

const WISH_CRITERIA: Array<[keyof NonNullable<ReasonIntent['wishes']>, string]> = [
  ['photo', 'có không gian để chụp ảnh'],
  ['take_home', 'có sản phẩm mang về'],
  ['storytelling', 'nghe nghệ nhân kể chuyện nghề'],
]

function wishCriteria(wishes: ReasonIntent['wishes']): CriterionEntry[] {
  if (!wishes) return []
  return WISH_CRITERIA.filter(([key]) => wishes[key] === true).map(([key, label]) => ({ id: `wish_${key}`, label }))
}

export function prepareReasonJob(items: any[], profile: any, intent: ReasonIntent = {}): ReasonJob {
  const crafts = currentCrafts(profile)
  const audience = intent.audience && intent.audience !== 'general' ? INTENT_NEEDS[intent.audience] : undefined
  const purpose = intent.purpose ? PURPOSE_LABELS[intent.purpose] : undefined
  const requirements: Record<string, unknown> = {
    ...requirementsFor(profile, crafts),
    ...(audience ? { audience: audience.label_vi, worth_mentioning_for_audience: audience.mention } : {}),
    ...(purpose ? { purpose: purpose.vi } : {}),
    ...(intent.experience_kinds?.length ? { wanted_activity: intent.experience_kinds.map(kind => KIND_LABELS_VI[kind]) } : {}),
    ...(wishLines(intent.wishes).length ? { group_wishes: wishLines(intent.wishes) } : {}),
  }
  const criteria: CriterionEntry[] = [
    ...(typeof requirements.group_size === 'number' ? [{ id: 'group_size', label: `số khách ${requirements.group_size}` }] : []),
    ...(typeof requirements.budget_per_person === 'number' ? [{ id: 'budget', label: `ngân sách tối đa ${requirements.budget_per_person.toLocaleString('vi-VN')}` }] : []),
    ...(audience ? [{ id: 'audience', label: `phù hợp ${audience.label_vi}` }] : []),
    // Each wish is a criterion the reason must answer, or the card says it is not confirmed (AI-22).
    ...wishCriteria(intent.wishes),
  ]
  return {
    crafts,
    ...(audience && intent.audience ? { audience: intent.audience } : {}),
    requirements,
    criteria,
    experiences: items.map(item => ({ experience_id: item.experience_id, facts: factsFor(item) })),
  }
}

/**
 * The reason shown at once, without a model: it ties the card to what the customer asked (craft, budget, group size,
 * audience), using only this experience's facts. Shown only while no model reason is on the card.
 */
export function requirementReason(item: any, profile: any, intent: ReasonIntent = {}): string {
  const crafts = currentCrafts(profile)
  const req = requirementsFor(profile, crafts)
  const parts: string[] = []
  const craft = classifyCandidateCraft(item)?.toLowerCase()
  const matched = craft && crafts.includes(craft) ? craft : crafts.find(wanted => matchesCraftPreferences(item, [wanted]))
  if (matched) parts.push(`Đúng nghề ${craftLabelVi(matched).toLowerCase()} bạn tìm`)
  parts.push(...wishParts(item, intent.wishes))
  const price = candidatePrice(item)
  const budget = typeof req.budget_per_person === 'number' ? req.budget_per_person : undefined
  if (budget !== undefined && Number.isFinite(price) && price <= budget) {
    parts.push(`giá ${Math.ceil(price).toLocaleString('vi-VN')} ₫/người, trong ngân sách ${budget.toLocaleString('vi-VN')} ₫`)
  }
  const capacity = Number(item.max_participants ?? item.max_capacity)
  const group = typeof req.group_size === 'number' ? req.group_size : undefined
  // The head count only when it says something (TC-UI-23: the same "nhận tối đa" line on every card reads like a form):
  // a group of 15 or more, or nothing else to say yet.
  if (group !== undefined && Number.isFinite(capacity) && capacity >= group && (group >= 15 || parts.length === 0)) {
    parts.push(`đủ cho đoàn ${group} người (tối đa ${capacity} khách)`)
  }
  const minutes = Number(item.duration_minutes)
  const audience = intent.audience && intent.audience !== 'general' ? INTENT_NEEDS[intent.audience] : undefined
  if (audience && audience.mention.includes('duration') && Number.isFinite(minutes) && minutes > 0 && minutes <= 150) {
    parts.push(`thời lượng ${minutes} phút, vừa sức ${audience.label_vi}`)
  }
  if (parts.length === 0) return ''
  const sentence = parts.join('; ')
  return `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.`
}

const KIND_LABELS_VI: Record<ExperienceKind, string> = { hands_on: 'khách tự tay làm', tour_only: 'tham quan, xem nghệ nhân làm', tasting: 'thưởng thức ẩm thực' }

/** One model reason, kept only when grounded in that experience's facts and checked ('' otherwise). Used by the whole
 * answer and by the streamed one (one experience at a time). */
export function reasonFromRaw(job: ReasonJob, experienceId: string, raw: Parameters<typeof composeGroundedReason>[0], usedReasons: Set<string>): string {
  const experience = job.experiences.find(item => item.experience_id === experienceId)
  if (!experience) return ''
  const item = { experience_id: experience.experience_id, recommendation_facts: experience.facts }
  const composed = composeGroundedReason(raw, validFactIds(experience.experience_id, experience.facts), job.criteria)
  if (composed.claims.length === 0) return ''
  // jade 22/12: who the group is ("phù hợp khách lớn tuổi") has no field to confirm it, so instead of "Chưa xác nhận
  // được" on every card the reason says what the activity's own data suggests, as a guess, and what to ask the workshop.
  const audienceLabel = job.criteria.find(criterion => criterion.id === 'audience')?.label
  const guess = audienceLabel && composed.unconfirmed.includes(audienceLabel) ? audienceGuess(job.audience, experience.facts) : ''
  let unconfirmed = guess ? composed.unconfirmed.filter(label => label !== audienceLabel) : composed.unconfirmed
  // The same for wishes (jade 22/12, "12 người muốn chỗ để chụp ảnh"): a guess from the activity's kind when it says something.
  const wishGuesses: string[] = []
  for (const criterion of job.criteria) {
    if (!criterion.id.startsWith('wish_') || !unconfirmed.includes(criterion.label)) continue
    const line = wishGuess(criterion.id.slice(5), experience.facts)
    if (!line) continue
    wishGuesses.push(line)
    unconfirmed = unconfirmed.filter(label => label !== criterion.label)
  }
  const sentence = [composed.claims.join(' '), guess, ...wishGuesses, unconfirmedSentence(unconfirmed)].filter(Boolean).join(' ')
  return sentence ? acceptedReason(sentence, item, job.crafts, usedReasons) : ''
}

const ASK_WORKSHOP: Partial<Record<Audience, string>> = {
  seniors: 'chỗ ngồi nghỉ và lối đi trong xưởng',
  families_with_kids: 'độ tuổi phù hợp của bé',
  primary_students: 'độ tuổi phù hợp và số người hướng dẫn',
  secondary_students: 'cách chia nhóm cho học sinh',
  foreign_tourists: 'ngôn ngữ hướng dẫn',
  corporate: 'cách chia nhóm cho đoàn',
}

/**
 * "Có thể hợp với khách lớn tuổi vì khách làm tại chỗ, ít phải đi lại, thời lượng 60 phút; nên hỏi xưởng về chỗ ngồi
 * nghỉ và lối đi trong xưởng." Inferred only from the activity's kind and duration; '' when they say nothing.
 */
export function audienceGuess(audience: Audience | undefined, facts: Record<string, unknown>): string {
  if (!audience || audience === 'general') return ''
  const label = INTENT_NEEDS[audience].label_vi
  const kinds = (Array.isArray(facts.activity_types) ? facts.activity_types : []).map(value => String(value))
  const minutes = Number(facts.duration_minutes)
  const seniors = audience === 'seniors'
  const why: string[] = []
  if (kinds.includes('Workshop/Hands-on')) why.push(seniors ? 'khách làm tại chỗ, ít phải đi lại' : 'khách được tự tay làm')
  else if (kinds.includes('Cultural Show')) why.push('chủ yếu là xem nghệ nhân biểu diễn')
  else if (kinds.includes('Combo')) why.push('có cả phần xem và phần tự tay làm')
  else if (kinds.includes('Sightseeing')) why.push(seniors ? 'là chuyến tham quan có đi lại trong xưởng, hợp nếu đoàn đi lại được' : 'là chuyến tham quan xem nghệ nhân làm')
  if (Number.isFinite(minutes) && minutes > 0 && minutes <= 90) why.push(`thời lượng ngắn (${minutes} phút)`)
  if (!why.length) return ''
  const ask = ASK_WORKSHOP[audience]
  return `Có thể hợp với ${label} vì ${why.join(', ')}${ask ? `; nên hỏi xưởng về ${ask}` : ''}.`
}

const WISH_GUESS: Record<string, { says: string; ask: string; why: Record<string, string> }> = {
  photo: {
    says: 'Có thể có góc chụp ảnh',
    ask: 'chỗ nào trong xưởng được chụp ảnh',
    why: { Sightseeing: 'đoàn đi tham quan không gian xưởng', Combo: 'có phần tham quan xưởng', 'Cultural Show': 'có phần xem nghệ nhân biểu diễn', 'Workshop/Hands-on': 'khách chụp lại được lúc tự tay làm' },
  },
  take_home: {
    says: 'Có thể có sản phẩm mang về',
    ask: 'khách có được mang sản phẩm về không',
    why: { 'Workshop/Hands-on': 'khách tự tay làm ra sản phẩm', Combo: 'có phần tự tay làm' },
  },
  storytelling: {
    says: 'Có thể được nghe kể chuyện nghề',
    ask: 'nghệ nhân có kể chuyện nghề không',
    why: { 'Cultural Show': 'có nghệ nhân biểu diễn', Sightseeing: 'đoàn xem nghệ nhân làm tại xưởng', Combo: 'có phần xem nghệ nhân làm' },
  },
}

/** "Có thể có góc chụp ảnh vì đoàn đi tham quan không gian xưởng; nên hỏi xưởng chỗ nào trong xưởng được chụp ảnh." */
export function wishGuess(wish: string, facts: Record<string, unknown>): string {
  const entry = WISH_GUESS[wish]
  if (!entry) return ''
  const kinds = (Array.isArray(facts.activity_types) ? facts.activity_types : []).map(value => String(value))
  const why = kinds.map(kind => entry.why[kind]).find(Boolean)
  return why ? `${entry.says} vì ${why}; nên hỏi xưởng ${entry.ask}.` : ''
}

/** Runs LLM #2 for a prepared job and keeps only grounded, checked sentences. An unavailable model gives no reasons. */
export async function runReasonJob(job: ReasonJob): Promise<Map<string, string>> {
  const reasons = new Map<string, string>()
  if (job.experiences.length === 0 || !ConversationalAiService.isConfigured()) return reasons

  try {
    const generated = await ConversationalAiService.generateRecommendationReasons({
      customer_requirements: job.requirements,
      criteria: job.criteria,
      experiences: job.experiences,
    })
    const usedReasons = new Set<string>()
    for (const experience of job.experiences) {
      const raw = generated[experience.experience_id]
      if (!raw) continue
      const text = reasonFromRaw(job, experience.experience_id, raw, usedReasons)
      if (text) reasons.set(experience.experience_id, text)
    }
  } catch (error) {
    if (!(error instanceof AiServiceUnavailableError)) throw error
    logger.warn('[AIT] could not generate grounded recommendation reasons; omitting them')
  }
  return reasons
}

async function generateReasons(items: any[], profile: any, intent?: ReasonIntent): Promise<Map<string, string>> {
  if (items.length === 0 || !ConversationalAiService.isConfigured()) return new Map()
  return runReasonJob(prepareReasonJob(items, profile, intent))
}

export interface RecommendationOptions {
  /** Ranked candidates that pass every constraint except the craft filter, for the other-craft suggestions. */
  otherCraftPool?: any[]
  /** Crafts the Agency mentioned earlier in the conversation, most recent first (not the current craft). */
  recentCrafts?: string[]
  /** Stable per-session-turn seed for choosing other-craft suggestions. */
  suggestionSeed?: string
  /** Return the cards without reasons plus a reason_job, so the page can show cards first and fetch reasons after. */
  deferReasons?: boolean
  /** Audience / purpose / activity kind from the conversation, for the reasons. */
  intent?: ReasonIntent
}

export async function buildRecommendations(
  rankedCandidates: any[],
  profile?: any,
  options: RecommendationOptions = {},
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

  // With a craft filter, "Gợi ý thêm" holds at most 2 more experiences of that craft and at least 3 of other
  // crafts, preferring crafts the Agency mentioned recently. Without a craft filter nothing changes.
  let additionalFinal = selectedAdditional
  let sameCraftAdditional = selectedAdditional
  if (currentCrafts(profile).length > 0 && options.otherCraftPool) {
    sameCraftAdditional = selectedAdditional.slice(0, MAX_SAME_CRAFT_ADDITIONAL)
    const otherCount = Math.max(MIN_OTHER_CRAFT_ADDITIONAL, MAX_ADDITIONAL - sameCraftAdditional.length)
    const others = pickOtherCraftSuggestions(
      options.otherCraftPool,
      [...topMatchesRaw, ...sameCraftAdditional],
      options.recentCrafts ?? [],
      otherCount,
      options.suggestionSeed,
    )
    additionalFinal = [...sameCraftAdditional, ...others]
  }

  const reasonItems = [...topMatchesRaw, ...sameCraftAdditional]
  const reasonJob = options.deferReasons ? prepareReasonJob(reasonItems, profile, options.intent) : undefined
  const reasons = options.deferReasons ? new Map<string, string>() : await generateReasons(reasonItems, profile, options.intent)
  const formatItem = (item: any, index: number, offset: number): RecommendationItem => ({
    experience_id: item.experience_id,
    provider_id: item.provider_id,
    experience_name: item.experience_name || item.name || `Experience ${item.experience_id}`,
    provider_name: item.provider_name,
    craft_preference: classifyCandidateCraft(item),
    rank: item.rank || offset + index + 1,
    match_score: item.match_score ?? 85,
    explanation: reasons.get(item.experience_id) ?? '',
  })

  const top_matches = topMatchesRaw.map((item, idx) => formatItem(item, idx, 0))
  const additional_suggestions = additionalFinal.map((item, idx) => formatItem(item, idx, 5))

  return {
    top_matches,
    additional_suggestions,
    ...(reasonJob && reasonJob.experiences.length > 0 ? { reason_job: reasonJob } : {}),
  }
}

/**
 * FR-012 relaxation (#23, #24). `candidates` are the candidates that pass every hard constraint except
 * the budget; ranked ones carry `match_score` and only those reaching the threshold count (#30).
 */
export async function buildRelaxationSuggestions(
  candidates: any[],
  criteria: any,
  options: { largest_group_size?: number; language?: 'English' | 'Vietnamese' } = {}
): Promise<RelaxationOutput> {
  const suggestions: RelaxationSuggestion[] = []
  const budget = criteria?.max_budget_per_person
  const prices = applyScoreThreshold(candidates || []).map(c => Math.ceil(candidatePrice(c))).filter(price => Number.isFinite(price))
  const cheapest = prices.length > 0 ? Math.min(...prices) : undefined

  if (budget !== undefined && cheapest !== undefined && cheapest > budget) {
    suggestions.push({
      criterion: 'Budget',
      suggested_value: cheapest,
    })
  }

  const groupSize = criteria?.group_size
  const largest = options.largest_group_size
  // Only criteria the Agency set can be loosened, and none when the group size is what blocks (#23, #24, TC-UI-20).
  const capacityBlocks = groupSize !== undefined && largest !== undefined && groupSize > largest
  const hasOrigin = Boolean(criteria?.origin?.origin_address || criteria?.origin_or_route?.origin_address || criteria?.origin?.lat !== undefined)
  const hasDate = Boolean(criteria?.target_date_or_range?.start_date)
  if (!capacityBlocks && hasOrigin) {
    suggestions.push({
      criterion: 'Distance',
      suggested_value: 'Expand radius by 15km to include outer craft villages',
    })
  }
  if (!capacityBlocks && hasDate) {
    suggestions.push({
      criterion: 'Dates',
      suggested_value: 'Consider flexible dates (+/- 2 days)',
    })
  }
  const en = options.language === 'English'
  let conversation_prompt = en
    ? 'No verified workshop fits all of these requirements yet. You can loosen the budget, the date or the travel distance, or change the group size to see more options.'
    : 'Chưa có xưởng nào đáp ứng đủ các yêu cầu này. Bạn có thể nới ngân sách, đổi ngày, mở rộng khoảng cách hoặc đổi số khách để xem thêm lựa chọn.'
  if (groupSize !== undefined && largest !== undefined && groupSize > largest) {
    conversation_prompt = en
      ? `No experience takes a group of ${groupSize}: the largest group a matching experience accepts is ${largest}. You can split the group or reduce the number of guests.`
      : `Chưa có trải nghiệm nào nhận đoàn ${groupSize} khách: đoàn lớn nhất một trải nghiệm phù hợp nhận được là ${largest} khách. Bạn có thể chia đoàn hoặc giảm số khách.`
  } else if (suggestions[0]?.criterion === 'Budget' && cheapest !== undefined) {
    conversation_prompt = en
      ? `No experience is priced within the budget of ${budget.toLocaleString('en-US')} VND/guest. The lowest price that meets your other requirements is ${cheapest.toLocaleString('en-US')} VND/guest.`
      : `Chưa có trải nghiệm nào có giá trong ngân sách ${viNumber(budget)} ₫/khách. Giá thấp nhất đáp ứng các yêu cầu còn lại là ${viNumber(cheapest)} ₫/khách.`
  }

  return {
    relaxation_suggestions: suggestions,
    conversation_prompt,
  }
}
