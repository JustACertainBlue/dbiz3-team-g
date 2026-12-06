import type { ConversationMessage } from '@/lib/matching/session-service'
import type { TourContext, TourPreferenceProfile } from '@/lib/matching/types'
import { systemClock } from '@/lib/booking/clock'
import { loadVillages } from '@/lib/db/seed-loader'
import { applyConversationDelta } from '@/lib/ait/conversation-delta'
import {
  type AitConversationState,
  applyConversationState,
  emptyConversationState,
  sanitizeUnsupportedFollowUpQuestions,
  isCompleteConversationState,
  mergeConversationState,
} from '@/lib/ait/conversation-state'
import { buildTourPreferenceProfile } from './extractor'
import { loadConversationState, saveConversationState } from './conversation-store'
import { ConversationalAiService } from './llm-service'
import { postCheckReply } from './postcheck'
import { preCheckTurn } from './turn-validators'
import { craftLabelVi, craftSuggestionTargets, pastDateNotice } from './turn-guards'

export interface CraftProfile {
  craft: string
  label: string
  profile: TourPreferenceProfile
}

export interface LlmTurn {
  extraction: {
    is_complete: boolean
    processing_status: 'Success'
    retry_available: false
    follow_up_questions: string[]
    tour_context: TourContext
    conversational_reply: string
    intent: string
    missing_primary: string[]
  }
  tour_preference_profile: TourPreferenceProfile | null
  tour_preference_profiles: CraftProfile[]
}

/**
 * Analyses one turn with the language model. It throws AiServiceUnavailableError when no provider can
 * answer: the caller returns 503 and never falls back to rules. Matching itself is not done here; the
 * profiles returned feed the existing /api/ait/matching pipeline.
 */
const exclusionsOf = (state: AitConversationState) => ({ villages: state.exclusions.villages, crafts: state.exclusions.crafts })

const rankingOf = (state: AitConversationState) => ({ cheapest: state.ranking_preferences?.cheapest === true })

type FollowUpField = 'group_size' | 'date' | 'craft' | 'budget' | 'area'

function normalizeQuestion(text: string): string {
  return text.toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function questionField(text: string): FollowUpField | null {
  const question = normalizeQuestion(text)
  if (/(ngan sach|kinh phi|chi phi|muc gia|budget|price|cost)/.test(question)) return 'budget'
  if (/(so luong khach|so khach|bao nhieu khach|bao nhieu nguoi|quy mo doan|group size|pax|guests?)/.test(question)) return 'group_size'
  if (/(ngay|khi nao|thoi gian|date|when)/.test(question)) return 'date'
  if (/(khu vuc|diem don|xuat phat|khoi hanh|dia diem|o dau|origin|pickup|where)/.test(question)) return 'area'
  if (/(nghe|craft|trai nghiem|hoat dong|workshop|experience)/.test(question)) return 'craft'
  return null
}

function fieldIsKnown(field: FollowUpField, state: AitConversationState): boolean {
  const relaxed = state.relaxed_fields.some(value => {
    const key = normalizeQuestion(value)
    if (field === 'budget') return /budget|ngan sach|kinh phi|chi phi/.test(key)
    if (field === 'group_size') return /group size|so khach|quy mo doan/.test(key)
    if (field === 'date') return /date|ngay|thoi gian/.test(key)
    if (field === 'area') return /area|origin|pickup|khu vuc|diem don/.test(key)
    return /craft|experience|nghe|trai nghiem/.test(key)
  })
  if (relaxed) return true

  if (field === 'group_size') return state.group_size !== undefined || state.slots.group_size !== undefined
  if (field === 'date') return state.date !== undefined || state.slots.date !== undefined
  if (field === 'budget') return state.budget_per_person !== undefined || state.slots.budget_per_person !== undefined
  if (field === 'area') {
    return state.origin !== undefined || state.radius_km !== undefined
      || state.slots.origin !== undefined || state.slots.radius !== undefined
  }
  return Boolean(state.craft || state.crafts?.length || state.craft_no_data || state.slots.craft)
}

function questionSimilarity(left: string, right: string): number {
  const stopWords = new Set(['ban', 'quy', 'khach', 'minh', 'cho', 'du', 'kien', 'co', 'the', 'vui', 'long', 'muon'])
  const leftWords = new Set(normalizeQuestion(left).split(' ').filter(word => word.length > 1 && !stopWords.has(word)))
  const rightWords = new Set(normalizeQuestion(right).split(' ').filter(word => word.length > 1 && !stopWords.has(word)))
  if (!leftWords.size || !rightWords.size) return 0
  let shared = 0
  for (const word of leftWords) if (rightWords.has(word)) shared += 1
  return shared / Math.min(leftWords.size, rightWords.size)
}

/** Keeps only new, relevant questions about fields the conversation has not already settled. */
export function filterAdaptiveFollowUps(values: unknown, state: AitConversationState): string[] {
  if (!Array.isArray(values)) return []
  const previous = state.previous_follow_up_questions ?? []
  const previousFields = new Set(previous.map(questionField).filter((field): field is FollowUpField => field !== null))
  const accepted: string[] = []

  for (const raw of values) {
    if (typeof raw !== 'string') continue
    const question = raw.trim()
    const field = questionField(question)
    if (!question || !field || fieldIsKnown(field, state) || previousFields.has(field)) continue
    if ([...previous, ...accepted].some(item =>
      normalizeQuestion(item) === normalizeQuestion(question) || questionSimilarity(item, question) >= 0.8
    )) continue
    accepted.push(question)
    if (accepted.length === 3) break
  }

  return accepted
}

/** Model reply after the checks: no question about topics the platform does not handle, no leak or booking claim. */
function finalReply(reply: string): string {
  const cleaned = sanitizeUnsupportedFollowUpQuestions(reply).trim()
  return postCheckReply(cleaned || 'Mình đã ghi nhận yêu cầu của đoàn.').message
}

export async function runLlmTurn(
  sessionId: string,
  messages: ConversationMessage[],
  options: { isRetry?: boolean } = {}
): Promise<LlmTurn> {
  const now = systemClock
  const userTurns = messages.filter(message => message.sender?.toLowerCase() !== 'assistant')
  const latest = userTurns.at(-1)?.text ?? ''
  const current = await loadConversationState(sessionId)

  // Invalid or unsupported requests are answered here, without calling the model.
  const pre = options.isRetry ? null : preCheckTurn(latest)
  if (pre) {
    if (pre.kind === 'reset') await saveConversationState(sessionId, emptyConversationState())
    const kept = pre.kind === 'reset' ? emptyConversationState() : current
    return {
      extraction: {
        is_complete: false,
        processing_status: 'Success',
        retry_available: false,
        follow_up_questions: [],
        tour_context: applyConversationState({}, kept),
        conversational_reply: pre.reply,
        intent: 'platform_guidance',
        missing_primary: [],
      },
      tour_preference_profile: null,
      tour_preference_profiles: [],
    }
  }

  const result = await ConversationalAiService.processConversation(messages, { now, state: current, recentTurns: messages })

  // A question about the platform is answered and nothing else: the criteria stay as they are and no
  // matching runs again.
  if (result.intent === 'platform_guidance') {
    return {
      extraction: {
        is_complete: false,
        processing_status: 'Success',
        retry_available: false,
        follow_up_questions: [],
        tour_context: applyConversationState({}, current),
        conversational_reply: finalReply(result.conversational_reply),
        intent: result.intent,
        missing_primary: result.missing_primary,
      },
      tour_preference_profile: null,
      tour_preference_profiles: [],
    }
  }

  const villages = await loadVillages()
  let state = Object.keys(result.tour_context).length > 0
    ? mergeConversationState(current, latest, result.tour_context, now(), undefined, villages)
    : result.delta_validation
      ? applyConversationDelta(current, result.delta_validation, now())
      : current

  // A date already behind us is named as such; it is not kept, so the next turn asks for a new one.
  const pastNotice = pastDateNotice(latest, now())
  if (pastNotice && state.date) {
    state = { ...state, slots: { ...state.slots } }
    delete state.date
    delete state.slots.date
  }

  const questions = filterAdaptiveFollowUps(
    pastNotice ? ['Bạn muốn đi vào ngày nào?'] : result.follow_up_questions,
    state,
  )
  state.previous_follow_up_questions = [...(state.previous_follow_up_questions ?? []), ...questions].slice(-30)
  await saveConversationState(sessionId, state)
  const isComplete = !pastNotice && isCompleteConversationState(state)
  const tourContext = applyConversationState({}, state)

  // One profile per craft the Agency named: crafts are suggested separately, never merged.
  const profiles: CraftProfile[] = []
  const shouldMatch = !pastNotice && (result.intent === 'tour_matching' || result.intent === 'mixed')
  if (shouldMatch) {
    for (const craft of craftSuggestionTargets(state)) {
      const context: TourContext = { ...tourContext, craft_preference: craft }
      delete context.craft_preferences
      profiles.push({ craft, label: craftLabelVi(craft), profile: await buildTourPreferenceProfile(context, exclusionsOf(state), rankingOf(state)) })
    }
    if (profiles.length === 0) profiles.push({ craft: '', label: '', profile: await buildTourPreferenceProfile(tourContext, exclusionsOf(state), rankingOf(state)) })
  }

  return {
    extraction: {
      is_complete: isComplete,
      processing_status: 'Success',
      retry_available: false,
      follow_up_questions: pastNotice ? ['Bạn muốn đi vào ngày nào?'] : questions.slice(0, 3),
      tour_context: tourContext,
      conversational_reply: pastNotice ?? finalReply(result.conversational_reply),
      intent: result.intent,
      missing_primary: result.missing_primary,
    },
    tour_preference_profile: profiles[0]?.profile ?? null,
    tour_preference_profiles: profiles,
  }
}
