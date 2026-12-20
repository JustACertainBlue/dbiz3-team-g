import { randomUUID } from 'node:crypto'
import type { SessionContext } from '../auth/session'
import { demoRepository } from '../db/application-store'
import type { BatchOperation, DemoRow } from './types'
import { demoRuntime } from '../explore/demo-runtime'
import { withChatWriteLock } from '../iac/chat-lock'
import { messageOperations, nextSentAt, pairChatPlan } from '../iac/chat-pairs'
import { loadConversationState } from '../ai/conversation-store'

/** FR-007 source of a strong action (spec-EXP #29, #33). */
export const SOURCE_CONTEXTS = ['Card', 'Detail Page'] as const
export type SourceContext = typeof SOURCE_CONTEXTS[number]

/** Explore context of a handoff started from EXP screens; AIT handoffs pass none. */
export interface ExploreSignal {
  exploreSessionId?: string
  sourceContext: SourceContext
}

/**
 * FR-007: record the strong action in the Agency's current Explore session, with
 * filter_values = { source_context } (spec-EXP #29). Returns the interaction id, or null when there is
 * no Explore session or the runtime does not log it (tracking scope, Experience not in the catalog).
 */
async function logStrongAction(signal: ExploreSignal | undefined, action: 'request_quote' | 'open_chat', experienceId: string, agencyId:string): Promise<string | null> {
  if (!signal?.exploreSessionId) return null
  try {
    const engine=await demoRuntime({ exploreSession: signal.exploreSessionId });
    if((await engine.sessionFor(signal.exploreSessionId))?.agency_id!==agencyId)return null;
    const result = (await engine.recordEvent(signal.exploreSessionId, {
      event_id: randomUUID(), action_type: action, experience_id: experienceId,
      filter_values: { source_context: signal.sourceContext },
    }))
    return result.logged ? result.interaction_log_id : null
  } catch {
    return null
  }
}

export class HandoffError extends Error {
  constructor(message: string, public readonly statusCode = 400) {
    super(message)
    this.name = 'HandoffError'
  }
}

function requireAgency(session: SessionContext): asserts session is SessionContext & { agencyId: string; userId: string } {
  if (!session.authenticated || session.role !== 'Tour_Agency' || !session.agencyId || !session.userId) {
    throw new HandoffError('Only an authenticated Tour Agency can contact a Provider', 403)
  }
}

async function experienceContext(experienceId: string): Promise<{ experience: DemoRow; provider: DemoRow; providerUserId: string }> {
  const repository = demoRepository()
  // One keyed row, not the whole experiences table (TC-UI-33: Request Quote was slow on Supabase).
  const experience = (await repository.where('experiences', { experience_id: experienceId })).find(row => !row.archived_at)
  if (!experience) throw new HandoffError('Experience not found', 404)
  const provider = (await repository.where('provider_profiles', { provider_id: experience.provider_id }))[0]
  if (!provider || provider.verification_status !== 'Verified') throw new HandoffError('Provider is not available', 409)
  return { experience, provider, providerUserId: provider.user_id }
}

/** Entry point of a handoff (spec-IAC #19); the AIT entry carries its Matching Session. */
export type HandoffSource = 'Explore' | 'Provider Profile' | 'AI Matching'
export interface HandoffContext {
  source?: HandoffSource
  matchingSessionId?: string
  signal?: ExploreSignal
}

function chatContext(context: HandoffContext): { source: HandoffSource; matchingSessionId?: string } {
  const source = context.source ?? 'Explore'
  if (source === 'AI Matching' && !context.matchingSessionId) throw new HandoffError('matching_session_id is required for AI Matching', 400)
  return { source, matchingSessionId: source === 'AI Matching' ? context.matchingSessionId : undefined }
}

// spec-IAC #18 / #7: the Chat context message is a User Text from the Agency with the Experience name, link and greeting.
function contextText(experience: DemoRow, action: 'quote' | 'chat', group = ''): string {
  return action === 'quote'
    ? `Yêu cầu báo giá cho trải nghiệm: ${experience.name}.${group ? ` ${group}` : ''} Vui lòng trao đổi lịch, quy mô đoàn và điều kiện hợp tác trong hội thoại này.`
    : `Xin chào, tôi quan tâm đến trải nghiệm này: **${experience.name}** (/explore/experiences/${experience.experience_id})${group ? `. ${group}` : ''}`
}

/**
 * AI-17 (20/12): from AI Matching, the group the conversation settled on (latest values, after any change mid-way):
 * "Đoàn 12 khách, ngày 28/12/2026, ngân sách khoảng 200.000 ₫/người." A guessed group size is left out.
 */
export async function matchingGroupLine(matchingSessionId: string | undefined): Promise<string> {
  if (!matchingSessionId) return ''
  try {
    const state = await loadConversationState(matchingSessionId)
    const parts: string[] = []
    if (state.group_size && !state.group_size_guessed) parts.push(`${state.group_size} khách`)
    if (state.date) { const [y, m, d] = state.date.split('-'); parts.push(`ngày ${d}/${m}/${y}`) }
    if (state.budget_per_person) parts.push(`ngân sách khoảng ${state.budget_per_person.toLocaleString('vi-VN')} ₫/người`)
    return parts.length ? `Đoàn ${parts.join(', ')}.` : ''
  } catch {
    return ''
  }
}

async function contextMessage(chatId: string, senderUserId: string, experience: DemoRow, quoteRequestId: string, action: 'quote' | 'chat', at: string, group = ''): Promise<DemoRow> {
  return {
    message_id: randomUUID(), chat_session_id: chatId, sender_user_id: senderUserId, text: contextText(experience, action, group),
    message_kind: action === 'quote' ? 'Quote Request' : 'User Text', experience_id: experience.experience_id,
    quote_request_id: quoteRequestId, booking_id: '', sent_at: (await nextSentAt(chatId, at)),
  }
}

export async function createQuoteHandoff(session: SessionContext, experienceId: string, context: HandoffContext = {}) {
  requireAgency(session)
  const { experience, provider, providerUserId } = (await experienceContext(experienceId))
  const chatSource = chatContext(context)
  const group = await matchingGroupLine(chatSource.matchingSessionId)
  const { agencyId, userId } = session
  const result = await withChatWriteLock({ agencyId, providerId: provider.provider_id }, async () => {
    const repository = demoRepository()
    // Both reads are independent: one round trip instead of two.
    const [bookingRows, quoteRows] = await Promise.all([
      repository.where('bookings', { agency_id: agencyId }),
      repository.where('quote_requests', { agency_id: agencyId, experience_id: experienceId }),
    ])
    const bookingsBefore = bookingRows.length
    const at = new Date().toISOString()
    const operations: BatchOperation[] = []
    let quote = quoteRows[0]
    const isNewRequest = !quote
    if (!quote) {
      // quote_source_chk: Matching (+ matching_session_id) from AI Tour Matching, otherwise Explore (analyze M5).
      quote = {
        quote_request_id: randomUUID(), agency_id: agencyId, experience_id: experienceId,
        source: chatSource.source === 'AI Matching' ? 'Matching' : 'Explore', matching_session_id: chatSource.matchingSessionId ?? '',
        created_at: at,
      }
      operations.push({ table: 'quote_requests', row: quote })
    }
    const plan = (await pairChatPlan({
      agencyId, providerId: provider.provider_id, ...chatSource, at, experienceId, quoteRequestId: quote.quote_request_id,
    }))
    operations.push(...plan.operations)
    if (isNewRequest) {
      operations.push(...(await messageOperations(plan.chat.chat_session_id, (await contextMessage(plan.chat.chat_session_id, userId, experience, quote.quote_request_id, 'quote', at, group)), providerUserId)))
    }
    ;(await repository.applyBatch(operations))
    if ((await repository.where('bookings', { agency_id: agencyId })).length !== bookingsBefore) throw new HandoffError('Quote handoff must not create a Booking', 500)
    return { quote_request_id: quote.quote_request_id, chat_session_id: plan.chat.chat_session_id, chat_status: 'Active' as const, is_new_session: plan.isNew, is_new_request: isNewRequest }
  })
  // spec-EXP #32: only a new Quote Request logs the FR-007 signal.
  const actionSignalLogId = result.is_new_request ? (await logStrongAction(context.signal, 'request_quote', experienceId, session.agencyId)) : null
  return { ...result, action_signal_log_id: actionSignalLogId }
}

export async function createChatHandoff(session: SessionContext, experienceId: string, context: HandoffContext = {}) {
  requireAgency(session)
  const { experience, provider, providerUserId } = (await experienceContext(experienceId))
  const chatSource = chatContext(context)
  const group = await matchingGroupLine(chatSource.matchingSessionId)
  const { agencyId, userId } = session
  const result = await withChatWriteLock({ agencyId, providerId: provider.provider_id }, async () => {
    const repository = demoRepository()
    const bookingsBefore = (await repository.where('bookings', { agency_id: agencyId })).length
    const at = new Date().toISOString()
    const plan = (await pairChatPlan({ agencyId, providerId: provider.provider_id, ...chatSource, at, experienceId }))
    const message = (await contextMessage(plan.chat.chat_session_id, userId, experience, '', 'chat', at, group))
    ;(await repository.applyBatch([...plan.operations, ...(await messageOperations(plan.chat.chat_session_id, message, providerUserId))]))
    if ((await repository.where('bookings', { agency_id: agencyId })).length !== bookingsBefore) throw new HandoffError('Chat handoff must not create a Booking', 500)
    return { chat_session_id: plan.chat.chat_session_id, chat_status: 'Active' as const, is_new_session: plan.isNew, initial_message_id: message.message_id }
  })
  return { ...result, action_signal_log_id: (await logStrongAction(context.signal, 'open_chat', experienceId, session.agencyId)) }
}

/** FR-011: the Agency already sent a Quote Request for this Experience (Request Quote is hidden). */
export async function hasQuoteRequest(session: SessionContext, experienceId: string): Promise<boolean> {
  if (!session.authenticated || session.role !== 'Tour_Agency' || !session.agencyId) return false
  return Boolean((await demoRepository().where('quote_requests', { agency_id: session.agencyId, experience_id: experienceId }))[0])
}
