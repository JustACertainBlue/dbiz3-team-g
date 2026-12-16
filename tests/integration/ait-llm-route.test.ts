import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import * as sessionsRoute from '@/app/api/ait/sessions/route'
import * as messagesRoute from '@/app/api/ait/sessions/[id]/messages/route'
import * as matchingRoute from '@/app/api/ait/matching/route'
import { EMPTY_STATE_UPDATE, installFailingModel, installFakeModel, restoreRealClients } from '../helpers/ait-fake-clients'
import { addVillageCovers } from '../helpers/village-covers'
import { useBrainV1 } from '../helpers/brain-v1'

useBrainV1()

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

// A date 30 days from now, written dd/mm/yyyy, so the tests never depend on the calendar day they run.
const future = (() => {
  const d = new Date(Date.now() + 30 * 86_400_000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return { dmy: `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`, iso: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
})()

describe('messages route with the language model (fake providers only)', () => {
  beforeEach(() => { demoRepository().reset(); addVillageCovers(demoRepository()) })
  afterEach(() => restoreRealClients())

  it('both providers failing → 503 "tạm gián đoạn", conversation kept, then Retry works without a new message', async () => {
    const id = await newSession()
    const count = () => demoRepository().all('matching_messages').filter(row => row.matching_session_id === id).length
    installFailingModel()
    const failed = await send(id, `Đoàn 10 khách làm gốm ngày ${future.dmy} ngân sách 500k`)
    expect(failed.status).toBe(503)
    expect(failed.json.error_code).toBe('AI_SERVICE_UNAVAILABLE')
    expect(failed.json.user_message).toMatch(/Dịch vụ AI đang tạm gián đoạn/)
    expect(failed.json.retry_available).toBe(true)
    expect(failed.json.tour_preference_profile ?? null).toBeNull()
    expect(count()).toBe(1)

    installFakeModel({
      intent: 'tour_matching',
      state_update: {
        ...EMPTY_STATE_UPDATE,
        craft: { action: 'set', crafts: ['pottery'], unsupported_craft: null },
        group_size: { action: 'set', value: 10 },
        date: { action: 'set', expr: { kind: 'absolute', day: Number(future.iso.slice(8, 10)), month: Number(future.iso.slice(5, 7)), year: Number(future.iso.slice(0, 4)) } },
      },
    })
    const retried = await post(POST_MESSAGES, `/api/ait/sessions/${id}/messages`, { retry: true }, { id })
    expect(retried.status).toBe(200)
    expect(retried.json.message).toBeNull()
    expect(count()).toBe(1)
  })

  it('a date already behind us is reported as past, not as "no data"', async () => {
    const id = await newSession()
    installFakeModel({
      intent: 'tour_matching',
      state_update: {
        ...EMPTY_STATE_UPDATE,
        craft: { action: 'set', crafts: ['pottery'], unsupported_craft: null },
        group_size: { action: 'set', value: 10 },
        date: { action: 'set', expr: { kind: 'absolute', day: 10, month: 10, year: 2026 } },
      },
    })
    const result = await send(id, 'Đoàn 10 khách làm gốm ngày 10/10/2026 ngân sách 500k')
    expect(result.status).toBe(201)
    expect(result.json.extraction.conversational_reply).toContain('Ngày 10/10/2026 đã qua')
    expect(result.json.extraction.conversational_reply).not.toMatch(/chưa có dữ liệu/i)
    expect(result.json.extraction.is_complete).toBe(false)
    expect(result.json.tour_preference_profile ?? null).toBeNull()
    expect(result.json.extraction.follow_up_text).toMatch(/ngày đi|ngân sách|số khách/i)
  })

  it('two crafts → one suggestion target per craft, never one merged itinerary', async () => {
    const id = await newSession()
    installFakeModel({
      intent: 'tour_matching',
      state_update: {
        ...EMPTY_STATE_UPDATE,
        craft: { action: 'set', crafts: ['pottery', 'silk'], unsupported_craft: null },
        group_size: { action: 'set', value: 10 },
        date: { action: 'set', expr: { kind: 'absolute', day: Number(future.iso.slice(8, 10)), month: Number(future.iso.slice(5, 7)), year: Number(future.iso.slice(0, 4)) } },
        budget: { action: 'set', amount_vnd: 500000, scope: 'per_person' },
      },
    })
    const result = await send(id, `Đoàn 10 khách muốn gốm và lụa ngày ${future.dmy} ngân sách 500k`)
    expect(result.status).toBe(201)
    expect(result.json.extraction.is_complete).toBe(true)
    const profiles = result.json.tour_preference_profiles as Array<{ craft: string; label: string; profile: any }>
    expect(profiles.map(item => item.craft)).toEqual(['pottery', 'silk'])
    expect(profiles.map(item => item.label)).toEqual(['làm gốm', 'dệt lụa'])
    for (const item of profiles) {
      const crafts = item.profile.matching_attributes.filter((a: any) => a.type === 'craft_preference')
      expect(crafts).toHaveLength(1)
      expect(crafts[0].value).toBe(item.craft)
    }
  })

  it('"từ Ý" is a nationality: no origin, even when the model returns it', async () => {
    const id = await newSession()
    installFakeModel({
      intent: 'tour_matching',
      state_update: {
        ...EMPTY_STATE_UPDATE,
        craft: { action: 'set', crafts: ['pottery'], unsupported_craft: null },
        group_size: { action: 'set', value: 12 },
        date: { action: 'set', expr: { kind: 'absolute', day: Number(future.iso.slice(8, 10)), month: Number(future.iso.slice(5, 7)), year: Number(future.iso.slice(0, 4)) } },
        budget: { action: 'set', amount_vnd: 500000, scope: 'per_person' },
        pickup: { status: 'specified', area: 'Ý', other_text: null },
      },
    })
    const result = await send(id, `Đoàn 12 khách từ Ý muốn làm gốm ngày ${future.dmy} ngân sách 500k`)
    expect(result.status).toBe(201)
    expect(result.json.extraction.tour_context.origin_or_route).toBeUndefined()
    expect(result.json.tour_preference_profile?.hard_constraints?.origin).toBeUndefined()
  })

  it('matches with the available constraints while asking for the missing budget', async () => {
    const id = await newSession()
    installFakeModel({
      intent: 'tour_matching',
      state_update: {
        ...EMPTY_STATE_UPDATE,
        craft: { action: 'set', crafts: ['pottery'], unsupported_craft: null },
        group_size: { action: 'set', value: 10 },
        date: { action: 'set', expr: { kind: 'absolute', day: Number(future.iso.slice(8, 10)), month: Number(future.iso.slice(5, 7)), year: Number(future.iso.slice(0, 4)) } },
      },
    })
    const asked = await send(id, `Đoàn 10 khách làm gốm ngày ${future.dmy}`)
    expect(asked.json.extraction.is_complete).toBe(false)
    expect(asked.json.extraction.follow_up_text).toMatch(/ngân sách/i)
    expect(asked.json.tour_preference_profile).not.toBeNull()
    expect(asked.json.tour_preference_profile.hard_constraints).not.toHaveProperty('max_budget_per_person')

    installFakeModel({
      intent: 'tour_matching',
      state_update: {
        ...EMPTY_STATE_UPDATE,
        budget: { action: 'set', amount_vnd: 500000, scope: 'per_person' },
      },
    })
    const answered = await send(id, 'Ngân sách 500k một khách')
    expect(answered.json.extraction.is_complete).toBe(true)
    expect(answered.json.tour_preference_profile).not.toBeNull()
  })

  it('a broad tour request without filter values still produces a profile and follow-up questions', async () => {
    const id = await newSession()
    installFakeModel({ follow_up_questions: ['Đoàn dự kiến có bao nhiêu khách?'] })
    const result = await send(id, 'Tour làng nghề cho đoàn học sinh')
    expect(result.status).toBe(201)
    expect(result.json.extraction.is_complete).toBe(false)
    expect(result.json.tour_preference_profile).not.toBeNull()
    expect(result.json.extraction.follow_up_text).toBeTruthy()
    const matching = await post(POST_MATCHING, '/api/ait/matching', {
      session_id: id,
      tour_preference_profile: result.json.tour_preference_profile,
    })
    expect(matching.status).toBe(200)
    expect(matching.json.top_matches.length).toBeGreaterThan(0)
  })

  it('uses the LLM craft list as current state: replace, preserve on group update, add explicitly, and clear', async () => {
    const id = await newSession()
    const answers = [
      { state_update: { ...EMPTY_STATE_UPDATE, craft: { action: 'set', crafts: ['bamboo'], unsupported_craft: null } } },
      // "Đoàn 12 khách" changes only the group size, so it is read in code without a model answer.
      { state_update: { ...EMPTY_STATE_UPDATE, craft: { action: 'set', crafts: ['silk'], unsupported_craft: null } } },
      { state_update: { ...EMPTY_STATE_UPDATE, craft: { action: 'set', crafts: ['silk', 'embroidery'], unsupported_craft: null } } },
      { state_update: { ...EMPTY_STATE_UPDATE, craft: { action: 'remove', crafts: [], unsupported_craft: null } } },
    ]
    installFakeModel(() => answers.shift() ?? {})

    const bamboo = await send(id, 'Tìm trải nghiệm mây tre')
    expect(bamboo.json.tour_preference_profile.matching_attributes).toContainEqual({ type: 'craft_preference', value: 'bamboo' })

    const kept = await send(id, 'Đoàn 12 khách')
    expect(kept.json.tour_preference_profile.hard_constraints.group_size).toBe(12)
    expect(kept.json.tour_preference_profile.matching_attributes).toContainEqual({ type: 'craft_preference', value: 'bamboo' })

    const replaced = await send(id, 'Đổi sang lụa')
    expect(replaced.json.tour_preference_profile.matching_attributes).toContainEqual({ type: 'craft_preference', value: 'silk' })
    expect(replaced.json.tour_preference_profile.matching_attributes).not.toContainEqual({ type: 'craft_preference', value: 'bamboo' })

    const added = await send(id, 'Thêm thêu')
    expect(added.json.tour_preference_profiles.map((item: { craft: string }) => item.craft)).toEqual(['silk', 'embroidery'])

    const cleared = await send(id, 'Bỏ lọc nghề')
    expect(cleared.json.extraction.tour_context).not.toHaveProperty('craft_preference')
    expect(cleared.json.tour_preference_profile.matching_attributes.some((item: { type: string }) => item.type === 'craft_preference')).toBe(false)
  })
})
