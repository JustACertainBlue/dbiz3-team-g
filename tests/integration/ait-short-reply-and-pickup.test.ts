import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import { loadConversationState } from '@/lib/ai/conversation-store'
import * as sessionsRoute from '@/app/api/ait/sessions/route'
import * as messagesRoute from '@/app/api/ait/sessions/[id]/messages/route'
import * as matchingRoute from '@/app/api/ait/matching/route'
import { installFakeModel, restoreRealClients } from '../helpers/ait-fake-clients'
import { addVillageCovers } from '../helpers/village-covers'
import { useBrainV1 } from '../helpers/brain-v1'

useBrainV1()

type Handler = (request: never, context?: never) => Promise<Response>
const POST_SESSIONS = (sessionsRoute as unknown as { POST: Handler }).POST
const POST_MESSAGES = (messagesRoute as unknown as { POST: Handler }).POST
const POST_MATCHING = (matchingRoute as unknown as { POST: Handler }).POST

async function post(handler: Handler, routePath: string, body: unknown, params?: Record<string, string>) {
  const request = new Request(`http://localhost:3000${routePath}`, {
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

const baseUpdate = {
  craft: { action: 'keep', crafts: [], unsupported_craft: null },
  group_size: { action: 'keep', value: null },
  date: { action: 'keep', expr: null },
  budget: { action: 'keep', amount_vnd: null, scope: 'unspecified' },
  pickup: { status: 'keep', area: null, other_text: null },
  ranking_preference: { action: 'keep', value: 'none' },
  radius_km: { action: 'keep', value: null },
  excluded_crafts: [],
}

describe('AIT structured state updates, full dialogue history, pickup distance, and fresh retrieval', () => {
  beforeEach(() => {
    demoRepository().reset()
    addVillageCovers(demoRepository())
    vi.useFakeTimers()
    // Tuesday 2026-12-08 09:00 Asia/Ho_Chi_Minh
    vi.setSystemTime(new Date('2026-12-08T02:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
    restoreRealClients()
  })

  it('EXT-01: sends real user/assistant dialogue history to LLM and resolves structured date expressions without re-asking filled slots', async () => {
    const id = await newSession()
    const capturedCalls: Array<Array<{ role: string; content: string }>> = []
    let turn = 0

    installFakeModel(messages => {
      capturedCalls.push(messages.map(m => ({ role: m.role, content: m.content })))
      if (messages.some(m => m.content.includes('each supplied experience'))) return {}
      turn += 1
      if (turn === 1) {
        return {
          intent: 'tour_matching',
          conversational_reply: 'Mình đã ghi nhận nhu cầu làm gốm của đoàn.',
          state_update: {
            ...baseUpdate,
            craft: { action: 'set', crafts: ['pottery'], unsupported_craft: null },
          },
        }
      }
      if (turn === 2) {
        return {
          intent: 'tour_matching',
          conversational_reply: 'Mình đã ghi nhận đoàn 12 khách.',
          state_update: {
            ...baseUpdate,
            group_size: { action: 'set', value: 12 },
          },
        }
      }
      if (turn === 3) {
        return {
          intent: 'tour_matching',
          conversational_reply: 'Mình đã ghi nhận lịch đi thứ bảy này.',
          state_update: {
            ...baseUpdate,
            date: { action: 'set', expr: { kind: 'weekday', weekday: 'sat', which: 'this' } },
          },
        }
      }
      return {
        intent: 'tour_matching',
        conversational_reply: 'Mình đã ghi nhận ngân sách 200.000 ₫/khách.',
        state_update: {
          ...baseUpdate,
          budget: { action: 'set', amount_vnd: 200000, scope: 'unspecified' },
        },
      }
    })

    const t1 = await send(id, 'Tôi muốn làm gốm')
    expect(t1.status).toBe(201)
    expect(t1.json.extraction.follow_up_text).toMatch(/số khách/i)

    const t2 = await send(id, '12')
    expect(t2.status).toBe(201)
    expect(t2.json.extraction.tour_context.group_size).toBe(12)
    expect(t2.json.extraction.tour_context.craft_preference).toBe('pottery')
    expect(t2.json.extraction.follow_up_text).not.toMatch(/số khách/i)
    // Turn 2 received real assistant + user dialogue turns
    expect(capturedCalls[1].some(m => m.role === 'assistant')).toBe(true)

    const t3 = await send(id, 'thứ bảy này')
    expect(t3.status).toBe(201)
    expect(t3.json.extraction.tour_context.target_date_or_range?.start_date).toBe('2026-12-12')
    expect(t3.json.extraction.follow_up_text).not.toMatch(/ngày đi/i)

    const t4 = await send(id, '200k')
    expect(t4.status).toBe(201)
    expect(t4.json.extraction.tour_context.budget?.max_per_person).toBe(200000)
    expect(t4.json.extraction.is_complete).toBe(true)
    expect(t4.json.extraction.follow_up_text).toBe('')
  })

  it('EXT-02 & SOFT-06: computes distance from closed Hanoi pickup areas, handles "other" at most once, and waives pickup cleanly', async () => {
    const idA = await newSession()
    installFakeModel({
      intent: 'tour_matching',
      conversational_reply: 'Mình đã ghi nhận yêu cầu tìm tour gần nhất.',
      state_update: {
        ...baseUpdate,
        craft: { action: 'set', crafts: ['pottery'], unsupported_craft: null },
        group_size: { action: 'set', value: 8 },
        date: { action: 'set', expr: { kind: 'absolute', day: 12, month: 12, year: 2026 } },
        budget: { action: 'set', amount_vnd: 250000, scope: 'per_person' },
        ranking_preference: { action: 'set', value: 'nearest' },
      },
    })
    const tAsk = await send(idA, 'Đoàn 8 khách làm gốm ngày 12/12/2026 ngân sách 250k, gần nhất')
    expect(tAsk.json.tour_preference_profile.ranking_preferences?.nearest).toBe(true)
    expect(tAsk.json.extraction.follow_up_text).toMatch(/khu vực đón/i)

    installFakeModel({
      intent: 'tour_matching',
      conversational_reply: 'Mình đã cập nhật điểm đón Ba Đình.',
      state_update: {
        ...baseUpdate,
        pickup: { status: 'specified', area: 'Ba Đình', other_text: null },
      },
    })
    const tBaDinh = await send(idA, 'ba dinh')
    expect(tBaDinh.json.extraction.tour_context.origin_or_route?.origin_address).toBe('Ba Đình')
    expect(tBaDinh.json.extraction.follow_up_text).toBe('')
    const matchedBD = await match(idA, tBaDinh.json.tour_preference_profile)
    expect(matchedBD.json.tour_origin).toBe('Ba Đình') // the tour block starts there
    expect(matchedBD.json.top_matches[0].card.distance).toMatch(/^Cách điểm đón Ba Đình khoảng [\d.,]+ km$/)

    installFakeModel({
      intent: 'tour_matching',
      conversational_reply: 'Mình đã cập nhật điểm đón Phố cổ.',
      state_update: {
        ...baseUpdate,
        pickup: { status: 'specified', area: 'Phố cổ', other_text: null },
      },
    })
    const idPhoCo = await newSession()
    installFakeModel({
      intent: 'tour_matching',
      conversational_reply: 'Mình đã ghi nhận khu vực đón Phố cổ.',
      state_update: {
        ...baseUpdate,
        craft: { action: 'set', crafts: ['pottery'], unsupported_craft: null },
        group_size: { action: 'set', value: 8 },
        date: { action: 'set', expr: { kind: 'absolute', day: 12, month: 12, year: 2026 } },
        budget: { action: 'set', amount_vnd: 250000, scope: 'per_person' },
        pickup: { status: 'specified', area: 'Phố cổ', other_text: null },
        ranking_preference: { action: 'set', value: 'nearest' },
      },
    })
    const tPhoCo = await send(idPhoCo, 'phố cổ')
    const matchedPC = await match(idPhoCo, tPhoCo.json.tour_preference_profile)
    expect(matchedPC.json.top_matches[0].card.distance).toMatch(/^Cách điểm đón Phố cổ khoảng [\d.,]+ km$/)
    expect(matchedPC.json.top_matches[0].card.distance).not.toBe(matchedBD.json.top_matches[0].card.distance)

    // Pickup "other" asks at most once then waives
    const idOther = await newSession()
    installFakeModel({
      intent: 'tour_matching',
      conversational_reply: 'Đang kiểm tra điểm đón.',
      state_update: {
        ...baseUpdate,
        craft: { action: 'set', crafts: ['pottery'], unsupported_craft: null },
        group_size: { action: 'set', value: 8 },
        date: { action: 'set', expr: { kind: 'absolute', day: 12, month: 12, year: 2026 } },
        budget: { action: 'set', amount_vnd: 250000, scope: 'per_person' },
        pickup: { status: 'unknown', area: null, other_text: 'khu trung tâm' },
      },
    })
    const o1 = await send(idOther, 'khu trung tâm')
    expect(o1.json.extraction.follow_up_text).toMatch(/quận|không cần đón/i)
    expect((await loadConversationState(idOther)).origin_clarification_asked).toBe(true)

    const o2 = await send(idOther, 'gần nội thành')
    expect(o2.json.extraction.follow_up_text).toBe('')
    expect((await loadConversationState(idOther)).relaxed_fields).toContain('origin')
  })

  it('CHG-01..CHG-03 & ROB-03: strips script tags while handling valid request, overwrites craft, hides cards on unsupported craft, and re-retrieves fresh matches', async () => {
    const id = await newSession()
    installFakeModel({
      intent: 'tour_matching',
      conversational_reply: 'Mình đã ghi nhận yêu cầu làm gốm cho đoàn 10 khách.',
      state_update: {
        ...baseUpdate,
        craft: { action: 'set', crafts: ['pottery'], unsupported_craft: null },
        group_size: { action: 'set', value: 10 },
        date: { action: 'set', expr: { kind: 'absolute', day: 20, month: 12, year: null } },
      },
    })
    const rob03 = await send(id, '<script>alert(1)</script> Tôi muốn làm gốm cho 10 khách ngày 20/12')
    expect(rob03.status).toBe(201)
    expect(rob03.json.extraction.intent).toBe('tour_matching')
    expect(rob03.json.extraction.tour_context.craft_preference).toBe('pottery')
    expect(rob03.json.extraction.tour_context.target_date_or_range?.start_date).toBe('2026-12-20')

    installFakeModel({
      intent: 'tour_matching',
      conversational_reply: 'Mình chuyển sang gợi ý trải nghiệm dệt lụa.',
      state_update: {
        ...baseUpdate,
        craft: { action: 'set', crafts: ['silk'], unsupported_craft: null },
      },
    })
    const chg01 = await send(id, 'Thôi đổi sang lụa đi')
    expect(chg01.json.extraction.tour_context.craft_preference).toBe('silk')
    expect(chg01.json.extraction.tour_context.group_size).toBe(10)
    const mSilk = await match(id, chg01.json.tour_preference_profile)
    expect(mSilk.json.top_matches.every((item: any) => /lụa/i.test(item.card.craft))).toBe(true)

    installFakeModel({
      intent: 'tour_matching',
      conversational_reply: 'Để mình kiểm tra trải nghiệm tò he.',
      state_update: {
        ...baseUpdate,
        craft: { action: 'set', crafts: [], unsupported_craft: 'tò he' },
      },
    })
    const chg02 = await send(id, 'Thôi chuyển qua làm tò he đi')
    const mUnsupported = await match(id, chg02.json.tour_preference_profile)
    expect(mUnsupported.json.top_matches).toEqual([])
    expect(mUnsupported.json.relaxation_suggestions.conversation_prompt).toMatch(/tò he/i)
  })
})
