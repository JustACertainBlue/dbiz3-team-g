import type { Tour } from '@/lib/ait/tour-choice'
import type { ConversationMessage } from '@/lib/matching/session-service'
import type { TourContext, TourPreferenceProfile } from '@/lib/matching/types'
import { systemClock } from '@/lib/booking/clock'
import { applyStructuredStateUpdate } from '@/lib/ait/conversation-delta'
import { changedSlots, deltaReply, hadCriteria } from '@/lib/ait/turn-delta'
import { quickRefinement } from '@/lib/ait/quick-refinement'
import {
  type AitConversationState,
  applyConversationState,
  emptyConversationState,
  sanitizeUnsupportedFollowUpQuestions,
  isCompleteConversationState,
} from '@/lib/ait/conversation-state'
import { ALL_CATALOG_CRAFT_ENUMS } from '@/lib/matching/craft-taxonomy'
import { buildTourPreferenceProfile } from './extractor'
import { loadConversationState, saveConversationState } from './conversation-store'
import { ConversationalAiService, languageForConversation } from './llm-service'
import { postCheckReply, sanitizeTourMatchingIntro } from './postcheck'
import { preCheckTurn } from './turn-validators'
import { craftLabelFor, craftLabelVi, craftSuggestionTargets } from './turn-guards'
import { fallbackFollowUpText, followUpFieldsForProfile } from './follow-up-text'
import { isKnownPlace } from './place-names'
import { languageOf, placeDetailUnavailable, requirementConflictFallback, unknownPlaceNotice, unsupportedCraftFallback } from './system-messages'
import { loadVillages } from '@/lib/db/seed-loader'
import { logger } from '@/lib/log'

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
    follow_up_text: string
    tour_context: TourContext
    conversational_reply: string
    intent: string
    missing_primary: string[]
    /** The customer started a different request; the page forgets which cards it already showed. */
    new_request?: boolean
    /** The forecast answered to a weather question, shown before the reply and never rewritten by the model. */
    weather?: string
    /** The way asked for ("chỉ đường đi"): the villages and the pickup, drawn under the reply. */
    tour?: Tour
    /** Criteria this turn changed; the page repeats the understood date only when the date changed. */
    changed_slots?: string[]
  }
  tour_preference_profile: TourPreferenceProfile | null
  tour_preference_profiles: CraftProfile[]
}

const exclusionsOf = (state: AitConversationState) => ({
  villages: state.exclusions.villages,
  crafts: state.exclusions.crafts,
})

const rankingOf = (state: AitConversationState) => ({
  cheapest: state.ranking_preferences?.cheapest === true,
  nearest: state.ranking_preferences?.nearest === true,
})

function finalReply(reply: string, isVi = true): string {
  const cleaned = sanitizeUnsupportedFollowUpQuestions(reply).trim()
  return postCheckReply(cleaned || (isVi ? 'Mình đã ghi nhận yêu cầu của đoàn.' : 'I have noted your group request.')).message
}

export async function runLlmTurn(
  sessionId: string,
  messages: ConversationMessage[],
  options: { isRetry?: boolean; additionalContext?: string } = {},
): Promise<LlmTurn> {
  const now = systemClock
  const userTurns = messages.filter(message => message.sender?.toLowerCase() !== 'assistant')
  const latest = userTurns.at(-1)?.text ?? ''
  const isVi = languageForConversation(messages) === 'Vietnamese'
  const stateLoadStartedAt = performance.now()
  const current = await loadConversationState(sessionId)
  logger.info('[AIT] stage completed', {
    stage: 'conversation_state_load',
    duration_ms: Math.round(performance.now() - stateLoadStartedAt),
  })

  const pre = options.isRetry ? null : preCheckTurn(latest, isVi)
  if (pre) {
    if (pre.kind === 'reset') await saveConversationState(sessionId, emptyConversationState())
    const kept = pre.kind === 'reset' ? emptyConversationState() : current
    return {
      extraction: {
        is_complete: false,
        processing_status: 'Success',
        retry_available: false,
        follow_up_questions: [],
        follow_up_text: '',
        tour_context: applyConversationState({}, kept),
        conversational_reply: pre.reply,
        intent: 'platform_guidance',
        missing_primary: [],
      },
      tour_preference_profile: null,
      tour_preference_profiles: [],
    }
  }

  const conversationStartedAt = performance.now()
  // A budget / group size / date-only refinement of an existing search is read in code: no model call, no wait.
  const quick = !options.isRetry && hadCriteria(current) ? quickRefinement(latest, now()) : null
  const result: Awaited<ReturnType<typeof ConversationalAiService.processConversation>> = quick
    ? { intent: 'tour_matching', state_update: quick, conversational_reply: '', usedLlm: false, modelUsed: 'rules' } as unknown as Awaited<ReturnType<typeof ConversationalAiService.processConversation>>
    : await ConversationalAiService.processConversation(messages, {
      now,
      state: current,
      additionalContext: options.additionalContext,
    })
  logger.info('[AIT] stage completed', {
    stage: 'conversation_processing',
    duration_ms: Math.round(performance.now() - conversationStartedAt),
    used_llm: result.usedLlm,
    model: result.modelUsed,
  })

  const messageLanguage = languageOf(isVi)
  const villagesStartedAt = performance.now()
  const villages = await loadVillages()
  logger.info('[AIT] stage completed', {
    stage: 'conversation_village_load',
    duration_ms: Math.round(performance.now() - villagesStartedAt),
    village_count: villages.length,
  })
  const unknownPlace = result.unknown_place && !isKnownPlace(result.unknown_place, villages)
    ? result.unknown_place
    : undefined
  const detailNotice = result.place_detail_topic
    ? placeDetailUnavailable(result.place_detail_topic, messageLanguage)
    : ''
  const conflict = result.requirement_conflict

  // Non-matching intents do not mutate search state, never run matching, and never emit follow-ups.
  if (result.intent !== 'tour_matching') {
    const baseReply = detailNotice || finalReply(result.conversational_reply, isVi)
    const reply = unknownPlace
      ? `${unknownPlaceNotice(unknownPlace, messageLanguage)} ${baseReply}`.trim()
      : baseReply
    return {
      extraction: {
        is_complete: false,
        processing_status: 'Success',
        retry_available: false,
        follow_up_questions: [],
        follow_up_text: '',
        tour_context: applyConversationState({}, current),
        conversational_reply: reply,
        intent: result.intent,
        missing_primary: [],
      },
      tour_preference_profile: null,
      tour_preference_profiles: [],
    }
  }

  const allowedCraftEnums = result.allowed_craft_enums?.length
    ? result.allowed_craft_enums
    : ALL_CATALOG_CRAFT_ENUMS
  // Evidence for inferred intent must come from the customer's recent words (last three turns), not from our replies.
  const recentUserText = userTurns.slice(-3).map(message => message.text).join('\n')
  // A new, different request starts from a clean search state, so criteria of the previous group never leak into it.
  // Only on the customer's own words: switching language or asking a question must never wipe the criteria.
  const isNewRequest = result.new_request === true && saysNewRequest(latest)
  const base = isNewRequest ? newRequestState(current) : current
  const outcome = applyStructuredStateUpdate(base, result.state_update, now(), allowedCraftEnums, { userText: recentUserText, latestUserText: latest })
  const state: AitConversationState = {
    ...outcome.state,
    relaxed_fields: [...outcome.state.relaxed_fields],
    slots: { ...outcome.state.slots },
  }
  if (result.referenced_experience_id) state.referenced_experience_id = result.referenced_experience_id
  else delete state.referenced_experience_id

  // A question about the cards already shown ("sao gợi ý xưởng đầu tiên?", "gốm Bát Tràng có gì hay?") changes no
  // criterion, so it is answered from the shown cards and never re-runs the search.
  if (!isNewRequest && hadCriteria(current) && changedSlots(current, state).length === 0 && isQuestionOnly(latest)) {
    await saveConversationState(sessionId, state)
    const answer = detailNotice || finalReply(result.conversational_reply, isVi)
    return {
      extraction: {
        is_complete: false,
        processing_status: 'Success',
        retry_available: false,
        follow_up_questions: [],
        follow_up_text: '',
        tour_context: applyConversationState({}, current),
        conversational_reply: answer,
        intent: 'platform_guidance',
        missing_primary: [],
        changed_slots: [],
      },
      tour_preference_profile: null,
      tour_preference_profiles: [],
    }
  }

  const previousFollowUpTexts = state.previous_follow_up_texts ?? []
  const language = isVi ? 'Vietnamese' : 'English'
  let followUpText = ''
  const unsupportedCraft = result.unsupported_craft

  if (outcome.pickupAmbiguous && !state.origin && !state.relaxed_fields.includes('origin')) {
    if (!state.origin_clarification_asked) {
      state.origin_clarification_asked = true
      followUpText = isVi
        ? 'Khu vực đón bạn nêu chưa có trong danh sách quận chuẩn, bạn cho mình biết rõ quận tại Hà Nội (ví dụ Ba Đình, Phố cổ, Cầu Giấy) hoặc nhắn "không cần đón" nhé.'
        : 'Could you share a specific district in Hanoi for pickup (for example Ba Dinh, Old Quarter, Cau Giay), or let me know if no pickup is needed?'
    } else {
      state.relaxed_fields.push('origin')
    }
  }

  if (!followUpText) {
    const followUpFields = followUpFieldsForProfile(null, state)
    followUpText = state.craft_no_data || unsupportedCraft || conflict
      ? ''
      : fallbackFollowUpText(followUpFields, previousFollowUpTexts, language)
  }

  if (followUpText) state.previous_follow_up_texts = [...previousFollowUpTexts, followUpText].slice(-30)
  const stateSaveStartedAt = performance.now()
  await saveConversationState(sessionId, state)
  logger.info('[AIT] stage completed', {
    stage: 'conversation_state_save',
    duration_ms: Math.round(performance.now() - stateSaveStartedAt),
  })

  const dateNotice = outcome.dateNotice
  const isComplete = !dateNotice && !unsupportedCraft && !conflict && isCompleteConversationState(state)
  const tourContext = applyConversationState({}, state)

  const profiles: CraftProfile[] = []
  const shouldMatch = !dateNotice && !unsupportedCraft && !conflict
  const profilesStartedAt = performance.now()
  if (shouldMatch) {
    for (const craft of craftSuggestionTargets(state)) {
      const context: TourContext = { ...tourContext, craft_preference: craft }
      delete context.craft_preferences
      profiles.push({
        craft,
        label: craftLabelFor(craft, isVi),
        profile: await buildTourPreferenceProfile(context, exclusionsOf(state), rankingOf(state)),
      })
    }
    if (profiles.length === 0) {
      profiles.push({
        craft: '',
        label: '',
        profile: await buildTourPreferenceProfile(tourContext, exclusionsOf(state), rankingOf(state)),
      })
    }
  }
  logger.info('[AIT] stage completed', {
    stage: 'conversation_profile_build',
    duration_ms: Math.round(performance.now() - profilesStartedAt),
    profile_count: profiles.length,
  })

  const craftQuestion = unsupportedCraft
    ? (result.conversational_reply.trim()
      ? postCheckReply(result.conversational_reply.trim()).message
      : unsupportedCraftFallback(
          unsupportedCraft.phrase,
          unsupportedCraft.closest ? craftLabelVi(unsupportedCraft.closest) : undefined,
          messageLanguage,
        ))
    : ''
  // A refinement of the same request gets a short reply naming only what changed; the first ask (or a new request)
  // keeps the model's summary.
  const changed = changedSlots(current, state)
  const delta = !isNewRequest && hadCriteria(current) ? deltaReply(current, state, isVi) : undefined
  const baseReply = delta ?? sanitizeTourMatchingIntro(finalReply(result.conversational_reply, isVi), state, isVi)
  const withPlaceNotice = unknownPlace
    ? `${unknownPlaceNotice(unknownPlace, messageLanguage)} ${[baseReply, detailNotice].filter(Boolean).join(' ')}`.trim()
    : [baseReply, detailNotice].filter(Boolean).join(' ')
  const conflictReply = result.conversational_reply.trim()
    ? finalReply(result.conversational_reply, isVi)
    : requirementConflictFallback(conflict ?? [], messageLanguage)
  const conversationalReply = dateNotice
    ?? (conflict
      ? conflictReply
      : (craftQuestion || withPlaceNotice))

  return {
    extraction: {
      is_complete: isComplete,
      processing_status: 'Success',
      retry_available: false,
      follow_up_questions: [],
      follow_up_text: followUpText,
      tour_context: tourContext,
      conversational_reply: conversationalReply,
      intent: result.intent,
      missing_primary: [],
      ...(isNewRequest ? { new_request: true } : {}),
      changed_slots: changed,
    },
    tour_preference_profile: profiles[0]?.profile ?? null,
    tour_preference_profiles: profiles,
  }
}

/** Clean search criteria for a new request: nothing of the previous group carries over, not even the cards already
 * shown (the new group may well want those workshops). Only the turn count continues. */
export function newRequestState(current: AitConversationState): AitConversationState {
  return { ...emptyConversationState(), turn_count: current.turn_count }
}

/** "làm lại", "đoàn khác/mới", "tìm cho đoàn khác", "start over", "new/another group". */
export function saysNewRequest(text: string): boolean {
  const folded = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
  return /lam lai|bat dau lai|doan khac|doan moi|nhom khac|nhom moi|khach khac|yeu cau khac|tour khac|start over|new group|another group|new request|different group/.test(folded)
}

/** A question that asks about what is shown, not for other or more options ("còn chỗ nào khác không?" still searches). */
export function isQuestionOnly(text: string): boolean {
  const folded = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
  const asks = /\?\s*$/.test(text.trim()) || /(?:^|\s)(?:sao|tai sao|vi sao|la gi|the nao|nhu the nao|co gi|bao lau|o dau|why|what|how|which)(?:\s|$|\?)/.test(folded)
  const wantsMore = /khac|them|nua|goi y lai|tim lai|tim cho|more|other|another|else/.test(folded)
  return asks && !wantsMore
}
