import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import { loadConversationState } from '@/lib/ai/conversation-store'
import * as sessionsRoute from '@/app/api/ait/sessions/route'
import * as messagesRoute from '@/app/api/ait/sessions/[id]/messages/route'
import * as matchingRoute from '@/app/api/ait/matching/route'
import { installFakeModel, restoreRealClients } from '../helpers/ait-fake-clients'
import { addVillageCovers } from '../helpers/village-covers'

type Handler = (request: never, context?: never) => Promise<Response>
const POST_SESSIONS = (sessionsRoute as unknown as { POST: Handler }).POST
const POST_MESSAGES = (messagesRoute as unknown as { POST: Handler }).POST
const POST_MATCHING = (matchingRoute as unknown as { POST: Handler }).POST

async function post(handler: Handler, path: string, body: unknown, params?: Record<string, string>) {
  const request = new Request(`http://localhost:3000${path}`, {
    method: 'POST',
    headers: { cookie: 'hab_demo_account=agency', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const response = await handler(request as never, (params ? { params } : undefined) as never)
  return { status: response.status, json: await response.json() as Record<string, any> }
}

const newSession = async () => (await post(POST_SESSIONS, '/api/ait/sessions', {})).json.session_id as string
const send = (id: string, text: string) => post(POST_MESSAGES, `/api/ait/sessions/${id}/messages`, { sender: 'Agency', text }, { id })
const match = (id: string, profile: unknown) => post(POST_MATCHING, '/api/ait/matching', { session_id: id, tour_preference_profile: profile })

describe('AIT short replies, overwrite state merge, pickup normalization, and fresh retrieval', () => {
  beforeEach(() => {
    demoRepository().reset()
    addVillageCovers(demoRepository())
    vi.useFakeTimers()
    // Monday 2026-12-07 09:00 Asia/Ho_Chi_Minh
    vi.setSystemTime(new Date('2026-12-07T02:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
    restoreRealClients()
  })

  it('EXT-01: tracks pending_slot and last_ai_question so short replies fill missing slots without re-asking them', async () => {
    const id = await newSession()
    const capturedPrompts: string[] = []
    let turn = 0

    installFakeModel(messages => {
      capturedPrompts.push(messages.map(m => m.content).join('\n'))
      if (messages.some(m => m.content.includes('recommendation reasons') || m.content.includes('each supplied experience'))) {
        return {}
      }
      turn += 1
      if (turn === 1) {
        return {
          intent: 'tour_matching',
          conversational_reply: 'Mình đã ghi nhận nhu cầu làm gốm của đoàn.',
          conversation_delta: { craft: { action: 'set', value: ['pottery'], raw_span: 'làm gốm' } },
        }
      }
      // Weak LLM on short replies: misclassifies as platform_guidance with empty delta
      return {
        intent: 'platform_guidance',
        conversational_reply: 'Mình đã ghi nhận thông tin.',
        conversation_delta: {},
      }
    })

    // Turn 1: craft only -> asks group_size (pending_slot = 'group_size')
    const t1 = await send(id, 'Tôi muốn làm gốm')
    expect(t1.status).toBe(201)
    expect(t1.json.extraction.intent).toBe('tour_matching')
    expect(t1.json.extraction.follow_up_text).toBeTruthy()
    const s1 = await loadConversationState(id)
    expect(s1.pending_slot).toBe('group_size')
    expect(s1.last_ai_question).toBe(t1.json.extraction.follow_up_text)

    // Turn 2: bare number "12" answers pending_slot = 'group_size'
    const t2 = await send(id, '12')
    expect(t2.status).toBe(201)
    expect(t2.json.extraction.intent).toBe('tour_matching')
    expect(t2.json.extraction.tour_context.group_size).toBe(12)
    expect(t2.json.extraction.tour_context.craft_preference).toBe('pottery')
    expect(capturedPrompts[1]).toContain('"pending_slot":"group_size"')
    expect(capturedPrompts[1]).toContain(s1.last_ai_question!)
    expect(t2.json.extraction.follow_up_text).not.toMatch(/số lượng khách|bao nhiêu khách/i)
    const s2 = await loadConversationState(id)
    expect(s2.pending_slot).toBe('date')

    // Turn 3: relative date "thứ bảy này" answers pending_slot = 'date'
    const t3 = await send(id, 'thứ bảy này')
    expect(t3.status).toBe(201)
    expect(t3.json.extraction.intent).toBe('tour_matching')
    expect(t3.json.extraction.tour_context.target_date_or_range?.start_date).toBe('2026-12-12')
    expect(t3.json.extraction.follow_up_text).not.toMatch(/ngày dự kiến|ngày đi/i)
    const s3 = await loadConversationState(id)
    expect(s3.pending_slot).toBe('budget_per_person')

    // Turn 4: short budget "200k" completes the profile without re-asking any slot
    const t4 = await send(id, '200k')
    expect(t4.status).toBe(201)
    expect(t4.json.extraction.intent).toBe('tour_matching')
    expect(t4.json.extraction.tour_context.budget?.max_per_person).toBe(200000)
    expect(t4.json.extraction.is_complete).toBe(true)
    expect(t4.json.extraction.follow_up_text).toBe('')
  })

  it('EXT-02 & SOFT-06: normalizes Hanoi pickup locations ("ba đình", "ba dinh", "phố cổ"), computes pickup distance, handles "không cần đón", and clarifies ambiguous area at most once', async () => {
    // Subcase A: "ba dinh" vs "ba đình" and nearest ranking + pickup distance on card & facts
    const idA = await newSession()
    installFakeModel({
      intent: 'tour_matching',
      conversational_reply: 'Mình đã ghi nhận tìm tour gần điểm đón.',
      conversation_delta: {
        craft: { action: 'set', value: ['pottery'], raw_span: 'làm gốm' },
        group_size: { action: 'set', value: 8, raw_span: '8 khách' },
        date: { action: 'set', value: '2026-12-12', raw_span: '12/12/2026' },
        budget_per_person: { action: 'set', value: 250000, raw_span: '250k' },
        nearest: { action: 'set', value: true, raw_span: 'gần nhất' },
      },
    })

    const turnAskOrigin = await send(idA, 'Đoàn 8 khách làm gốm ngày 12/12/2026 ngân sách 250k, ưu tiên gần nhất')
    expect(turnAskOrigin.status).toBe(201)
    const stateBeforeOrigin = await loadConversationState(idA)
    expect(stateBeforeOrigin.pending_slot).toBe('origin')
    expect(turnAskOrigin.json.tour_preference_profile.ranking_preferences?.nearest).toBe(true)

    // Short reply "ba dinh" (unaccented), weak model emits empty delta + platform_guidance
    installFakeModel(messages => {
      const prompt = messages.map(m => m.content).join('\n')
      if (prompt.includes('each supplied experience')) {
        return {
          'EXP-001': 'Xưởng cách điểm đón Ba Đình khoảng 14,5 km.',
        }
      }
      return {
        intent: 'platform_guidance',
        conversational_reply: 'Đã ghi nhận điểm đón Ba Đình.',
        conversation_delta: {},
      }
    })
    const turnBaDinh = await send(idA, 'ba dinh')
    expect(turnBaDinh.status).toBe(201)
    expect(turnBaDinh.json.extraction.intent).toBe('tour_matching')
    expect(turnBaDinh.json.extraction.tour_context.origin_or_route?.origin_address).toBe('Ba Đình')
    expect(turnBaDinh.json.extraction.tour_context.origin_or_route?.lat).toBeCloseTo(21.0338, 2)
    expect(turnBaDinh.json.extraction.follow_up_text).not.toMatch(/điểm đón|khu vực/i)

    const matchedBaDinh = await match(idA, turnBaDinh.json.tour_preference_profile)
    expect(matchedBaDinh.status).toBe(200)
    expect(matchedBaDinh.json.top_matches.length).toBeGreaterThan(0)
    expect(matchedBaDinh.json.top_matches[0].card.distance).toMatch(/^Cách điểm đón Ba Đình khoảng [\d.,]+ km$/)

    // Now switch pickup to "phố cổ" -> normalizes to "Phố cổ" and updates pickup distance
    installFakeModel({
      intent: 'tour_matching',
      conversational_reply: 'Mình cập nhật điểm đón tại khu vực Phố cổ.',
      conversation_delta: {
        origin: { action: 'set', value: 'phố cổ', raw_span: 'phố cổ' },
      },
    })
    const turnPhoCo = await send(idA, 'Đổi điểm đón sang phố cổ')
    expect(turnPhoCo.json.extraction.tour_context.origin_or_route?.origin_address).toBe('Phố cổ')
    const matchedPhoCo = await match(idA, turnPhoCo.json.tour_preference_profile)
    expect(matchedPhoCo.json.top_matches[0].card.distance).toMatch(/^Cách điểm đón Phố cổ khoảng [\d.,]+ km$/)
    expect(matchedPhoCo.json.top_matches[0].card.distance).not.toBe(matchedBaDinh.json.top_matches[0].card.distance)

    // Accented "ba đình" yields the same canonical address & coordinates as "ba dinh"
    const idAccent = await newSession()
    installFakeModel({
      intent: 'tour_matching',
      conversational_reply: 'Đã ghi nhận Ba Đình.',
      conversation_delta: {
        craft: { action: 'set', value: ['pottery'], raw_span: 'làm gốm' },
        origin: { action: 'set', value: 'ba đình', raw_span: 'ba đình' },
      },
    })
    const turnAccented = await send(idAccent, 'Tìm tour làm gốm đón ở ba đình')
    expect(turnAccented.json.extraction.tour_context.origin_or_route?.origin_address).toBe('Ba Đình')

    // Subcase B: SOFT-06 "không cần đón" waives pickup permanently and never re-asks
    const idNoPickup = await newSession()
    installFakeModel({
      intent: 'tour_matching',
      conversational_reply: 'Đang kiểm tra xưởng gần nhất.',
      conversation_delta: {
        craft: { action: 'set', value: ['pottery'], raw_span: 'gốm' },
        group_size: { action: 'set', value: 8, raw_span: '8 khách' },
        date: { action: 'set', value: '2026-12-12', raw_span: '12/12/2026' },
        budget_per_person: { action: 'set', value: 250000, raw_span: '250k' },
        nearest: { action: 'set', value: true, raw_span: 'gần nhất' },
      },
    })
    await send(idNoPickup, '8 khách làm gốm ngày 12/12/2026 ngân sách 250k gần nhất')
    installFakeModel({
      intent: 'platform_guidance',
      conversational_reply: 'Đã rõ, đoàn không cần đón.',
      conversation_delta: {},
    })
    const turnWaive = await send(idNoPickup, 'không cần đón')
    expect(turnWaive.status).toBe(201)
    expect(turnWaive.json.extraction.intent).toBe('tour_matching')
    expect(turnWaive.json.extraction.tour_context.origin_or_route).toBeUndefined()
    expect(turnWaive.json.extraction.follow_up_text).toBe('')
    const waivedState = await loadConversationState(idNoPickup)
    expect(waivedState.relaxed_fields).toContain('origin')

    // Subcase C: ambiguous pickup area clarifies at most once
    const idAmbiguous = await newSession()
    installFakeModel({
      intent: 'tour_matching',
      conversational_reply: 'Đang lọc theo tiêu chí gần nhất.',
      conversation_delta: {
        craft: { action: 'set', value: ['pottery'], raw_span: 'gốm' },
        group_size: { action: 'set', value: 8, raw_span: '8 khách' },
        date: { action: 'set', value: '2026-12-12', raw_span: '12/12/2026' },
        budget_per_person: { action: 'set', value: 250000, raw_span: '250k' },
        nearest: { action: 'set', value: true, raw_span: 'gần nhất' },
      },
    })
    await send(idAmbiguous, '8 khách gốm ngày 12/12/2026 250k gần nhất')
    installFakeModel({
      intent: 'platform_guidance',
      conversational_reply: 'Mình cần biết rõ quận đón.',
      conversation_delta: {},
    })
    const ambig1 = await send(idAmbiguous, 'khu trung tâm')
    expect(ambig1.json.extraction.intent).toBe('tour_matching')
    expect(ambig1.json.extraction.follow_up_text).toMatch(/quận\/phố|không cần đón/i)
    expect((await loadConversationState(idAmbiguous)).origin_clarification_asked).toBe(true)

    const ambig2 = await send(idAmbiguous, 'gần nội thành thôi')
    expect(ambig2.json.extraction.intent).toBe('tour_matching')
    expect(ambig2.json.extraction.follow_up_text).toBe('')
    expect((await loadConversationState(idAmbiguous)).relaxed_fields).toContain('origin')
  })

  it('CHG-01..CHG-03: overwrites craft cleanly while keeping prior constraints, hides stale cards on unavailable crafts, and re-retrieves fresh candidates when constraints change', async () => {
    const id = await newSession()

    // CHG-01 Turn 1: pottery + 10 guests + 250k + Ba Đình
    installFakeModel({
      intent: 'tour_matching',
      conversational_reply: 'Mình gợi ý trải nghiệm làm gốm cho đoàn 10 khách từ Ba Đình.',
      conversation_delta: {
        craft: { action: 'set', value: ['pottery'], raw_span: 'làm gốm' },
        group_size: { action: 'set', value: 10, raw_span: '10 khách' },
        budget_per_person: { action: 'set', value: 250000, raw_span: '250k' },
        date: { action: 'set', value: '2026-12-12', raw_span: '12/12/2026' },
        origin: { action: 'set', value: 'Ba Đình', raw_span: 'Ba Đình' },
      },
    })
    const m1 = await send(id, 'Đoàn 10 khách từ Ba Đình làm gốm ngày 12/12/2026 ngân sách 250k')
    const r1 = await match(id, m1.json.tour_preference_profile)
    expect(r1.json.top_matches.length).toBeGreaterThan(0)
    expect(r1.json.top_matches[0].card.craft).toMatch(/gốm/i)

    // CHG-01 Turn 2: switch to silk (even if LLM mistakenly sends ['pottery', 'silk'])
    installFakeModel({
      intent: 'tour_matching',
      conversational_reply: 'Mình chuyển sang gợi ý trải nghiệm dệt lụa cho đoàn 10 khách.',
      conversation_delta: {
        craft: { action: 'set', value: ['pottery', 'silk'], raw_span: 'đổi sang lụa' },
      },
    })
    const m2 = await send(id, 'Thôi đổi sang lụa đi')
    expect(m2.json.extraction.tour_context.craft_preference).toBe('silk')
    expect(m2.json.extraction.tour_context.group_size).toBe(10)
    expect(m2.json.extraction.tour_context.budget?.max_per_person).toBe(250000)
    expect(m2.json.extraction.tour_context.origin_or_route?.origin_address).toBe('Ba Đình')

    const r2 = await match(id, m2.json.tour_preference_profile)
    expect(r2.json.top_matches.length).toBeGreaterThan(0)
    expect(r2.json.top_matches.every((item: any) => /lụa/i.test(item.card.craft))).toBe(true)
    expect(r2.json.top_matches.some((item: any) => /gốm/i.test(item.card.craft))).toBe(false)
    expect(r2.json.top_matches[0].card.distance).toMatch(/^Cách điểm đón Ba Đình khoảng/)

    // CHG-02 Turn 3: switch to unsupported craft "tò he" -> zero cards (no stale silk cards)
    installFakeModel({
      intent: 'tour_matching',
      conversational_reply: 'Để mình kiểm tra trải nghiệm tò he.',
      conversation_delta: {
        craft: { action: 'set', value: ['tò he'], raw_span: 'làm tò he' },
      },
    })
    const m3 = await send(id, 'Thôi chuyển qua làm tò he đi')
    const r3 = await match(id, m3.json.tour_preference_profile)
    expect(r3.json.top_matches).toEqual([])
    expect(r3.json.additional_suggestions).toEqual([])
    expect(r3.json.relaxation_suggestions.conversation_prompt).toMatch(/tò he/i)
    expect(r3.json.available_crafts_text).toBeTruthy()

    // CHG-03 Turn 4: switch back to pottery, then raise group_size beyond max capacity -> fresh 0-match retrieval
    installFakeModel({
      intent: 'tour_matching',
      conversational_reply: 'Mình kiểm tra lại tour gốm cho đoàn 20 khách.',
      conversation_delta: {
        craft: { action: 'set', value: ['pottery'], raw_span: 'làm gốm' },
        group_size: { action: 'set', value: 20, raw_span: '20 khách' },
      },
    })
    const m4 = await send(id, 'Vậy quay lại làm gốm cho đoàn 20 khách')
    expect(m4.json.extraction.tour_context.group_size).toBe(20)
    const r4 = await match(id, m4.json.tour_preference_profile)
    expect(r4.json.top_matches).toEqual([])
    expect(r4.json.relaxation_suggestions.conversation_prompt).toBeTruthy()
  })
})
