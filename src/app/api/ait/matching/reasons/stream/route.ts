/**
 * POST /api/ait/matching/reasons/stream  { session_id, job_id, intro?, follow_up? }
 *
 * The streamed form of /api/ait/matching/reasons (jade 18/12, "stream thật, kiểm từng câu"). Same authorization and
 * the same stale-job check. The answer is NDJSON, one event per line, sent as soon as it is ready:
 *   {"type":"intro","text":…}            one checked sentence of the written reply (only when intro was given)
 *   {"type":"intro_done","written":bool} the reply is finished (false: the page keeps its own short reply)
 *   {"type":"note","text":…}             the line after the cards
 *   {"type":"reason","experience_id":…,"text":…}  one card's "Vì sao hợp", checked
 *   {"type":"reasons_done"}
 * Nothing the Agency wrote and nothing the model wrote is logged; only the outcome, the counts and the duration.
 */
import { NextResponse } from 'next/server'
import { errorResponse } from '@/lib/ai/safe-error'
import { sessionContextFromRequest } from '@/lib/auth/session'
import { getMatchingSession } from '@/lib/matching/session-service'
import { loadConversationState } from '@/lib/ai/conversation-store'
import { logger } from '@/lib/log'
import { brainV2Enabled } from '@/lib/ait/v2/brain'
import { writeStreamed, type WriterEvent } from '@/lib/ait/v2/writer-stream'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const startedAt = performance.now()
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
      logger.info('[AIT] stage completed', { stage: 'matching_reasons_stream_total', duration_ms: Math.round(performance.now() - startedAt), outcome: 'stale' })
      return NextResponse.json({ error: 'Reason job is no longer current' }, { status: 409 })
    }
    const template = brainV2Enabled() && typeof body.intro === 'string' ? body.intro.slice(0, 400) : ''
    const followUp = typeof body.follow_up === 'string' ? body.follow_up.slice(0, 300) : ''
    const context = { followUp: followUp || undefined, soft: state.soft_prefs, groupSize: state.group_size }
    const encoder = new TextEncoder()
    const counts = { intro: 0, reasons: 0, note: 0 }
    let firstMs: number | undefined

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let open = true
        const emit = (event: WriterEvent) => {
          if (!open) return
          if (event.type === 'intro') counts.intro += 1
          if (event.type === 'reason') counts.reasons += 1
          if (event.type === 'note') counts.note += 1
          if (firstMs === undefined && (event.type === 'intro' || event.type === 'reason')) firstMs = Math.round(performance.now() - startedAt)
          try {
            controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
          } catch {
            open = false
          }
        }
        let outcome = 'success'
        try {
          await writeStreamed(pending.job, template, context, emit)
        } catch {
          outcome = 'error'
        } finally {
          logger.info('[AIT] stage completed', {
            stage: 'matching_reasons_stream_total',
            duration_ms: Math.round(performance.now() - startedAt),
            first_event_ms: firstMs ?? null,
            intro_sentences: counts.intro,
            reasons: counts.reasons,
            note: counts.note > 0,
            outcome,
          })
          if (open) {
            open = false
            try { controller.close() } catch { /* the page went away */ }
          }
        }
      },
    })
    return new Response(stream, {
      headers: {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no',
      },
    })
  } catch (error) {
    return errorResponse(error, 'matching')
  }
}
