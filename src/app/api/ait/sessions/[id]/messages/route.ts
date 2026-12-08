import { NextResponse } from 'next/server'
import { sessionContextFromRequest } from '@/lib/auth/session'
import { addMessage, getMatchingSession, getMessages, withMatchingSessionWriteLock } from '@/lib/matching/session-service'
import { extractTourContext, buildTourPreferenceProfile } from '@/lib/ai/extractor'
import { AiServiceUnavailableError, ConversationalAiService, isVietnameseText } from '@/lib/ai/llm-service'
import { runLlmTurn } from '@/lib/ai/llm-turn'
import { isProductionRuntime } from '@/lib/ai/runtime-mode'
import { sanitizeInput } from '@/lib/ai/guard'
import { errorResponse } from '@/lib/ai/safe-error'
import { checkAiRateLimit } from '@/lib/ai/ai-rate-limit'
import { emptyConversationState } from '@/lib/ait/conversation-state'
import { fallbackFollowUpText, followUpFieldsForProfile } from '@/lib/ai/follow-up-text'

const AI_UNAVAILABLE_BODY = {
  error_code: 'AI_SERVICE_UNAVAILABLE',
  message: "Temporary AI Failure — we couldn't process your request right now. Your conversation is saved.",
  user_message: 'Dịch vụ AI đang tạm gián đoạn. Cuộc trò chuyện của bạn đã được lưu, bạn bấm Thử lại sau ít phút.',
  retry_available: true,
}

async function authorize(request: Request, sessionId: string) {
  const actor = (await sessionContextFromRequest(request))
  const matchingSession = await getMatchingSession(sessionId)
  if (!actor.authenticated) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  if (actor.role !== 'Tour_Agency' || !actor.agencyId || matchingSession?.agency_id !== actor.agencyId) {
    return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  }
  return { actor, matchingSession }
}

export async function GET(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const access = await authorize(request, params.id)
    if (access.error) return access.error
    const messages = await getMessages(params.id)
    return NextResponse.json(messages)
  } catch (err: any) {
    return errorResponse(err, 'read messages')
  }
}

async function handlePost(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const access = await authorize(request, params.id)
    if (access.error) return access.error
    const body = await request.json().catch(() => null)
    if (!body) return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })

    // #33: Retry re-analyzes the stored conversation and adds no message.
    const isRetry = body.retry === true

    // With AI credentials configured, every request goes through the language model and a failure is a
    // 503: there is no silent fallback to rules. In production, missing credentials are also a 503.
    // In development and test without credentials the route keeps the existing rule-based extractor.
    const configured = ConversationalAiService.isConfigured()
    let text: string = body.text || ''
    if (configured || isProductionRuntime()) {
      // Before the paid model is called: clean the text and limit the rate. Message content is never logged.
      if (!isRetry) {
        const cleaned = sanitizeInput(body.text)
        if (!cleaned.ok) {
          return NextResponse.json({
            error_code: 'INVALID_MESSAGE',
            error: 'Invalid message',
            user_message: 'Tin nhắn đang trống hoặc quá dài (tối đa 2000 ký tự). Bạn vui lòng gửi lại.',
          }, { status: 400 })
        }
        text = cleaned.text
      }
      const limit = checkAiRateLimit(access.actor!.agencyId!)
      if (!limit.allowed) {
        const seconds = Math.max(1, Math.ceil((limit.retryAfterMs ?? 1000) / 1000))
        return NextResponse.json({
          error_code: 'RATE_LIMITED',
          error: 'Too many requests',
          user_message: `Bạn gửi quá nhanh, hãy thử lại sau ${seconds} giây.`,
          retry_after_seconds: seconds,
        }, { status: 429, headers: { 'Retry-After': String(seconds) } })
      }
    }

    const message = isRetry ? null : await addMessage(params.id, body.sender || 'Agency', text)
    const allMessages = await getMessages(params.id)

    if (!configured && isProductionRuntime()) {
      console.error('[AIT] AI provider credentials are not configured (Cloudflare Workers AI / OpenRouter). Returning 503; production never falls back to rules.')
      return NextResponse.json(AI_UNAVAILABLE_BODY, { status: 503 })
    }
    if (configured) {
      try {
        const turn = await runLlmTurn(params.id, allMessages, { isRetry })
        if (!isRetry) {
          const assistantText = [turn.extraction.conversational_reply, turn.extraction.follow_up_text]
            .filter(Boolean)
            .join(' ')
            .trim()
          if (assistantText) await addMessage(params.id, 'Assistant', assistantText)
        }
        return NextResponse.json({ message, ...turn }, { status: isRetry ? 200 : 201 })
      } catch (error) {
        if (!(error instanceof AiServiceUnavailableError)) throw error
        return NextResponse.json(AI_UNAVAILABLE_BODY, { status: 503 })
      }
    }

    const extraction = await extractTourContext({
      sessionId: params.id,
      messages: allMessages,
    })

    // FR-003, BR-017, #27: AI failure keeps the conversation and returns 503 with Retry; no profile.
    if (extraction.processing_status === 'Temporary AI Failure') {
      return NextResponse.json({
        error_code: 'AI_SERVICE_UNAVAILABLE',
        message: "Temporary AI Failure — we couldn't process your request right now. Your conversation is saved.",
        retry_available: true,
      }, { status: 503 })
    }

    const latestAgencyText = allMessages
      .filter(item => item.sender?.toLowerCase() !== 'assistant')
      .at(-1)?.text ?? text
    const isTourMatchingRequest = /\b(?:tour|trip|workshop|experience)\b|làng\s+nghề|trải\s+nghiệm|xưởng/iu.test(latestAgencyText)
    let tourPreferenceProfile = null
    if (Object.keys(extraction.tour_context).length > 0 || isTourMatchingRequest) {
      tourPreferenceProfile = await buildTourPreferenceProfile(extraction.tour_context)
    }

    const followUpFields = followUpFieldsForProfile(tourPreferenceProfile, emptyConversationState())
    return NextResponse.json({
      message,
      extraction: {
        ...extraction,
        follow_up_questions: [],
        follow_up_text: fallbackFollowUpText(
          followUpFields,
          [],
          isVietnameseText(latestAgencyText) ? 'Vietnamese' : 'English',
        ),
      },
      tour_preference_profile: tourPreferenceProfile,
    }, { status: isRetry ? 200 : 201 })
  } catch (err: any) {
    // Text validation and unknown-session errors are the Agency's to fix; anything else stays on the server.
    return errorResponse(err, 'analyse message', e =>
      e instanceof Error && /^(Message text invalid|Matching session not found)/.test(e.message) ? { status: 400 } : null)
  }
}

export async function POST(
  request: Request,
  context: { params: { id: string } }
) {
  return withMatchingSessionWriteLock(context.params.id, () => handlePost(request, context))
}
