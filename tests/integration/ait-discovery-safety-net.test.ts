import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import * as sessionsRoute from '@/app/api/ait/sessions/route'
import * as messagesRoute from '@/app/api/ait/sessions/[id]/messages/route'
import * as matchingRoute from '@/app/api/ait/matching/route'
import { installFakeModel, restoreRealClients } from '../helpers/ait-fake-clients'

// Prod regression (HAR 08/12): a weak model answered "làng thêu có gì" as platform_guidance, so no profile,
// no /api/ait/matching call and no cards. The safety net must give cards whatever intent the model returns.
type Handler = (request: never, context?: never) => Promise<Response>
const POST_SESSIONS = (sessionsRoute as unknown as { POST: Handler }).POST
const POST_MESSAGES = (messagesRoute as unknown as { POST: Handler }).POST
const POST_MATCHING = (matchingRoute as unknown as { POST: Handler }).POST

async function call(handler: Handler, path: string, body: unknown, params?: Record<string, string>) {
  const request = new Request(`http://localhost:3000${path}`, {
    method: 'POST',
    headers: { cookie: 'hab_demo_account=agency', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const response = await handler(request as never, (params ? { params } : undefined) as never)
  return { status: response.status, json: await response.json() as Record<string, any> }
}

async function sendTurn(sessionId: string, text: string) {
  const message = await call(POST_MESSAGES, `/api/ait/sessions/${sessionId}/messages`, { sender: 'Agency', text }, { id: sessionId })
  const profile = message.json.tour_preference_profile
  const matching = profile
    ? (await call(POST_MATCHING, '/api/ait/matching', { session_id: sessionId, tour_preference_profile: profile })).json
    : null
  return { message: message.json, matching }
}

describe('discovery safety net through the real routes', () => {
  beforeEach(() => demoRepository().reset())
  afterEach(() => restoreRealClients())

  it('runs matching for village questions even when the model answers platform_guidance with invented prose', async () => {
    installFakeModel({
      intent: 'platform_guidance',
      conversational_reply: 'Làng thêu là nơi các nghệ nhân thêu túi xách và khăn rất độc đáo.',
      conversation_delta: {},
    })
    const sessionId = (await call(POST_SESSIONS, '/api/ait/sessions', {})).json.session_id as string

    const embroidery = await sendTurn(sessionId, 'làng thêu có gì')
    expect(embroidery.message.extraction.intent).toBe('tour_matching')
    expect(embroidery.message.tour_preference_profile).not.toBeNull()
    expect(embroidery.message.tour_preference_profile.matching_attributes)
      .toContainEqual(expect.objectContaining({ type: 'craft_preference', value: 'embroidery' }))
    expect(embroidery.message.extraction.conversational_reply).not.toMatch(/túi xách|độc đáo/)
    // Cards, or a stated "no verified experience for this craft": never silence.
    expect(embroidery.matching).not.toBeNull()
    const shown = (embroidery.matching!.top_matches ?? []).length
      + (embroidery.matching!.relaxation_suggestions?.conversation_prompt ? 1 : 0)
    expect(shown).toBeGreaterThan(0)

    const hat = await sendTurn(sessionId, 'làng chuông có gì')
    expect(hat.message.extraction.intent).toBe('tour_matching')
    expect(hat.message.tour_preference_profile.matching_attributes)
      .toContainEqual(expect.objectContaining({ type: 'craft_preference', value: 'conical hat' }))
  })

  it('gives broad suggestions for "gợi ý" without a craft, and keeps the craft for short follow-ups', async () => {
    installFakeModel({ intent: 'platform_guidance', conversational_reply: 'Mình có thể giúp bạn.', conversation_delta: {} })
    const sessionId = (await call(POST_SESSIONS, '/api/ait/sessions', {})).json.session_id as string

    const broad = await sendTurn(sessionId, 'gợi ý hoạt động hay làng nghề nào thú vị đi')
    expect(broad.message.extraction.intent).toBe('tour_matching')
    expect(broad.matching).not.toBeNull()
    expect((broad.matching!.top_matches ?? []).length).toBeGreaterThan(0)

    await sendTurn(sessionId, 'làng gốm có gì')
    const followUp = await sendTurn(sessionId, 'hoạt động nào')
    expect(followUp.message.extraction.intent).toBe('tour_matching')
    expect(followUp.message.tour_preference_profile.matching_attributes)
      .toContainEqual(expect.objectContaining({ type: 'craft_preference', value: 'pottery' }))
  })

  it('still answers questions about the platform and greetings in prose', async () => {
    installFakeModel({
      intent: 'platform_guidance',
      conversational_reply: 'Hệ thống lọc các xưởng đã xác minh dựa trên nghề, số khách, ngân sách và ngày đi mà bạn nêu, sau đó xếp hạng theo mức độ phù hợp và AI sẽ viết lý do gợi ý dựa trên dữ liệu thực tế của từng xưởng.',
      conversation_delta: {},
    })
    const sessionId = (await call(POST_SESSIONS, '/api/ait/sessions', {})).json.session_id as string
    for (const text of ['ghép như nào v', 'xin chào']) {
      const result = await sendTurn(sessionId, text)
      expect(result.message.extraction.intent).toBe('platform_guidance')
      expect(result.message.tour_preference_profile).toBeNull()
    }
  })
})
