// jade 22/12 (Ghép tour AI on the web): in-scope messages the rules could not answer. A general question returned the
// platform-scope guidance word for word; "đi buổi tối được ko" got the group-size line again; a safety question about
// children searched instead of answering; "có gì mà tận 120k" was read as a budget. With no model the rules answer;
// with a model the writer answers from the workshops' facts, and an answer that invents a number is refused.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import * as sessionsRoute from '@/app/api/ait/sessions/route'
import * as messagesRoute from '@/app/api/ait/sessions/[id]/messages/route'
import { ConversationalAiService } from '@/lib/ai/llm-service'
import { resetAiRateLimiter } from '@/lib/ai/ai-rate-limit'
import { loadConversationState } from '@/lib/ai/conversation-store'
import { installFakeModel, restoreRealClients } from '../helpers/ait-fake-clients'
import { queryKnowledgeBase, knowledgeAnswerVi } from '@/lib/ai/knowledge-base'
import { answerProblem } from '@/lib/ait/v2/answer'

type Handler = (request: never, context?: never) => Promise<Response>
const POST_SESSIONS = (sessionsRoute as unknown as { POST: Handler }).POST
const POST_MESSAGES = (messagesRoute as unknown as { POST: Handler }).POST

async function call(handler: Handler, path: string, body: unknown, params?: Record<string, string>) {
  const request = new Request(`http://localhost:3000${path}`, { method: 'POST', headers: { cookie: 'hab_demo_account=agency', 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return (await handler(request as never, (params ? { params } : undefined) as never)).json() as Promise<Record<string, any>>
}
async function chat(...texts: string[]) {
  const id = (await call(POST_SESSIONS, '/api/ait/sessions', {})).session_id as string
  let last: Record<string, any> = {}
  for (const text of texts) last = await call(POST_MESSAGES, `/api/ait/sessions/${id}/messages`, { sender: 'Agency', text }, { id })
  return { id, message: last, reply: String(last.extraction?.conversational_reply ?? ''), searched: Boolean(last.tour_preference_profile) }
}
const modelOff = () => ConversationalAiService.setClients({ isConfigured: () => true, runChat: async () => ({ success: false }), fallbackModel: 'x' } as any, { isConfigured: () => false } as any)

beforeEach(() => { resetAiRateLimiter(); demoRepository().reset() })
afterEach(() => { restoreRealClients(); vi.restoreAllMocks() })

describe('rules only (no model)', () => {
  beforeEach(modelOff)
  it('"có hoạt động nào trong nội thành hà nội không" suggests workshops, never the scope guidance', async () => {
    for (const text of ['có hoạt động nào trong nội thành hà nội không', 'có hoạt động nào thú vị cho ngừoi nước ngoài không']) {
      const result = await chat(text)
      expect(result.reply).not.toMatch(/TUYỆT ĐỐI|NỀN TẢNG|suggest 100%/)
      expect(result.searched).toBe(true)
    }
  })
  it('"đi buổi tối được ko" is answered about the hours, and the group-size line is not repeated', async () => {
    const result = await chat('đoàn 25 người muốn làm gốm', 'đi buổi tối được ko')
    expect(result.searched).toBe(false)
    expect(result.reply).toMatch(/buổi tối|khung giờ/)
    expect(result.reply).not.toMatch(/chia đoàn/)
  })
  it('a safety question about children is answered, not searched, and nothing is saved from it', async () => {
    const result = await chat('trẻ em mà khâu nón lá có nguy hiểm tính mạng ko')
    expect(result.searched).toBe(false)
    expect(result.reply).toMatch(/an toàn/)
    expect(result.reply).toMatch(/Chat với xưởng/)
    const state = await loadConversationState(result.id)
    expect(state.crafts ?? []).toEqual([])
  })
  it('"có gì mà tận 120k" is a question about the price, not a budget of 120.000', async () => {
    const result = await chat('xem nghệ nhân chạm khắc gỗ có gì mà tận 120k')
    expect(result.searched).toBe(false)
    expect((await loadConversationState(result.id)).budget_per_person).toBeUndefined()
  })
  it('the scope item has a text written for the Agency, and a word shared by chance answers nothing', () => {
    const scope = queryKnowledgeBase('hoạt động ngoài trời trekking')[0]
    expect(knowledgeAnswerVi(scope)).not.toMatch(/TUYỆT ĐỐI|suggest/)
    expect(queryKnowledgeBase('có hoạt động nào trong nội thành hà nội không', { topicOnly: true }).map(item => item.id)).not.toContain('platform_scope_and_boundary')
  })
})

describe('with the writing model', () => {
  it('answers a wish the rules call out of scope (a pregnant guest) from the facts', async () => {
    installFakeModel(messages => (messages[0].content.includes('cau_hoi')
      ? { answer: 'Với khách đang mang thai, bạn nên chọn hoạt động ngồi, thời lượng ngắn và hỏi xưởng trước về chỗ nghỉ.', search: false, out_of_scope: false }
      : { intent: 'out_of_scope' }))
    const result = await chat('phụ nữ đang mang thai cần tịnh dưỡng thì sao')
    expect(result.reply).toContain('mang thai')
    expect(result.reply).not.toMatch(/chỉ hỗ trợ tìm/)
  })
  it('refuses an answer that invents a number; the rule answer stays', async () => {
    installFakeModel(messages => (messages[0].content.includes('cau_hoi') ? { answer: 'Trẻ từ 3 tuổi làm được, rất an toàn 99%.', search: false } : {}))
    const result = await chat('trẻ em mà khâu nón lá có nguy hiểm tính mạng ko')
    expect(result.reply).not.toContain('99')
    expect(result.reply).toMatch(/Chat với xưởng/)
    expect(answerProblem('Giá chỉ 99.000 ₫ thôi.', { xuong: [] })).toBeDefined()
  })
})

describe('jade 22/12: "t muốn hoạt động dưới 200k 1 người"', () => {
  it('"1 người" after an amount means per person, not a group of one', async () => {
    const { parseTurn } = await import('@/lib/ait/v2/parse')
    const parsed = parseTurn('t muốn hoạt động dưới 200k 1 người', new Date())
    expect(parsed.groupSize).toBeUndefined()
    expect(parsed.budget).toEqual({ amount: 200000, scope: 'per_person' })
    expect(parseTurn('đoàn 1 người', new Date()).groupSize).toBe(1)
  })
})
