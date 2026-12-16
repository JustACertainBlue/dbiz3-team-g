import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import * as sessionsRoute from '@/app/api/ait/sessions/route'
import * as messagesRoute from '@/app/api/ait/sessions/[id]/messages/route'
import * as matchingRoute from '@/app/api/ait/matching/route'
import { EMPTY_STATE_UPDATE, installFakeModel, restoreRealClients } from '../helpers/ait-fake-clients'
import { useBrainV1 } from '../helpers/brain-v1'

useBrainV1()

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

describe('structured LLM discovery and platform guidance routing through real routes', () => {
  beforeEach(() => demoRepository().reset())
  afterEach(() => restoreRealClients())

  it('runs matching for craft-village discovery queries when LLM emits tour_matching + craft enum', async () => {
    installFakeModel({
      intent: 'tour_matching',
      conversational_reply: 'Mình gợi ý các xưởng thêu tay đã xác minh phù hợp cho đoàn.',
      state_update: {
        ...EMPTY_STATE_UPDATE,
        craft: { action: 'set', crafts: ['embroidery'], unsupported_craft: null },
      },
    })
    const sessionId = (await call(POST_SESSIONS, '/api/ait/sessions', {})).json.session_id as string

    const embroidery = await sendTurn(sessionId, 'làng thêu có gì')
    expect(embroidery.message.extraction.intent).toBe('tour_matching')
    expect(embroidery.message.tour_preference_profile.matching_attributes)
      .toContainEqual(expect.objectContaining({ type: 'craft_preference', value: 'embroidery' }))
    expect((embroidery.matching!.top_matches ?? []).length).toBeGreaterThan(0)
  })

  it('answers platform guidance and greetings in prose without matching', async () => {
    installFakeModel({
      intent: 'platform_guidance',
      conversational_reply: 'Hệ thống lọc các xưởng đã xác minh dựa trên nghề, số khách, ngân sách và ngày đi mà bạn nêu, sau đó xếp hạng theo mức độ phù hợp và AI sẽ viết lý do gợi ý dựa trên dữ liệu thực tế của từng xưởng.',
      state_update: EMPTY_STATE_UPDATE,
    })
    const sessionId = (await call(POST_SESSIONS, '/api/ait/sessions', {})).json.session_id as string
    for (const text of ['ghép như nào v', 'xin chào']) {
      const result = await sendTurn(sessionId, text)
      expect(result.message.extraction.intent).toBe('platform_guidance')
      expect(result.message.tour_preference_profile).toBeNull()
    }
  })
})
