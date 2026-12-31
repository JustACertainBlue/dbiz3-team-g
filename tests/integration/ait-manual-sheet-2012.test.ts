// Hoàng's manual test sheet of 20/12 (Test-case-AI-Hoang-nhap-20-12.xlsx, tab "Hoàng"): the Fail rows, as automated
// checks on the v2 brain with every model call failing (rules only), so they run in CI without keys.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import * as sessionsRoute from '@/app/api/ait/sessions/route'
import * as messagesRoute from '@/app/api/ait/sessions/[id]/messages/route'
import * as matchingRoute from '@/app/api/ait/matching/route'
import { ConversationalAiService } from '@/lib/ai/llm-service'
import { noMatchText, matchingNotices } from '@/app/ai-matching/matching-view'
import { ADDITIONAL_SUGGESTION_INSTRUCTION } from '@/app/ai-matching/suggestion-prompt'
import { restoreRealClients } from '../helpers/ait-fake-clients'
import { resetAiRateLimiter } from '@/lib/ai/ai-rate-limit'
import { addVillageCovers } from '../helpers/village-covers'

type Handler = (request: never, context?: never) => Promise<Response>
type Json = Record<string, any>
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
  return { status: response.status, json: await response.json() as Json }
}
const openSession = async () => (await call(POST_SESSIONS, '/api/ait/sessions', {})).json.session_id as string
async function turn(sessionId: string, text: string) {
  const message = (await call(POST_MESSAGES, `/api/ait/sessions/${sessionId}/messages`, { sender: 'Agency', text }, { id: sessionId })).json
  const profile = message.tour_preference_profile
  // Like the page: after a change, cards shown earlier may fit again (include_shown).
  const changed = message.extraction?.changed_slots
  const includeShown = Array.isArray(changed) && changed.length > 0
  const matching = profile
    ? (await call(POST_MATCHING, '/api/ait/matching', { session_id: sessionId, tour_preference_profile: profile, ...(includeShown ? { include_shown: true } : {}) })).json
    : (await call(POST_MATCHING, '/api/ait/matching', { session_id: sessionId, suggestions_only: true })).json
  return { message, matching, reply: [message.extraction?.conversational_reply, message.extraction?.follow_up_text].filter(Boolean).join(' ') }
}
async function chat(...texts: string[]) {
  const id = await openSession()
  let last: Awaited<ReturnType<typeof turn>> | undefined
  for (const text of texts) last = await turn(id, text)
  return last!
}

beforeEach(() => {
  // Many turns from one Agency in one file: the per-Agency AI rate limit is not what is tested here.
  resetAiRateLimiter()
  demoRepository().reset()
  addVillageCovers(demoRepository())
  // No model answers: the rules alone must give these replies (AC-AIT-FAIL, #38).
  ConversationalAiService.setClients({ isConfigured: () => true, runChat: async () => ({ success: false }), fallbackModel: 'x' } as any, { isConfigured: () => false } as any)
})
afterEach(() => {
  restoreRealClients()
  vi.restoreAllMocks()
})

const price = (item: Json) => Math.ceil(Number(item.effective_price_per_person ?? item.price_per_person))

describe('AI-04: a budget written "150.000đ" (no space before đ) filters the cards', () => {
  for (const text of ['Đoàn 10 người, tối đa 150.000đ mỗi khách', 'Đoàn 10 người, tối đa 150000đ mỗi khách', 'Đoàn 10 người, tối đa 150.000 vnđ mỗi khách']) {
    it(text, async () => {
      const result = await chat(text)
      expect(result.message.extraction.tour_context.budget_per_person ?? result.message.tour_preference_profile?.hard_constraints?.max_budget_per_person).toBe(150000)
      expect(result.reply).toContain('150.000')
      const top = result.matching.top_matches as Json[]
      // Within the 20% tolerance, and every card over the budget is named in the notes.
      for (const item of top) expect(price(item)).toBeLessThanOrEqual(180000)
      const over = new Set(((result.matching.over_budget ?? []) as Json[]).map(item => item.experience_name))
      for (const item of top.filter(item => price(item) > 150000)) expect(over.has(item.experience_name)).toBe(true)
    })
  }
})

describe('AI-12: tapping a "Gợi ý thêm" line works without the language model', () => {
  it('answers 201 with a profile, and the matching shows the selected experience first', async () => {
    const id = await openSession()
    const first = await turn(id, 'Đoàn 10 khách làm gốm ngày 27/12/2026, 300k mỗi người')
    const extra = (first.matching.additional_suggestions ?? []) as Json[]
    const selected = extra[0] ?? (await loadAnyOtherCraft(first.matching))
    const response = await call(POST_MESSAGES, `/api/ait/sessions/${id}/messages`, {
      sender: 'Agency',
      text: `Tìm hiểu thêm về ${selected.experience_name}`,
      selected_experience_id: selected.experience_id,
      additional_context: ADDITIONAL_SUGGESTION_INSTRUCTION,
    }, { id })
    expect(response.status).toBe(201)
    expect(response.json.error_code).toBeUndefined()
    expect(response.json.extraction.conversational_reply).toContain(selected.experience_name)
    const profile = response.json.tour_preference_profiles?.[0]?.profile ?? response.json.tour_preference_profile
    expect(profile).toBeTruthy()
    const matching = await call(POST_MATCHING, '/api/ait/matching', { session_id: id, tour_preference_profile: profile, selected_experience_id: selected.experience_id })
    expect(matching.status).toBe(200)
    expect(matching.json.top_matches[0].experience_id).toBe(selected.experience_id)
  })
})

async function loadAnyOtherCraft(matching: Json): Promise<Json> {
  const shown = new Set((matching.top_matches as Json[]).map(item => item.experience_id))
  const { loadExperiences } = await import('@/lib/db/seed-loader')
  const row = (await loadExperiences()).find(item => !shown.has(item.experience_id) && /tre|mây/i.test(String(item.name)))!
  return { experience_id: row.experience_id, experience_name: row.name }
}

describe('AI-10: a real craft village that has no workshop on the platform is named before other suggestions', () => {
  it('"làng gốm Chu Đậu": says there is no Chu Đậu workshop yet, then shows pottery elsewhere', async () => {
    const result = await chat('Tôi muốn đưa 10 khách đến làng gốm Chu Đậu')
    expect(result.reply).toMatch(/^Hiện chưa có xưởng ở làng Chu Đậu/)
    expect(result.reply).toContain('gốm')
    expect(result.matching.top_matches.length).toBeGreaterThan(0)
  })
  it('an unknown "làng X" is not silently dropped', async () => {
    const result = await chat('Đoàn 12 người muốn đi làng Phù Lãng làm gốm')
    expect(result.reply).toContain('chưa có xưởng ở làng Phù Lãng')
  })
  it('a village on the platform is still searched as before', async () => {
    const result = await chat('Đoàn 10 người đi Bát Tràng làm gốm')
    expect(result.reply).not.toContain('chưa có xưởng ở làng')
  })
})

describe('AI-06: a date already past is said, not searched as "kín lịch"', () => {
  it('"ngày 01/12/2026" on 20/12/2026: says it has passed and asks for another day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-20T03:00:00Z'))
    try {
      const result = await chat('Đoàn 10 người làm gốm ngày 01/12/2026')
      expect(result.reply).toContain('Ngày 01/12/2026 đã qua')
      expect(result.message.extraction.follow_up_text).toBe('Đoàn dự kiến đi ngày nào?')
      expect(result.message.extraction.tour_context.target_date_or_range).toBeUndefined()
      expect(JSON.stringify(result.matching)).not.toContain('kín lịch')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('AI-13: a question about a shown workshop is answered from its profile', () => {
  it('parking for a 45-seat coach: the workshop\'s "Đỗ xe" note, not its address', async () => {
    const id = await openSession()
    const first = await turn(id, 'Đoàn 10 người muốn làm lụa')
    const top = (first.matching.top_matches as Json[])[0]
    demoRepository().update('provider_profiles', row => row.provider_id === top.provider_id, { parking_note: 'Xe 29 và 45 chỗ đỗ bãi xe đầu làng, đi bộ khoảng 5 phút.' })
    const parking = await turn(id, 'Chỗ này có bãi đỗ xe 45 chỗ không?')
    expect(parking.reply).toContain('Xe 29 và 45 chỗ đỗ bãi xe đầu làng')
    const lunch = await turn(id, 'Có chỗ ăn trưa cho đoàn không?')
    expect(lunch.reply).toContain('chưa có')
    expect(lunch.reply).toContain('Chat với xưởng')
  })
})

describe('AI-14: a budget that cannot buy what is asked is pointed out, with no cards', () => {
  it('50.000đ a head and "cao cấp trọn ngày"', async () => {
    const result = await chat('Đoàn 10 người, ngân sách 50.000đ mỗi người nhưng muốn chương trình cao cấp trọn ngày')
    expect(result.reply).toContain('50.000')
    expect(result.reply).toMatch(/cao cấp|trọn ngày/)
    expect(result.reply).toMatch(/ưu tiên/)
    expect(result.message.tour_preference_profile).toBeNull()
  })
})

describe('AI-22: "Vì sao hợp" is asked to answer the photo wish', () => {
  it('the reason job carries the wish as a group wish and as a criterion', async () => {
    const id = await openSession()
    const message = (await call(POST_MESSAGES, `/api/ait/sessions/${id}/messages`, { sender: 'Agency', text: '12 người muốn chỗ để chụp ảnh' }, { id })).json
    const matching = (await call(POST_MATCHING, '/api/ait/matching', { session_id: id, tour_preference_profile: message.tour_preference_profile, defer_reasons: true })).json
    expect(matching.top_matches.length).toBeGreaterThan(0)
    const { loadConversationState } = await import('@/lib/ai/conversation-store')
    const job = ((await loadConversationState(id)).pending_reason_job as Json)?.job as Json
    expect(JSON.stringify(job.requirements.group_wishes)).toContain('chụp ảnh')
    expect(job.criteria.map((item: Json) => item.label).join(' ')).toContain('chụp ảnh')
  })
})

describe('AI-17: the message sent to the workshop carries the group from the conversation', () => {
  // The dates in the messages are future dates on the day of the sheet, so the clock stays on that day.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-20T03:00:00Z'))
  })
  afterEach(() => { vi.useRealTimers() })
  it('Chat and Request Quote name the latest group size and date, after a change mid-way', async () => {
    const id = await openSession()
    await turn(id, 'Đoàn 10 người làm gốm ngày 27/12/2026')
    const last = await turn(id, 'đổi thành 12 người, đi ngày 28/12/2026')
    const experienceId = (last.matching.top_matches as Json[])[0].experience_id
    const CHAT = (await import('@/app/api/ait/sessions/[id]/chat/route') as unknown as { POST: Handler }).POST
    const QUOTE = (await import('@/app/api/ait/sessions/[id]/quote/route') as unknown as { POST: Handler }).POST
    const chatResult = await call(CHAT, `/api/ait/sessions/${id}/chat`, { experience_id: experienceId }, { id })
    expect(chatResult.status).toBe(200)
    await call(QUOTE, `/api/ait/sessions/${id}/quote`, { experience_id: experienceId }, { id })
    const texts = demoRepository().all('chat_messages').filter(row => row.experience_id === experienceId).map(row => String(row.text))
    const chatText = texts.find(text => text.startsWith('Xin chào'))!
    const quoteText = texts.find(text => text.startsWith('Yêu cầu báo giá'))!
    for (const text of [chatText, quoteText]) {
      expect(text).toContain('12 khách')
      expect(text).toContain('28/12/2026')
      expect(text).not.toContain('10 khách')
    }
  })
})

describe('AI-14 follow-up: the Agency picks what comes first', () => {
  it('"ưu tiên chương trình cao cấp" drops the budget and searches', async () => {
    const result = await chat('Đoàn 10 người, ngân sách 50.000đ mỗi người nhưng muốn chương trình cao cấp trọn ngày', 'ưu tiên chương trình cao cấp')
    expect(result.message.extraction.tour_context.budget_per_person).toBeUndefined()
    expect(result.message.tour_preference_profile).toBeTruthy()
  })
})
