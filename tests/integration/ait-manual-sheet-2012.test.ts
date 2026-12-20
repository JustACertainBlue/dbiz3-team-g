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
