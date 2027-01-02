// jade 1/1/2027: "đón ở cầu giấy, chỉ đường đi" after nón lá cards ran a new search and talked about workshops in Cầu Giấy.
// A request for the way is answered with the way from the pickup to the villages suggested, with no search and no model.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import * as sessionsRoute from '@/app/api/ait/sessions/route'
import * as messagesRoute from '@/app/api/ait/sessions/[id]/messages/route'
import { ConversationalAiService } from '@/lib/ai/llm-service'
import { resetAiRateLimiter } from '@/lib/ai/ai-rate-limit'
import { loadConversationState, saveConversationState } from '@/lib/ai/conversation-store'
import { loadExperiences, loadVillages } from '@/lib/db/seed-loader'
import { restoreRealClients } from '../helpers/ait-fake-clients'
import { messageOutcome } from '@/app/ai-matching/matching-view'

type Handler = (request: never, context?: never) => Promise<Response>
const POST_SESSIONS = (sessionsRoute as unknown as { POST: Handler }).POST
const POST_MESSAGES = (messagesRoute as unknown as { POST: Handler }).POST
async function call(handler: Handler, path: string, body: unknown, params?: Record<string, string>) {
  const request = new Request(`http://localhost:3000${path}`, { method: 'POST', headers: { cookie: 'hab_demo_account=agency', 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return (await handler(request as never, (params ? { params } : undefined) as never)).json() as Promise<Record<string, any>>
}
const runChat = vi.fn(async () => ({ success: false }))

/** A conversation whose last answer showed one card in each of these villages. */
async function shown(villages: string[], first = 'nón lá, 10 khách, tự tay làm') {
  const id = (await call(POST_SESSIONS, '/api/ait/sessions', {})).session_id as string
  const say = (text: string) => call(POST_MESSAGES, `/api/ait/sessions/${id}/messages`, { sender: 'Agency', text }, { id })
  await say(first)
  const [rows, places] = await Promise.all([loadExperiences(), loadVillages()])
  const ids = villages.map(name => rows.find(row => row.village_id === places.find(place => place.name.includes(name))!.village_id)!.experience_id)
  await saveConversationState(id, { ...(await loadConversationState(id)), last_shown_experience_ids: ids })
  runChat.mockClear()
  return { id, say }
}
const names = (last: Record<string, any>, suggested = false) => (last.extraction?.tour?.stops ?? []).filter((stop: any) => stop.suggested === suggested).map((stop: any) => stop.key)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-14T03:00:00Z') })
  resetAiRateLimiter(); demoRepository().reset()
  ConversationalAiService.setClients({ isConfigured: () => true, runChat, fallbackModel: 'x' } as any, { isConfigured: () => false } as any)
})
afterEach(() => { restoreRealClients(); vi.useRealTimers() })

describe('asking for the way after suggestions', () => {
  it('"đón ở cầu giấy, chỉ đường đi" gives the way from Cầu Giấy to the suggested village', async () => {
    const { id, say } = await shown(['Chuông', 'Chuông'])
    const last = await say('đón ở cầu giấy, chỉ đường đi')
    expect(last.tour_preference_profile).toBeNull() // no new search
    expect(names(last)).toEqual(['chuông'])
    expect(last.extraction.tour.origin).toBe('Cầu Giấy')
    expect(last.extraction.conversational_reply).toMatch(/Từ Cầu Giấy đến .*Chuông.*km.*phút/)
    expect(last.extraction.follow_up_text).toBe('')
    expect(runChat).not.toHaveBeenCalled()
    const state = await loadConversationState(id)
    expect(state.origin).toBe('Cầu Giấy')
    expect(state.group_size).toBe(10)
    expect(messageOutcome({ ok: true, status: 201, body: last } as any)).toMatchObject({ kind: 'answer', tour: { origin: 'Cầu Giấy' } })
  })
  it.each(['chỉ đường', 'chi duong di', 'đường đi thế nào', 'đi như nào', 'từ Cầu Giấy đến đó đi thế nào', 'cho xem bản đồ đường đi', 'lộ trình ra sao'])('"%s" is a request for the way', async text => {
    const { say } = await shown(['Chuông'])
    expect(names(await say(text))).toEqual(['chuông'])
  })
  it('keeps the pickup already given', async () => {
    const { say } = await shown(['Chuông'], 'nón lá, 10 khách, đón ở Hà Đông')
    expect((await say('chỉ đường đi')).extraction.tour.origin).toBe('Hà Đông')
  })
  it('with no pickup it starts from Hoàn Kiếm and says so; an unknown pickup is said too', async () => {
    const { say } = await shown(['Chuông'])
    expect((await say('chỉ đường đi')).extraction.conversational_reply).toMatch(/chưa cho.*điểm đón.*Hoàn Kiếm/)
    expect((await say('đón ở Hải Phòng, chỉ đường đi')).extraction.conversational_reply).toMatch(/chưa nhận ra.*điểm đón.*Hoàn Kiếm/)
  })
  it('several villages: the first one, the others can be added; a named village or "3 làng này" wins', async () => {
    const { say } = await shown(['Bát Tràng', 'Vạn Phúc', 'Chuông'])
    const first = await say('đón ở cầu giấy, chỉ đường đi')
    expect(names(first)).toEqual(['bát tràng'])
    expect(names(first, true)).toEqual(['vạn phúc', 'chuông'])
    expect(names(await say('chỉ đường đến Vạn Phúc'))).toEqual(['vạn phúc'])
    expect(names(await say('chỉ đường đến cả 3 làng này'))).toEqual(['bát tràng', 'vạn phúc', 'chuông'])
  })
  it('a named village needs no card', async () => {
    const { say } = await shown([])
    expect(names(await say('chỉ đường từ Cầu Giấy đến Quất Động'))).toEqual(['quất động'])
  })
})

describe('not a request for the way', () => {
  it('nothing suggested yet: searches, and says how to get the way', async () => {
    const id = (await call(POST_SESSIONS, '/api/ait/sessions', {})).session_id as string
    const last = await call(POST_MESSAGES, `/api/ait/sessions/${id}/messages`, { sender: 'Agency', text: 'đón ở cầu giấy, chỉ đường đi' }, { id })
    expect(last.extraction.tour).toBeUndefined()
    expect(last.tour_preference_profile).not.toBeNull()
    expect(last.extraction.conversational_reply).toMatch(/chỉ đường/)
  })
  it.each(['đoàn 20 người làm gốm, đón ở cầu giấy, chỉ đường đi', 'không cần chỉ đường đâu', 'đường đi có vào được xe lăn không', 'chi phí đường đi bao nhiêu', 'đón ở cầu giấy'])('"%s"', async text => {
    const { say } = await shown(['Chuông'])
    expect((await say(text)).extraction.tour).toBeUndefined()
  })
})
