// jade's manual test sheet of 18/12 (AI-Matching-test-cases.xlsx, sheet "Thủ công (UI)"): the Fail rows, as automated
// checks on the v2 brain with every model call failing (rules only), so they run in CI without keys.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import * as sessionsRoute from '@/app/api/ait/sessions/route'
import * as messagesRoute from '@/app/api/ait/sessions/[id]/messages/route'
import * as matchingRoute from '@/app/api/ait/matching/route'
import { ConversationalAiService } from '@/lib/ai/llm-service'
import { noMatchText, nextOptionsView } from '@/app/ai-matching/matching-view'
import { priceCaps } from '@/lib/ait/v2/soft'
import { buildRelaxationSuggestions, requirementReason } from '@/lib/matching/recommendation-service'
import { loadExperiences } from '@/lib/db/seed-loader'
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

describe('TC-UI-09 / TC-UI-11: a no-match names the condition that blocks it, even one kept from an earlier turn', () => {
  it('pottery without Bát Tràng: says every fitting pottery workshop is in Bát Tràng and offers to include it again', async () => {
    // In the seed (as in jade's Supabase snapshot of 15/12) every pottery workshop is in Bát Tràng.
    const result = await chat('Đoàn 10 người muốn làm gốm', 'Không muốn đi Bát Tràng')
    expect(result.message.extraction.changed_slots).toContain('exclusions')
    expect(result.reply).toContain('Mình đã cập nhật không đi làng Bát Tràng')
    expect(result.matching.top_matches).toEqual([])
    const text = noMatchText(result.matching)
    expect(text).toContain('Các xưởng làm gốm phù hợp với đoàn đều ở Bát Tràng, nơi đoàn đã chọn không đi')
    expect(text).not.toContain('Hiện hệ thống đang có các nghề')
    expect(nextOptionsView(result.matching)[0]).toEqual({ label: 'Vẫn đi Bát Tràng', message: 'Vẫn đi Bát Tràng cũng được' })
    expect(nextOptionsView(result.matching).length).toBeLessThanOrEqual(4)
    expect(result.matching.relaxation_suggestions.relaxation_suggestions).toEqual([])
  })
  it('"còn chỗ nào khác?" after every fitting workshop was shown: says they are all above, not "no workshop fits"', async () => {
    const result = await chat('Đoàn 10 người muốn làm gốm', 'còn chỗ nào khác không')
    expect(result.matching.top_matches).toEqual([])
    expect(noMatchText(result.matching)).toContain('Mình đã đưa hết các xưởng phù hợp với yêu cầu này ở trên')
  })
  it('"Vẫn đi Bát Tràng cũng được" (the option) brings Bát Tràng back', async () => {
    const result = await chat('Đoàn 10 người muốn làm gốm', 'Không muốn đi Bát Tràng', 'Vẫn đi Bát Tràng cũng được')
    expect(result.reply).toContain('Bát Tràng')
    expect(result.matching.top_matches.length).toBeGreaterThan(0)
  })
})

describe('TC-UI-32: a craft with no workshop gets at most four tap options, never the list of every craft', () => {
  it('"đèn lồng" is answered "chưa có" and the options are crafts that fit the group', async () => {
    const result = await chat('Đoàn 10 người muốn làm đèn lồng')
    expect(result.reply).toContain('Hiện chưa có xưởng đèn lồng')
    expect(result.matching.top_matches ?? []).toEqual([])
    const options = nextOptionsView(result.matching)
    expect(options.length).toBeGreaterThan(0)
    expect(options.length).toBeLessThanOrEqual(4)
    for (const option of options) expect(option.message).toBe(`Đổi sang nghề ${option.label}`)
  })
  it('tapping an option ("Đổi sang nghề …") searches that craft', async () => {
    const id = await openSession()
    await turn(id, 'Đoàn 10 người muốn làm đèn lồng')
    const options = nextOptionsView((await call(POST_MATCHING, '/api/ait/matching', { session_id: id, suggestions_only: true })).json)
    const next = await turn(id, options[0].message)
    expect(next.reply).toContain(options[0].label)
    expect(next.matching.top_matches.length).toBeGreaterThan(0)
  })
})

describe('TC-UI-20: a group larger than every workshop', () => {
  it('no "we show workshops that take the whole group" line, and no date or distance suggestion', async () => {
    const largest = Math.max(...(await loadExperiences()).map(row => Number(row.max_participants) || 0))
    const result = await chat(`Đoàn ${largest + 15} học sinh muốn tự tay làm`)
    expect(result.reply).not.toContain('nên mình đưa các xưởng nhận đủ đoàn')
    expect(result.matching.top_matches).toEqual([])
    expect(result.matching.relaxation_suggestions.conversation_prompt).toMatch(/chia đoàn|giảm số khách/)
    const criteria = result.matching.relaxation_suggestions.relaxation_suggestions.map((item: Json) => item.criterion)
    expect(criteria).not.toContain('Distance')
    expect(criteria).not.toContain('Dates')
  })
  it('relaxation suggestions only for criteria the Agency set (#23, #24)', async () => {
    expect((await buildRelaxationSuggestions([], { group_size: 10 })).relaxation_suggestions).toEqual([])
    expect((await buildRelaxationSuggestions([], { target_date_or_range: { start_date: '2026-12-25' } })).relaxation_suggestions.map(s => s.criterion)).toEqual(['Dates'])
    expect((await buildRelaxationSuggestions([], { origin: { origin_address: 'Hoàn Kiếm' } })).relaxation_suggestions.map(s => s.criterion)).toEqual(['Distance'])
    expect((await buildRelaxationSuggestions([], { group_size: 60, origin: { origin_address: 'Hoàn Kiếm' }, target_date_or_range: { start_date: '2026-12-25' } }, { largest_group_size: 30 })).relaxation_suggestions).toEqual([])
  })
})

describe('TC-UI-22: the over-budget note names only the cards of the wanted craft', () => {
  it('no "Gợi ý thêm" item of another craft in over_budget', async () => {
    const result = await chat('Đoàn 10 người làm gốm ngân sách dưới 100k')
    const topNames = new Set((result.matching.top_matches as Json[]).map(item => item.experience_name))
    for (const item of (result.matching.over_budget ?? []) as Json[]) expect(topNames.has(item.experience_name)).toBe(true)
  })
})

describe('TC-UI-44: "rẻ"', () => {
  it('"hđ rẻ đi" in a new chat shows cards at once, cheapest first', async () => {
    const result = await chat('hđ rẻ đi')
    expect(result.message.tour_preference_profile).toBeTruthy()
    const cards = result.matching.top_matches as Json[]
    expect(cards.length).toBeGreaterThan(0)
    // "rẻ" ranks (soft ideas never hide a workshop): the cheapest come first, the first one within the cheap cap.
    expect(Number(cards[0].price_per_person)).toBeLessThanOrEqual(150_000)
    const prices = cards.map(card => Number(card.price_per_person))
    expect(prices).toEqual([...prices].sort((a, b) => a - b))
  })
  it('the budget this agency accepted before for "rẻ" (learning loop) is its cheap cap', () => {
    expect(priceCaps(undefined, 200_000)).toEqual({ cheap: 200_000, moderate: 250_000 })
    expect(priceCaps(300_000, 200_000)).toEqual({ cheap: 200_000, moderate: 300_000 })
    expect(priceCaps()).toEqual({ cheap: 150_000, moderate: 250_000 })
    expect(priceCaps(undefined, 5_000)).toEqual({ cheap: 150_000, moderate: 250_000 })
  })
})

describe('TC-UI-19 / TC-UI-23: the instant "Vì sao hợp" answers the group\'s wishes', () => {
  const profile = { hard_constraints: { group_size: 12 }, matching_attributes: [] }
  it('a photo wish on a visit: says so, without praising scenery, and without the capacity form line', () => {
    const reason = requirementReason({ experience_id: 'e', category: 'Sightseeing', max_participants: 30, duration_minutes: 60 }, profile, { wishes: { photo: true } })
    expect(reason).toContain('chụp ảnh')
    expect(reason).not.toMatch(/đẹp/)
    expect(reason).not.toContain('tối đa 30')
  })
  it('take-home only when the experience says so', () => {
    expect(requirementReason({ experience_id: 'e', category: 'Workshop/Hands-on', description: 'Có sản phẩm mang về cho khách.', max_participants: 20 }, profile, { wishes: { take_home: true } })).toContain('mang về')
    expect(requirementReason({ experience_id: 'e', category: 'Sightseeing', description: 'Xem nghệ nhân làm.', max_participants: 20 }, profile, { wishes: { take_home: true } })).not.toContain('mang về')
  })
})

describe('TC-UI-41: no chat text in the logs', () => {
  it('a whole conversation logs stages and counts, never what the Agency wrote', async () => {
    const lines: string[] = []
    for (const level of ['debug', 'info', 'warn', 'error', 'log'] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => { lines.push(args.map(String).join(' ')) })
    }
    const marker = 'Zyxwvut'
    await chat(`Đoàn 12 người công ty ${marker} muốn làm gốm, liên hệ 0912345678`, `thêm ${marker} chụp ảnh đẹp`, 'ngân sách 300k')
    expect(lines.length).toBeGreaterThan(0)
    expect(lines.join('\n')).not.toContain(marker)
    expect(lines.join('\n')).not.toContain('0912345678')
  })
})

describe('jade 18/12, after the sheet: "Bỏ hết đi" and cards shown again after two answers', () => {
  it('"Bỏ hết đi, cho t xem mấy cái hay hay" forgets pottery and suggests workshops of several crafts', async () => {
    const result = await chat('Đoàn 10 người muốn làm gốm', 'Bỏ hết đi, cho t xem mấy cái hay hay')
    expect(result.message.extraction.new_request).toBe(true)
    const crafts = new Set((result.matching.top_matches as Json[]).map(card => card.craft_preference))
    expect(crafts.size).toBeGreaterThan(1)
  })
  it('"Bỏ hết đi" alone says the earlier requirements are dropped', async () => {
    const result = await chat('Đoàn 10 người muốn làm gốm', 'Bỏ hết đi')
    expect(result.reply).toContain('Mình đã bỏ hết các yêu cầu trước')
  })
  it('only the cards of the last two answers are skipped by "còn chỗ nào khác"', async () => {
    const id = await openSession()
    const first = await turn(id, 'Đoàn 10 người muốn làm gốm')
    const firstIds = (first.matching.top_matches as Json[]).map(card => card.experience_id)
    expect(firstIds.length).toBeGreaterThan(0)
    const more = async () => {
      const message = (await call(POST_MESSAGES, `/api/ait/sessions/${id}/messages`, { sender: 'Agency', text: 'còn chỗ nào khác' }, { id })).json
      return (await call(POST_MATCHING, '/api/ait/matching', { session_id: id, tour_preference_profile: message.tour_preference_profile })).json
    }
    const second = await more()
    expect(second.top_matches as Json[]).toEqual([])
    for (const card of second.top_matches as Json[]) expect(firstIds).not.toContain(card.experience_id)
    await more()
    // The 4th answer: the 1st is no longer one of the last two, so its cards may come back.
    const fourth = await more()
    expect((fourth.top_matches as Json[]).map(card => card.experience_id)).toContain(firstIds[0])
  })
  it('withShownTurn keeps two answers, an answer without cards included', async () => {
    const { withShownTurn, recentShownIds } = await import('@/lib/ait/recent-shown')
    let turns = withShownTurn(undefined, ['a', 'b'])
    turns = withShownTurn(turns, [])
    expect(recentShownIds(turns)).toEqual(['a', 'b'])
    turns = withShownTurn(turns, ['c'])
    expect(recentShownIds(turns)).toEqual(['c'])
  })
})

describe('jade 18/12, "đổi cho t hoạt động nào vui vui đi": the reply says what is looked for, never a bare stock line', () => {
  it('a vague change after a group gives a reply that names the group', async () => {
    const result = await chat('Đoàn 20 người đi làng nghề', 'đổi cho t hoạt động nào vui vui đi')
    const reply = result.message.extraction.conversational_reply as string
    expect(reply).not.toBe('Mình tìm theo yêu cầu của đoàn.')
    expect(reply.length).toBeGreaterThan(30)
  })
  it('searchFallback names what was asked, or offers a few easy workshops', async () => {
    const { searchFallback } = await import('@/lib/ait/v2/brain')
    const { loadConversationState } = await import('@/lib/ai/conversation-store')
    const empty = await loadConversationState('none-' + Date.now())
    expect(searchFallback({ ...empty, group_size: 20 })).toBe('Mình tìm các trải nghiệm cho 20 khách nhé.')
    expect(searchFallback(empty)).toBe('Mình gợi ý vài trải nghiệm làng nghề dễ tham gia để bạn xem thử nhé.')
  })
})
