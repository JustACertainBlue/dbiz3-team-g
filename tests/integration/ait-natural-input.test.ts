import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import { resetAiRateLimiter } from '@/lib/ai/ai-rate-limit'
import { loadConversationState } from '@/lib/ai/conversation-store'
import { buildSystemPrompt } from '@/lib/ai/prompt-templates'
import { validateConversationDelta } from '@/lib/ait/conversation-delta'
import { emptyConversationState } from '@/lib/ait/conversation-state'
import * as sessionsRoute from '@/app/api/ait/sessions/route'
import * as messagesRoute from '@/app/api/ait/sessions/[id]/messages/route'
import { installFakeModel, restoreRealClients, type FakeModelAnswer } from '../helpers/ait-fake-clients'
import { useBrainV1 } from '../helpers/brain-v1'

useBrainV1()

// Mục 7 at code level: the model reads natural input, the server only checks the shape of what it returns.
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

describe('budget {amount, scope} in the delta', () => {
  const validate = (budget: unknown, text: string) =>
    validateConversationDelta({ budget: { action: 'set', value: budget, raw_span: text } }, text, [], emptyConversationState())

  it.each([
    [{ amount: 200000, scope: 'per_person' }, '200k/khách'],
    [{ amount: 1500000, scope: 'group_total' }, 'một triệu rưỡi cho cả đoàn'],
    [{ amount: 200000000, scope: 'per_person' }, '200tr'],
    [{ amount: 1500000, scope: 'per_person' }, 'ngân sách 1.500.000'],
  ])('accepts %j however the Agency wrote it', (budget, text) => {
    const result = validate(budget, text)
    expect(result.rejected).toEqual([])
    expect(result.accepted.budget?.value).toEqual(budget)
  })

  it.each([
    [{ amount: 0, scope: 'per_person' }],
    [{ amount: -5, scope: 'per_person' }],
    [{ amount: Number.NaN, scope: 'per_person' }],
    [{ amount: '200000', scope: 'per_person' }],
    [{ amount: 200000, scope: 'total' }],
    [200000],
  ])('rejects %j', budget => {
    const result = validate(budget, 'ngân sách 200k')
    expect(result.accepted.budget).toBeUndefined()
    expect(result.rejected.length).toBe(1)
  })
})

describe('natural input at turn level', () => {
  beforeEach(() => { demoRepository().reset(); resetAiRateLimiter() })
  afterEach(() => { vi.restoreAllMocks(); restoreRealClients(); resetAiRateLimiter() })

  it('a group total is divided by the group size on the server, and again when the size arrives later', async () => {
    const id = await newSession()
    installFakeModel({
      conversational_reply: 'Mình ghi nhận ngân sách của đoàn.',
      conversation_delta: { budget: { action: 'set', value: { amount: 1500000, scope: 'group_total' }, raw_span: 'một triệu rưỡi cho cả đoàn' } },
    })
    await send(id, 'một triệu rưỡi cho cả đoàn')
    let state = await loadConversationState(id)
    expect(state.budget_amount).toBe(1500000)
    expect(state.budget_basis).toBe('group_total')
    expect(state.budget_per_person).toBeUndefined()

    installFakeModel({
      conversational_reply: 'Đoàn 20 người nhé.',
      conversation_delta: { group_size: { action: 'set', value: 20, raw_span: '20 khách' } },
    })
    await send(id, 'đoàn 20 khách')
    state = await loadConversationState(id)
    expect(state.budget_per_person).toBe(75000)
  })

  it('a per-person budget in any written form is stored as the amount the model read', async () => {
    const id = await newSession()
    installFakeModel({
      conversational_reply: 'Ghi nhận ngân sách.',
      conversation_delta: { budget: { action: 'set', value: { amount: 1500000, scope: 'per_person' }, raw_span: '1.500.000' } },
    })
    const { json } = await send(id, 'ngân sách 1.500.000')
    expect(json.extraction.tour_context.budget?.max_per_person).toBe(1500000)
    expect((await loadConversationState(id)).budget_per_person).toBe(1500000)
  })

  it('a craft outside the catalog list is asked about: unsupported_craft, no filter, no "no experience" text', async () => {
    const id = await newSession()
    installFakeModel({
      conversational_reply: 'Bạn muốn nói gốm phải không?',
      unsupported_craft: { phrase: 'lam gôm', closest: 'pottery' },
      conversation_delta: {},
    } as FakeModelAnswer)
    const { status, json } = await send(id, 'lam gôm')
    expect(status).toBe(201)
    expect(json.extraction.conversational_reply).toBe('Bạn muốn nói gốm phải không?')
    expect(json.extraction.conversational_reply).not.toMatch(/chưa có trải nghiệm|không có trải nghiệm/i)
    expect(json.tour_preference_profiles).toEqual([])
    const state = await loadConversationState(id)
    expect(state.craft).toBeUndefined()
    expect(state.craft_no_data).toBeFalsy()
  })

  it('other details of the same turn are still recorded while the craft is asked about', async () => {
    const id = await newSession()
    installFakeModel({
      conversational_reply: 'Bạn muốn nói gốm?',
      unsupported_craft: { phrase: 'gôm', closest: 'pottery' },
      conversation_delta: { group_size: { action: 'set', value: 20, raw_span: '20 khách' } },
    } as FakeModelAnswer)
    await send(id, 'đoàn 20 khách muốn làm gôm')
    const state = await loadConversationState(id)
    expect(state.group_size).toBe(20)
    expect(state.craft).toBeUndefined()
  })

  it('when the model wrote no reply, the question still names the closest craft', async () => {
    const id = await newSession()
    installFakeModel({
      conversational_reply: '',
      unsupported_craft: { phrase: 'lam gôm', closest: 'pottery' },
      conversation_delta: {},
    } as FakeModelAnswer)
    const { json } = await send(id, 'lam gôm')
    expect(json.extraction.conversational_reply).toContain('Bạn muốn nói')
    expect(json.extraction.conversational_reply).toContain('gốm')
  })

  it('a suggested craft that is not in the catalog list is dropped, and a phrase the Agency never wrote is ignored', async () => {
    const id = await newSession()
    installFakeModel({
      conversational_reply: 'Bạn muốn nói nghề nào?',
      unsupported_craft: { phrase: 'tò he', closest: 'balloon-twisting' },
      conversation_delta: {},
    } as FakeModelAnswer)
    const first = await send(id, 'tò he')
    expect(first.json.extraction.conversational_reply).toBe('Bạn muốn nói nghề nào?')
    expect(first.json.tour_preference_profiles).toEqual([])

    const id2 = await newSession()
    installFakeModel({
      conversational_reply: 'Mình ghi nhận yêu cầu.',
      unsupported_craft: { phrase: 'chạm khắc đá', closest: 'woodcarving' },
      conversation_delta: { craft: { action: 'set', value: ['pottery'], raw_span: 'làm gốm' } },
    } as FakeModelAnswer)
    const second = await send(id2, 'đoàn muốn làm gốm')
    expect(second.json.tour_preference_profiles.length).toBeGreaterThan(0)
    expect((await loadConversationState(id2)).craft).toBe('pottery')
  })

  it('the state-update prompt asks for budget {amount, scope} and unsupported_craft, and holds no craft or budget word list', () => {
    const prompt = buildSystemPrompt()
    expect(prompt).toContain('"unsupported_craft"')
    expect(prompt).toContain('"scope"')
    expect(prompt).not.toContain('"budget_per_person": {')
    expect(prompt).not.toContain('the catalog check will report no matching experience')
  })
})
