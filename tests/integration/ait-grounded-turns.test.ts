import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import { resetAiRateLimiter } from '@/lib/ai/ai-rate-limit'
import * as sessionsRoute from '@/app/api/ait/sessions/route'
import * as messagesRoute from '@/app/api/ait/sessions/[id]/messages/route'
import { installFakeModel, restoreRealClients, type FakeModelAnswer } from '../helpers/ait-fake-clients'
import { useBrainV1 } from '../helpers/brain-v1'

useBrainV1()

// Mục 2 at turn level: unknown place, detail the facts do not hold, contradictory requests.
// Fake client only: no test calls a real model.

type Handler = (request: never, context?: never) => Promise<Response>
const POST_SESSIONS = (sessionsRoute as unknown as { POST: Handler }).POST
const POST_MESSAGES = (messagesRoute as unknown as { POST: Handler }).POST

async function post(handler: Handler, path: string, body: unknown, params?: Record<string, string>) {
  const request = new Request(`http://localhost:3000${path}`, {
    method: 'POST', headers: { cookie: 'hab_demo_account=agency', 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
  const response = await handler(request as never, (params ? { params } : undefined) as never)
  return { status: response.status, json: await response.json() as Record<string, any> }
}
const newSession = async () => (await post(POST_SESSIONS, '/api/ait/sessions', {})).json.session_id as string
const send = (id: string, text: string) => post(POST_MESSAGES, `/api/ait/sessions/${id}/messages`, { sender: 'Agency', text }, { id })

describe('grounded turns', () => {
  beforeEach(() => { demoRepository().reset(); resetAiRateLimiter() })
  afterEach(() => { vi.restoreAllMocks(); restoreRealClients(); resetAiRateLimiter() })

  it('a village that is not in the system is said so first, then the same-craft candidates follow (Chu Đậu)', async () => {
    const id = await newSession()
    installFakeModel({
      conversational_reply: 'Mình sẽ gợi ý các làng gốm đã xác minh cho đoàn 10 khách.',
      unknown_place: 'Chu Đậu',
      conversation_delta: {
        group_size: { action: 'set', value: 10, raw_span: '10 khách' },
        craft: { action: 'set', value: ['pottery'], raw_span: 'làm gốm' },
      },
    } as FakeModelAnswer)
    const { status, json } = await send(id, 'Đoàn 10 khách muốn đến làng Chu Đậu làm gốm')
    expect(status).toBe(201)
    const reply: string = json.extraction.conversational_reply
    expect(reply.startsWith('"Chu Đậu" chưa có trong hệ thống')).toBe(true)
    expect(reply).toContain('làng gốm đã xác minh')
    expect(json.tour_preference_profiles.length).toBeGreaterThan(0)
  })

  it('a place the model calls unknown but the database has is not reported as missing', async () => {
    const id = await newSession()
    installFakeModel({
      conversational_reply: 'Mình ghi nhận đoàn 10 khách làm gốm.',
      unknown_place: 'Bát Tràng',
      conversation_delta: {
        group_size: { action: 'set', value: 10, raw_span: '10 khách' },
        craft: { action: 'set', value: ['pottery'], raw_span: 'làm gốm' },
      },
    } as FakeModelAnswer)
    const { json } = await send(id, 'Đoàn 10 khách muốn đến Bát Tràng làm gốm')
    expect(json.extraction.conversational_reply).not.toMatch(/chưa có trong hệ thống/)
  })

  it('a detail the facts do not hold gets "no data" and the Chat suggestion, not a description of the system', async () => {
    const id = await newSession()
    installFakeModel({
      intent: 'platform_guidance',
      conversational_reply: 'Hệ thống lọc các xưởng đã xác minh rồi xếp hạng theo mức độ phù hợp.',
      place_detail_topic: 'bãi đỗ xe',
      conversation_delta: {},
    } as FakeModelAnswer)
    const { json } = await send(id, 'Xưởng đó có bãi đỗ xe không?')
    const reply: string = json.extraction.conversational_reply
    expect(reply).toMatch(/chưa có dữ liệu về bãi đỗ xe/)
    expect(reply).toMatch(/Chat với xưởng/)
    expect(reply).not.toMatch(/xếp hạng|lọc các xưởng/)
    expect(json.tour_preference_profiles).toEqual([])
  })

  it('answers the missing detail in English when the Agency writes English', async () => {
    const id = await newSession()
    installFakeModel({
      intent: 'platform_guidance',
      conversational_reply: 'The system filters verified workshops.',
      place_detail_topic: 'parking',
      conversation_delta: {},
    } as FakeModelAnswer)
    const { json } = await send(id, 'Does that workshop have parking?')
    expect(json.extraction.conversational_reply).toBe(
      'I do not have data on parking for this workshop. You can ask the workshop directly through Chat with workshop.',
    )
  })

  it('contradictory requests are named and the Agency is asked which to keep: no search, no cards', async () => {
    const id = await newSession()
    installFakeModel({
      conversational_reply: 'Ngân sách 50.000đ khó đi cùng chương trình cao cấp trọn ngày. Bạn muốn ưu tiên ngân sách hay chương trình trọn ngày?',
      requirement_conflict: ['ngân sách', 'chương trình cao cấp trọn ngày'],
      conversation_delta: { group_size: { action: 'set', value: 10, raw_span: '10 khách' } },
    } as FakeModelAnswer)
    const { json } = await send(id, 'Đoàn 10 khách, ngân sách 50.000đ nhưng muốn chương trình cao cấp trọn ngày')
    expect(json.extraction.conversational_reply).toContain('Bạn muốn ưu tiên')
    expect(json.tour_preference_profiles).toEqual([])
    expect(json.tour_preference_profile).toBeNull()
    expect(json.extraction.is_complete).toBe(false)
  })

  it('a conflict reported without a reply falls back to a sentence that names both criteria and asks', async () => {
    const id = await newSession()
    installFakeModel({
      conversational_reply: '   ',
      requirement_conflict: ['ngân sách', 'chương trình cao cấp'],
      conversation_delta: {},
    } as FakeModelAnswer)
    const { json } = await send(id, 'Ngân sách 50.000đ nhưng muốn chương trình cao cấp')
    expect(json.extraction.conversational_reply).toMatch(/ngân sách và chương trình cao cấp.*ưu tiên/)
    expect(json.tour_preference_profiles).toEqual([])
  })

  it('one criterion is not a conflict: matching runs as usual', async () => {
    const id = await newSession()
    installFakeModel({
      conversational_reply: 'Mình ghi nhận đoàn 10 khách làm gốm.',
      requirement_conflict: ['ngân sách'],
      conversation_delta: {
        group_size: { action: 'set', value: 10, raw_span: '10 khách' },
        craft: { action: 'set', value: ['pottery'], raw_span: 'làm gốm' },
      },
    } as FakeModelAnswer)
    const { json } = await send(id, 'Đoàn 10 khách muốn làm gốm')
    expect(json.tour_preference_profiles.length).toBeGreaterThan(0)
  })
})
