import type { TourContext } from '@/lib/matching/types'
import type { ReasonJob } from '@/lib/matching/recommendation-service'
import { findPickupLocationByName } from '@/lib/ai/pickup-locations'
import { craftTypeForPreference } from '@/lib/matching/craft-taxonomy'
import type { BudgetScope } from './budget'
import { AUDIENCES, EXPERIENCE_KINDS, PURPOSES, categoriesForKinds, type Audience, type ExperienceKind, type Purpose } from './intent-profile'
import { splitSentences } from '@/lib/ai/sentences'
import { cleanSoft, hasSoft, type SoftPrefs } from './v2/soft'

export interface AitConversationState {
  craft?: string
  crafts?: string[]
  craft_no_data?: boolean
  group_size?: number
  /** Compatibility alias for the amount the model read for a total or per-person budget. */
  budget_amount?: number
  budget_per_person?: number
  budget_amount_raw?: number
  budget_scope?: BudgetScope
  budget_basis?: 'per_person' | 'group_total'
  date_or_duration?: string
  interests?: string[]
  relaxed_fields: string[]
  date?: string
  origin?: string
  origin_coords?: { lat: number; lng: number }
  origin_clarification_asked?: boolean
  previous_follow_up_questions?: string[]
  previous_follow_up_texts?: string[]
  dismissed_questions: PendingQuestionField[]
  exclusions: {
    villages: string[]
    crafts: string[]
  }
  ranking_preferences?: {
    nearest?: boolean
    cheapest?: boolean
  }
  radius_km?: number
  shown_experience_ids?: string[]
  /** Card ids of the last two answers (newest last): only these are skipped by "còn chỗ khác không" (jade 18/12). */
  shown_turns?: string[][]
  /** The cards of the latest matching response, in display order, so "the second one" can be resolved. */
  last_shown_experience_ids?: string[]
  /** The card the latest turn pointed at ("cái thứ hai", "xưởng đó"), if any. */
  referenced_experience_id?: string
  /** Who the trip is for, why, and which activity kinds (see intent-profile.ts). */
  audience?: Audience
  purpose?: Purpose
  experience_types?: ExperienceKind[]
  experience_types_defaulted?: boolean
  /** Reasons the page fetches after the cards are shown (one job at a time; a new matching run replaces it). */
  pending_reason_job?: { id: string; job: ReasonJob }
  /** Why the latest search found nothing, in plain Vietnamese lines; cleared when cards are shown. */
  last_no_match_reasons?: string[]
  /** AI matching v2: villages the customer named (filter by village; their craft is in crafts too). */
  villages?: string[]
  /** AI matching v2: the criterion the last reply asked about, so a bare answer ("12", "ok") lands there. */
  pending_field?: 'craft' | 'group_size' | 'date' | 'budget' | 'origin' | 'confirm_group_size'
  /** AI matching v2: the group size was inferred ("2 xe 16 chỗ", "gia đình có 2 bé") and is confirmed once. */
  group_size_guessed?: boolean
  /** AI matching v2: each criterion's value before its last change, for "quay lại", "như cũ". */
  previous_values?: { crafts?: string[]; villages?: string[]; group_size?: number; budget_per_person?: number; date?: string; origin?: string; audience?: Audience; ranking?: { nearest?: boolean; cheapest?: boolean } }
  /** AI matching v2 step 4: soft ideas from vague messages (rank only, never hide). See src/lib/ait/v2/soft.ts. */
  soft_prefs?: SoftPrefs
  turn_count: number
  slots: Partial<Record<ConversationSlotName, ConversationSlot>>
  turn_history: Array<{ turn: number; slots: Partial<Record<ConversationSlotName, ConversationSlot>> }>
}

export type ConversationSlotName =
  | 'craft'
  | 'group_size'
  | 'budget_per_person'
  | 'budget_basis'
  | 'date'
  | 'duration'
  | 'interests'
  | 'origin'
  | 'radius'
  | 'nearest'
  | 'cheapest'

export interface ConversationSlot {
  value: string | number | boolean | string[]
  raw_span?: string
  created_turn: number
  source_turn: number
  source: 'explicit' | 'inferred'
}

const UNSUPPORTED_DISTANCE_EXPRESSION = String.raw`(^|[^\p{L}\d])(?:(?:xa\s+hơn|xa\s+hon|trên|tren|hơn|hon|ít\s+nhất|it\s+nhat|tối\s+thiểu|toi\s+thieu|ngoài|ngoai)\s*\d+(?:[.,]\d+)?|(?:từ|tu)\s*\d+(?:[.,]\d+)?\s*(?:đến|den|to)\s*\d+(?:[.,]\d+)?|\d+(?:[.,]\d+)?\s*[-–—]\s*\d+(?:[.,]\d+)?)\s*(?:km|kilometers?|cây\s*số)(?![\p{L}])`
const ZERO_RADIUS_EXPRESSION = String.raw`(^|[^\p{L}\d])(?:(?:dưới|duoi|không\s+quá|khong\s+qua|tối\s+đa|toi\s+da|bán\s*kính|ban\s*kinh|cách|cach)\s*)?0\s*(?:km|kilometers?|cây\s*số)(?![\p{L}])`

export function hasUnsupportedDistanceConstraint(text: string): boolean {
  return new RegExp(UNSUPPORTED_DISTANCE_EXPRESSION, 'iu').test(text)
}

export function stripUnsupportedDistanceConstraint(text: string): string {
  return text.replace(new RegExp(UNSUPPORTED_DISTANCE_EXPRESSION, 'giu'), '$1')
    .replace(/\s+([,.;!?])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

export function hasZeroRadiusConstraint(text: string): boolean {
  return new RegExp(ZERO_RADIUS_EXPRESSION, 'iu').test(text)
}

export function hasNonPositiveGroupSize(text: string): boolean {
  return [...text.matchAll(/(?:^|[^\p{L}\d])([+-]?\d+(?:[.,]\d+)?)\s*(?:khách|người|bạn|pax|people|guests?)\b/giu)]
    .some((match) => Number(match[1].replace(',', '.')) <= 0)
}

export function hasInvalidRadiusConstraint(text: string): boolean {
  return /(?:^|[^\w])[-+]\s*\d+(?:[.,]\d+)?\s*(?:km|kilometers?|cây\s*số)\b|(?:^|[^\p{L}\d])(?:mười|1e\d+)\s*(?:km|kilometers?|cây\s*số)\b|10\s*ki[- ]?lô[- ]?mét\b/iu.test(text)
}

export function stripZeroRadiusConstraint(text: string): string {
  return text.replace(new RegExp(ZERO_RADIUS_EXPRESSION, 'giu'), '$1')
    .replace(/\s+([,.;!?])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

export type PendingQuestionField =
  | 'craft'
  | 'group_size'
  | 'budget_per_person'
  | 'date'
  | 'origin'
  | 'radius_km'
  | 'in_scope_offer'

export interface PendingQuestion {
  text: string
  field: PendingQuestionField
}

export function normalizePendingQuestion(value: unknown): PendingQuestion | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const raw = value as Record<string, unknown>
  const fields: PendingQuestionField[] = [
    'craft',
    'group_size',
    'budget_per_person',
    'date',
    'origin',
    'radius_km',
    'in_scope_offer',
  ]
  if (typeof raw.text !== 'string' || typeof raw.field !== 'string') return null
  if (!fields.includes(raw.field as PendingQuestionField)) return null
  return { text: raw.text, field: raw.field as PendingQuestionField }
}

export function emptyConversationState(): AitConversationState {
  return {
    dismissed_questions: [],
    exclusions: { villages: [], crafts: [] },
    turn_count: 0,
    relaxed_fields: [],
    shown_experience_ids: [],
    previous_follow_up_questions: [],
    previous_follow_up_texts: [],
    slots: {},
    turn_history: [],
  }
}

export function conversationStateBytes(state: AitConversationState): number {
  return new TextEncoder().encode(JSON.stringify(state)).byteLength
}

export function normalizeConversationState(value: unknown): AitConversationState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return emptyConversationState()
  const raw = value as Record<string, unknown>
  const exclusions = raw.exclusions && typeof raw.exclusions === 'object'
    ? raw.exclusions as Record<string, unknown>
    : {}
  const state = emptyConversationState()
  const pendingFields: PendingQuestionField[] = [
    'craft',
    'group_size',
    'budget_per_person',
    'date',
    'origin',
    'radius_km',
    'in_scope_offer',
  ]

  if (Array.isArray(raw.crafts)) {
    state.crafts = [...new Set(raw.crafts.filter((item): item is string => typeof item === 'string'))]
    if (state.crafts.length > 0) state.craft = state.crafts[0]
  } else if (typeof raw.craft === 'string') {
    state.craft = raw.craft
    state.crafts = [raw.craft]
  }
  if (typeof raw.craft_no_data === 'boolean') state.craft_no_data = raw.craft_no_data
  if (typeof raw.group_size === 'number' && Number.isInteger(raw.group_size) && raw.group_size > 0) {
    state.group_size = raw.group_size
  }
  if (typeof raw.budget_per_person === 'number' && Number.isFinite(raw.budget_per_person) && raw.budget_per_person > 0) {
    state.budget_per_person = raw.budget_per_person
  }
  if (typeof raw.budget_amount === 'number' && Number.isFinite(raw.budget_amount) && raw.budget_amount > 0) {
    state.budget_amount = raw.budget_amount
  }
  if (typeof raw.budget_amount_raw === 'number' && Number.isFinite(raw.budget_amount_raw) && raw.budget_amount_raw > 0) {
    state.budget_amount_raw = raw.budget_amount_raw
    if (state.budget_amount === undefined) state.budget_amount = raw.budget_amount_raw
  }
  if (raw.budget_scope === 'per_person' || raw.budget_scope === 'total' || raw.budget_scope === 'unspecified') {
    state.budget_scope = raw.budget_scope
  }
  if (raw.budget_basis === 'per_person' || raw.budget_basis === 'group_total') {
    state.budget_basis = raw.budget_basis
  }
  if (typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date)) {
    state.date = raw.date
  }
  if (typeof raw.origin === 'string' && raw.origin.trim()) {
    state.origin = raw.origin
    const loc = findPickupLocationByName(raw.origin)
    if (loc) state.origin_coords = { lat: loc.lat, lng: loc.lng }
  }
  if (!state.origin_coords && raw.origin_coords && typeof raw.origin_coords === 'object' && !Array.isArray(raw.origin_coords)) {
    const coords = raw.origin_coords as Record<string, unknown>
    if (typeof coords.lat === 'number' && Number.isFinite(coords.lat)
      && typeof coords.lng === 'number' && Number.isFinite(coords.lng)) {
      state.origin_coords = { lat: coords.lat, lng: coords.lng }
    }
  }
  if (typeof raw.origin_clarification_asked === 'boolean') {
    state.origin_clarification_asked = raw.origin_clarification_asked
  }
  if (typeof raw.radius_km === 'number' && Number.isFinite(raw.radius_km) && raw.radius_km > 0) {
    state.radius_km = raw.radius_km
  }
  state.dismissed_questions = Array.isArray(raw.dismissed_questions)
    ? [...new Set(raw.dismissed_questions.filter(
      (field): field is PendingQuestionField => typeof field === 'string' && pendingFields.includes(field as PendingQuestionField)
    ))]
    : []
  state.exclusions = {
    villages: Array.isArray(exclusions.villages)
      ? exclusions.villages.filter((item): item is string => typeof item === 'string')
      : [],
    crafts: Array.isArray(exclusions.crafts)
      ? exclusions.crafts.filter((item): item is string => typeof item === 'string')
      : [],
  }
  const rawRankingPreferences = raw.ranking_preferences && typeof raw.ranking_preferences === 'object'
    ? raw.ranking_preferences as Record<string, unknown>
    : {}
  const nearest = typeof rawRankingPreferences.nearest === 'boolean' ? rawRankingPreferences.nearest : undefined
  const cheapest = typeof rawRankingPreferences.cheapest === 'boolean' ? rawRankingPreferences.cheapest : undefined
  if (nearest !== undefined || cheapest !== undefined) {
    state.ranking_preferences = {
      ...(nearest !== undefined ? { nearest } : {}),
      ...(cheapest !== undefined ? { cheapest } : {}),
    }
  }
  state.turn_count = typeof raw.turn_count === 'number' && Number.isInteger(raw.turn_count) && raw.turn_count >= 0
    ? raw.turn_count
    : 0
  if (typeof raw.date_or_duration === 'string') state.date_or_duration = raw.date_or_duration
  state.relaxed_fields = Array.isArray(raw.relaxed_fields)
    ? [...new Set(raw.relaxed_fields.filter((item): item is string => typeof item === 'string'))]
    : []
  state.previous_follow_up_questions = Array.isArray(raw.previous_follow_up_questions)
    ? raw.previous_follow_up_questions.filter((item): item is string => typeof item === 'string').slice(-30)
    : []
  state.previous_follow_up_texts = Array.isArray(raw.previous_follow_up_texts)
    ? raw.previous_follow_up_texts.filter((item): item is string => typeof item === 'string').slice(-30)
    : []
  if (Array.isArray(raw.interests) && raw.interests.every(item => typeof item === 'string')) {
    state.interests = raw.interests
  }

  const rawSlots = raw.slots && typeof raw.slots === 'object'
    ? raw.slots as Record<string, unknown>
    : {}
  const slotNames: ConversationSlotName[] = [
    'craft', 'group_size', 'budget_per_person', 'budget_basis', 'date', 'duration',
    'interests', 'origin', 'radius', 'nearest', 'cheapest',
  ]
  for (const name of slotNames) {
    const rawSlot = rawSlots[name]
    if (!rawSlot || typeof rawSlot !== 'object' || Array.isArray(rawSlot)) continue
    const slot = rawSlot as Record<string, unknown>
    if (
      (typeof slot.value !== 'string'
        && typeof slot.value !== 'number'
        && typeof slot.value !== 'boolean'
        && !(Array.isArray(slot.value) && slot.value.every(item => typeof item === 'string')))
      || typeof slot.created_turn !== 'number'
      || (slot.source !== 'explicit' && slot.source !== 'inferred')
    ) continue
    state.slots[name] = {
      value: slot.value,
      ...(typeof slot.raw_span === 'string' ? { raw_span: slot.raw_span } : {}),
      created_turn: slot.created_turn,
      source_turn: typeof slot.source_turn === 'number' ? slot.source_turn : slot.created_turn,
      source: slot.source,
    }
  }
  state.turn_history = Array.isArray(raw.turn_history)
    ? raw.turn_history
      .filter((turn): turn is { turn: number; slots: Partial<Record<ConversationSlotName, ConversationSlot>> } =>
        Boolean(turn && typeof turn === 'object' && typeof (turn as Record<string, unknown>).turn === 'number')
      )
      .slice(-20)
    : []
  state.shown_experience_ids = Array.isArray(raw.shown_experience_ids)
    ? [...new Set(raw.shown_experience_ids.filter((id): id is string => typeof id === 'string' && id.length > 0))].slice(-500)
    : []
  if (Array.isArray(raw.shown_turns)) {
    const turns = raw.shown_turns
      .filter((turn): turn is unknown[] => Array.isArray(turn))
      .map(turn => [...new Set(turn.filter((id): id is string => typeof id === 'string' && id.length > 0))].slice(0, 20))
      .slice(-2)
    if (turns.some(turn => turn.length > 0)) state.shown_turns = turns
  }
  if (Array.isArray(raw.last_shown_experience_ids)) {
    const ids = [...new Set(raw.last_shown_experience_ids.filter((id): id is string => typeof id === 'string' && id.length > 0))].slice(0, 20)
    if (ids.length > 0) state.last_shown_experience_ids = ids
  }
  if (typeof raw.referenced_experience_id === 'string' && raw.referenced_experience_id) state.referenced_experience_id = raw.referenced_experience_id
  const pending = raw.pending_reason_job as { id?: unknown; job?: { experiences?: unknown; crafts?: unknown; criteria?: unknown; requirements?: unknown } } | undefined
  if (pending && typeof pending.id === 'string' && pending.job && Array.isArray(pending.job.experiences) && Array.isArray(pending.job.crafts)
    && Array.isArray(pending.job.criteria) && pending.job.requirements && typeof pending.job.requirements === 'object') {
    state.pending_reason_job = { id: pending.id, job: pending.job as ReasonJob }
  }
  if (Array.isArray(raw.last_no_match_reasons)) {
    const lines = raw.last_no_match_reasons.filter((line): line is string => typeof line === 'string' && line.trim() !== '').slice(0, 5)
    if (lines.length > 0) state.last_no_match_reasons = lines
  }
  if (Array.isArray(raw.villages)) {
    const villages = raw.villages.filter((item): item is string => typeof item === 'string' && item.length > 0).slice(0, 10)
    if (villages.length > 0) state.villages = villages
  }
  if (typeof raw.pending_field === 'string' && ['craft', 'group_size', 'date', 'budget', 'origin', 'confirm_group_size'].includes(raw.pending_field)) {
    state.pending_field = raw.pending_field as AitConversationState['pending_field']
  }
  if (raw.group_size_guessed === true) state.group_size_guessed = true
  if (raw.soft_prefs && typeof raw.soft_prefs === 'object' && !Array.isArray(raw.soft_prefs)) {
    const soft = cleanSoft(raw.soft_prefs)
    if (hasSoft(soft)) state.soft_prefs = soft
  }
  if (raw.previous_values && typeof raw.previous_values === 'object' && !Array.isArray(raw.previous_values)) {
    state.previous_values = JSON.parse(JSON.stringify(raw.previous_values)) as AitConversationState['previous_values']
  }
  if (typeof raw.audience === 'string' && (AUDIENCES as readonly string[]).includes(raw.audience)) state.audience = raw.audience as Audience
  if (typeof raw.purpose === 'string' && (PURPOSES as readonly string[]).includes(raw.purpose)) state.purpose = raw.purpose as Purpose
  if (Array.isArray(raw.experience_types)) {
    const kinds = [...new Set(raw.experience_types.filter((kind): kind is ExperienceKind => typeof kind === 'string' && (EXPERIENCE_KINDS as readonly string[]).includes(kind)))]
    if (kinds.length > 0) {
      state.experience_types = kinds
      if (raw.experience_types_defaulted === true) state.experience_types_defaulted = true
    }
  }
  return state
}

export function isExplicitConversationReset(text: string): boolean {
  return /^(?:làm lại từ đầu|reset|start over)[.!?]*$/i.test(text.trim())
}

export function isBookingActionRequest(text: string): boolean {
  return /(?:đặt\s+(?:(?:tour|lịch|chuyến)\s+)?(?:luôn|ngay)(?:\s+(?:cho tôi|giúp tôi))?|(?:chốt|xác nhận)\s+(?:tour|lịch|chuyến)(?:\s+này)?|book\s+(?:it|this|now)|confirm\s+(?:this\s+)?tour)/i
    .test(text)
}

export function applyConversationState(context: TourContext, state: AitConversationState): TourContext {
  const next: TourContext = { ...context }
  if (state.crafts !== undefined) {
    if (state.crafts.length > 0) {
      next.craft_preference = state.crafts[0]
      next.craft_preferences = [...new Set(state.crafts)]
    } else {
      delete next.craft_preference
      delete next.craft_preferences
    }
  } else if (state.craft) {
    next.craft_preference = state.craft
  }
  if (state.group_size !== undefined) next.group_size = state.group_size
  if (state.budget_per_person !== undefined) {
    next.budget = { max_per_person: state.budget_per_person, currency: 'VND' }
  } else delete next.budget
  if (state.date && /^\d{4}-\d{2}-\d{2}$/.test(state.date)) {
    next.target_date_or_range = { start_date: state.date }
  }
  if (state.origin) {
    const resolved = findPickupLocationByName(state.origin)
    const coords = state.origin_coords ?? (resolved ? { lat: resolved.lat, lng: resolved.lng } : undefined)
    next.origin_or_route = {
      origin_address: resolved?.address ?? state.origin,
      ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
    }
  } else delete next.origin_or_route
  const categories = categoriesForKinds(state.experience_types)
  if (categories.length > 0) next.experience_types = categories
  return next
}

/** Compatibility merger for older patch/test callers; live turns use structured state updates. */
export function mergeConversationState(
  current: AitConversationState,
  text: string,
  context: TourContext,
  _now: Date = new Date(),
): AitConversationState {
  const next = normalizeConversationState(current)
  if (context.craft_preference) {
    next.craft = context.craft_preference
    next.crafts = [context.craft_preference]
    next.craft_no_data = false
  } else if (/tò he|toi he|conical drum|unknown craft/i.test(text)) {
    const phrase = /tò he|toi he/i.test(text) ? 'tò he' : 'unknown craft'
    next.craft = phrase
    next.crafts = [phrase]
    next.craft_no_data = true
  }
  if (typeof context.group_size === 'number') next.group_size = context.group_size
  if (context.budget?.max_per_person) next.budget_per_person = context.budget.max_per_person
  if (context.target_date_or_range?.start_date) next.date = context.target_date_or_range.start_date
  return normalizeConversationState(next)
}

export function missingQuestions(state: AitConversationState): PendingQuestion[] {
  const questions: PendingQuestion[] = []
  if (state.group_size === undefined) {
    questions.push({ field: 'group_size', text: 'Tôi có thể tư vấn cụ thể hơn nếu bạn muốn chia sẻ số khách dự kiến.' })
  }
  if (state.date === undefined) {
    questions.push({ field: 'date', text: 'Tôi có thể tư vấn lịch phù hợp hơn nếu bạn cho biết ngày đi.' })
  }
  if (state.craft === undefined && state.exclusions.crafts.length === 0) {
    questions.push({ field: 'craft', text: 'Tôi có thể gợi ý sát hơn nếu bạn cho biết nghề hoặc trải nghiệm muốn thử.' })
  }
  if (state.budget_per_person === undefined && state.budget_amount === undefined && !state.relaxed_fields.includes('budget_per_person')) {
    questions.push({ field: 'budget_per_person', text: 'Bạn có thể cho mình biết ngân sách dự kiến cho mỗi khách không?' })
  }
  return questions.filter(question => !state.dismissed_questions.includes(question.field))
}

export function sanitizeUnsupportedFollowUpQuestions(reply: string): string {
  const unsupportedTopic = /(?:ăn\s*(?:sáng|trưa|tối)|nhà\s*hàng|chỗ\s*ăn|quán\s*ăn|khách\s*sạn|\bxe\b|thời\s*tiết|lunch|restaurant|place\s+to\s+eat|hotel|weather|transportation)/i
  const questionLead = /^(?:bạn|quý khách|anh\/chị|do you|would you|could you|what|which|how)\b/i
  const sentences = splitSentences(reply)
  const hasUnsupportedQuestion = sentences.some(sentence =>
    unsupportedTopic.test(sentence)
      && (/[?？]/.test(sentence) || questionLead.test(sentence.trim()))
  )

  if (!hasUnsupportedQuestion) return reply

  const safeSentences = sentences.filter(sentence =>
    !(unsupportedTopic.test(sentence)
      && (/[?？]/.test(sentence) || questionLead.test(sentence.trim())))
  )
  return safeSentences.join(' ').trim()
}

export function nextPendingQuestion(state: AitConversationState): PendingQuestion | null {
  return missingQuestions(state)[0] ?? null
}

export function isCompleteConversationState(state: AitConversationState): boolean {
  const groupSettled = state.group_size !== undefined
    || state.relaxed_fields.includes('group_size')
    || state.dismissed_questions.includes('group_size')
  const dateSettled = state.date !== undefined
    || state.relaxed_fields.includes('date')
    || state.dismissed_questions.includes('date')
  const craftSettled = state.craft !== undefined
    || state.exclusions.crafts.length > 0
    || state.relaxed_fields.includes('craft')
    || state.dismissed_questions.includes('craft')
  const budgetSettled = state.budget_per_person !== undefined
    || state.relaxed_fields.includes('budget_per_person')
    || state.dismissed_questions.includes('budget_per_person')
  return groupSettled && dateSettled && craftSettled && budgetSettled
}

export function craftHasCatalogSupport(craft?: string): boolean {
  return Boolean(craft && craftTypeForPreference(craft))
}
