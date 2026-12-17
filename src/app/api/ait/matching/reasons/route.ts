/**
 * POST /api/ait/matching/reasons  { session_id, job_id }
 *
 * Second half of "cards first, reasons after": the matching request returned the cards with reasons_pending and a
 * reason_job_id, and saved the job (facts only) in the session state. This runs LLM #2 for that job and returns
 * { reasons: { [experience_id]: text } }. Same authorization as /api/ait/matching. A stale job id gets 409, so a
 * late answer can never paint reasons onto newer cards.
 */
import { NextResponse } from 'next/server'
import { errorResponse } from '@/lib/ai/safe-error'
import { sessionContextFromRequest } from '@/lib/auth/session'
import { getMatchingSession } from '@/lib/matching/session-service'
import { loadConversationState } from '@/lib/ai/conversation-store'
import { runReasonJob } from '@/lib/matching/recommendation-service'
import { logger } from '@/lib/log'
import { brainV2Enabled } from '@/lib/ait/v2/brain'
import { INTRO_PROMPT_VERSION, writeIntro } from '@/lib/ait/v2/intro'

export async function POST(request: Request) {
  const startedAt = performance.now()
  let outcome = 'error'
  try {
    const actor = await sessionContextFromRequest(request)
    if (!actor.authenticated) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (actor.role !== 'Tour_Agency' || !actor.agencyId) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    const body = await request.json().catch(() => null)
    if (!body || typeof body.session_id !== 'string' || typeof body.job_id !== 'string') {
      return NextResponse.json({ error: 'session_id and job_id are required' }, { status: 400 })
    }
    const session = await getMatchingSession(body.session_id)
    if (!session || session.agency_id !== actor.agencyId) {
      return NextResponse.json({ error: 'Matching session access denied' }, { status: 403 })
    }
    const state = await loadConversationState(body.session_id)
    const pending = state.pending_reason_job
    if (!pending || pending.id !== body.job_id) {
      outcome = 'stale'
      return NextResponse.json({ error: 'Reason job is no longer current' }, { status: 409 })
    }
    // AI matching v2: the natural intro is written in parallel with the reasons, from the same facts (milestone 7).
    const template = typeof body.intro === 'string' ? body.intro.slice(0, 400) : ''
    // Step 4: the machine's follow-up question on screen decides whether the line after the cards may be a question.
    const followUp = typeof body.follow_up === 'string' ? body.follow_up.slice(0, 300) : ''
    // part "intro" or "reasons" (jade 18/12): the page asks for the short written reply on its own so it can show it
    // first, while the reasons are still being written. Without part both come in one answer, as before.
    const part = body.part === 'intro' || body.part === 'reasons' ? body.part : 'both'
    const [reasons, intro] = await Promise.all([
      part === 'intro' ? Promise.resolve(new Map<string, string>()) : runReasonJob(pending.job),
      part !== 'reasons' && brainV2Enabled() && template
        ? writeIntro(pending.job, template, { followUp: followUp || undefined, soft: state.soft_prefs, groupSize: state.group_size })
        : Promise.resolve(undefined),
    ])
    const result = Object.fromEntries([...reasons.entries()].filter(([, text]) => text))
    outcome = part === 'intro' ? (intro?.intro ? 'intro' : 'empty') : Object.keys(result).length > 0 ? 'success' : 'empty'
    if (intro) {
      logger.info('[AIT] v2 intro', {
        prompt: INTRO_PROMPT_VERSION,
        model: intro.model ?? 'none',
        outcome: intro.intro ? 'shown' : intro.problem,
        note: intro.note ? 'shown' : intro.noteProblem ?? 'none',
      })
    }
    return NextResponse.json({ reasons: result, ...(intro?.intro ? { intro: intro.intro } : {}), ...(intro?.note ? { follow_note: intro.note } : {}) })
  } catch (error) {
    return errorResponse(error, 'matching')
  } finally {
    logger.info('[AIT] stage completed', {
      stage: 'matching_reasons_request_total',
      duration_ms: Math.round(performance.now() - startedAt),
      outcome,
    })
  }
}
