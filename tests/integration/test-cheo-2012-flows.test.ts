import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import * as sessionsRoute from '@/app/api/ait/sessions/route'
import * as messagesRoute from '@/app/api/ait/sessions/[id]/messages/route'
import * as matchingRoute from '@/app/api/ait/matching/route'
import * as chatRoute from '@/app/api/ait/sessions/[id]/chat/route'
import { ADDITIONAL_SUGGESTION_INSTRUCTION } from '@/app/ai-matching/suggestion-prompt'
import { saveConversationState, loadConversationState } from '@/lib/ai/conversation-store'
import { prepareReasonJob, reasonFromRaw } from '@/lib/matching/recommendation-service'
import { updateProviderProfile } from '@/lib/prf/provider-service'
import { deleteExperience } from '@/lib/prf/experience-service'
import { loadExperiences } from '@/lib/db/seed-loader'
import { providerSession } from '../prf/helpers/mockSession'
import { installFailingModel, restoreRealClients } from '../helpers/ait-fake-clients'

// Cross-team test 20/12/2026: the Fail cases fixed on fix/cross-test-2012, through the routes the page uses.
type Handler = (request: never, context?: never) => Promise<Response>
const POST = (module: unknown) => (module as { POST: Handler }).POST

async function call(handler: Handler, path: string, body?: unknown, params?: Record<string, string>) {
  const request = new Request(`http://localhost:3000${path}`, {
    method: 'POST',
    headers: { cookie: 'hab_demo_account=agency', 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const response = await handler(request as never, (params ? { params } : undefined) as never)
  return { status: response.status, json: await response.json().catch(() => null) as Record<string, any> }
}

const newSession = async () => (await call(POST(sessionsRoute), '/api/ait/sessions', {})).json.session_id as string
const send = (sessionId: string, text: string, extra: Record<string, unknown> = {}) =>
  call(POST(messagesRoute), `/api/ait/sessions/${sessionId}/messages`, { sender: 'Agency', text, ...extra }, { id: sessionId })
const match = (sessionId: string, profile: unknown, extra: Record<string, unknown> = {}) =>
  call(POST(matchingRoute), '/api/ait/matching', { session_id: sessionId, tour_preference_profile: profile, ...extra })

describe('Test chéo 20/12 | Ghép tour AI', () => {
  const brain = process.env.AIT_BRAIN
  beforeEach(() => { process.env.AIT_BRAIN = 'v2'; demoRepository().reset() })
  afterEach(() => { process.env.AIT_BRAIN = brain; restoreRealClients() })

  it('AI-04: "tối đa 150.000đ mỗi khách" filters by budget; a card over it is listed in over_budget', async () => {
    const sessionId = await newSession()
    const turn = await send(sessionId, 'Đoàn 10 người, tối đa 150.000đ mỗi khách')
    expect(turn.status).toBe(201)
    expect(turn.json.extraction.tour_context.budget).toMatchObject({ max_per_person: 150000 })
    expect(turn.json.extraction.conversational_reply).toContain('150.000')
    const result = await match(sessionId, turn.json.tour_preference_profile)
    const over = new Set((result.json.over_budget ?? []).map((row: any) => row.experience_name))
    for (const card of result.json.top_matches) {
      const perGuest = card.price?.kind === 'group' ? card.price.total / card.price.guests : card.price_per_person
      if (perGuest > 150000) expect(over.has(card.experience_name)).toBe(true)
    }
    expect(over.size).toBeGreaterThan(0)
  })

  it('AI-06: a past date is said first, asked again and never searched', async () => {
    const sessionId = await newSession()
    const turn = await send(sessionId, 'Đoàn 10 người làm gốm ngày 01/12/2026')
    expect(turn.json.extraction.notice).toBe('Ngày 01/12/2026 đã qua nên mình không tìm lịch cho ngày này.')
    expect(turn.json.extraction.follow_up_text).toMatch(/ngày nào khác/)
    expect(turn.json.extraction.tour_context.target_date_or_range).toBeUndefined()
    expect((await loadConversationState(sessionId)).date).toBeUndefined()
  })

  it('AI-10: a village that is not on the platform is named before the cards', async () => {
    const sessionId = await newSession()
    const turn = await send(sessionId, 'Tôi muốn đưa 10 khách đến làng gốm Chu Đậu')
    expect(turn.json.extraction.notice).toBe('Hiện chưa có làng Chu Đậu trên nền tảng, mình gợi ý các xưởng làm gốm ở làng khác.')
    expect(turn.json.tour_preference_profile).not.toBeNull()
  })

  it('AI-12: a "Gợi ý thêm" tap is answered by v2 even when the model fails (was 503 "Dịch vụ AI đang tạm gián đoạn")', async () => {
    const sessionId = await newSession()
    await send(sessionId, 'Đoàn 10 khách làm gốm ngày 27/12/2026, 300k mỗi người')
    const experience = (await loadExperiences())[0]
    installFailingModel()
    const tap = await send(sessionId, `Tìm hiểu thêm về ${experience.name}`, { selected_experience_id: experience.experience_id, additional_context: ADDITIONAL_SUGGESTION_INSTRUCTION })
    expect(tap.status).toBe(201)
    expect(tap.json.extraction.conversational_reply.startsWith(experience.name)).toBe(true)
    expect(tap.json.tour_preference_profile).not.toBeNull()
    const result = await match(sessionId, tap.json.tour_preference_profile, { selected_experience_id: experience.experience_id })
    expect(result.status).toBe(200)
  })

  it('AI-13: a practical question about the card is answered from the workshop profile', async () => {
    const sessionId = await newSession()
    const turn = await send(sessionId, 'Đoàn 10 người muốn làm lụa')
    const result = await match(sessionId, turn.json.tour_preference_profile)
    const shown = result.json.top_matches[0]
    demoRepository().update('provider_profiles', row => row.provider_id === shown.provider_id, { extra_info: JSON.stringify([{ label: 'Đỗ xe', value: 'Xe 29 và 45 chỗ đỗ bãi xe đầu làng, đi bộ khoảng 5 phút' }]) })
    const parking = await send(sessionId, 'Chỗ này có bãi đỗ xe 45 chỗ không?')
    expect(parking.json.extraction.conversational_reply).toContain('Xe 29 và 45 chỗ đỗ bãi xe đầu làng')
    const lunch = await send(sessionId, 'Có chỗ ăn trưa cho đoàn không?')
    expect(lunch.json.extraction.conversational_reply).toMatch(/chưa có thông tin về chỗ ăn trưa/)
  })

  it('AI-14: a 50.000đ budget with a premium full-day wish asks which comes first and shows no card', async () => {
    const sessionId = await newSession()
    const turn = await send(sessionId, 'Đoàn 10 người, ngân sách 50.000đ mỗi người nhưng muốn chương trình cao cấp trọn ngày')
    expect(turn.json.extraction.conversational_reply).toMatch(/50\.000 ₫\/người chưa đi cùng được yêu cầu chương trình cao cấp/)
    expect(turn.json.extraction.follow_up_text).toBe('Đoàn muốn ưu tiên giữ ngân sách hay ưu tiên chương trình cao cấp?')
    expect(turn.json.tour_preference_profile).toBeNull()
  })

  it('AI-17: chat from a card writes the group size and the day into the first message', async () => {
    const sessionId = await newSession()
    const turn = await send(sessionId, 'Đoàn 10 người làm gốm')
    await saveConversationState(sessionId, { ...(await loadConversationState(sessionId)), date: '2099-12-27' })
    const result = await match(sessionId, turn.json.tour_preference_profile)
    const card = result.json.top_matches[0]
    const chat = await call(POST(chatRoute), `/api/ait/sessions/${sessionId}/chat`, { experience_id: card.experience_id }, { id: sessionId })
    expect(chat.status).toBe(200)
    const first = demoRepository().all('chat_messages').filter(row => row.chat_session_id === chat.json.chat_session_id).at(-1)!
    expect(first.text).toContain('Đoàn 10 khách, dự kiến ngày 27/12/2099.')
  })

  it('AI-22: a model reason that skips the photo wish gets it from the facts', () => {
    const item = { experience_id: 'e1', name: 'Tham quan xưởng dệt lụa', experience_types: ['Sightseeing'], max_participants: 20, price_per_person: 150000 }
    const job = prepareReasonJob([item], { hard_constraints: { group_size: 12 }, matching_attributes: [] }, { wishes: { photo: true } })
    const text = reasonFromRaw(job, 'e1', { claims: [{ text: 'Tham quan xưởng dệt lụa phù hợp với đoàn.', fact_id: 'e1#experience_name' }], criteria: [] } as never, new Set())
    expect(text).toContain('chụp ảnh')
    const plain = prepareReasonJob([item], { hard_constraints: { group_size: 12 }, matching_attributes: [] }, {})
    expect(reasonFromRaw(plain, 'e1', { claims: [{ text: 'Tham quan xưởng dệt lụa phù hợp với đoàn.', fact_id: 'e1#experience_name' }], criteria: [] } as never, new Set())).not.toContain('chụp ảnh')
  })
})

describe('Test chéo 20/12 | Xưởng', () => {
  const owner = providerSession()
  const repo = demoRepository()
  beforeEach(() => repo.reset())

  it('EX-07: closing Sunday and opening it again gives the Sunday slots back', async () => {
    const experienceId = repo.all('experiences').find(row => row.provider_id === owner.providerId && !row.archived_at)!.experience_id
    repo.insert('experience_slots', { slot_id: 'slot-sun', experience_id: experienceId, label: 'Ca sáng', start_time: '09:00:00', end_time: '10:00:00', weekdays: '[1,2,3,4,5,6]' })
    const week = (days: number[]) => days.map(weekday => ({ weekday, local_start: '08:00', local_end: '17:00', is_closed: false }))
    await updateProviderProfile(owner.providerId!, owner, { operating_hours: week([1, 2, 3, 4, 5, 6, 7]) })
    const slot = () => repo.find('experience_slots', row => row.slot_id === 'slot-sun')!
    const days = () => (typeof slot().weekdays === 'string' ? JSON.parse(slot().weekdays as string) : slot().weekdays).map(Number)
    expect(days()).toContain(7)
    await updateProviderProfile(owner.providerId!, owner, { operating_hours: week([1, 2, 3, 4, 5, 6]) })
    expect(days()).not.toContain(7)
    await updateProviderProfile(owner.providerId!, owner, { operating_hours: week([1, 2, 3, 4, 5, 6, 7]) })
    expect(days()).toContain(7)
  })

  it('EX-01: an experience an agency already asked about is archived, not a server error', async () => {
    const experienceId = repo.all('experiences').find(row => row.provider_id === owner.providerId && !row.archived_at)!.experience_id
    repo.remove('bookings', row => row.experience_id === experienceId)
    repo.insert('quote_requests', { quote_request_id: 'q-test-2012', agency_id: 'a', experience_id: experienceId, source: 'Explore', matching_session_id: '', created_at: new Date().toISOString() })
    expect(await deleteExperience(experienceId, owner)).toMatchObject({ action: 'archived' })
    expect(repo.find('experiences', row => row.experience_id === experienceId)?.archived_at).toBeTruthy()
  })
})
