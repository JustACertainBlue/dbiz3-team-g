import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import * as sessionsRoute from '@/app/api/ait/sessions/route'
import * as messagesRoute from '@/app/api/ait/sessions/[id]/messages/route'
import * as matchingRoute from '@/app/api/ait/matching/route'
import { EMPTY_STATE_UPDATE, installFakeModel, restoreRealClients } from '../helpers/ait-fake-clients'

// Prod feedback 08/12: "ngân sách tầm 100-200k" was not recognized (the assistant asked again and two cards cost
// more than 200k), and "Gợi ý thêm" stayed inside the current craft.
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

async function turn(sessionId: string, text: string) {
  const message = (await call(POST_MESSAGES, `/api/ait/sessions/${sessionId}/messages`, { sender: 'Agency', text }, { id: sessionId })).json
  const profile = message.tour_preference_profile
  const matching = profile
    ? (await call(POST_MATCHING, '/api/ait/matching', { session_id: sessionId, tour_preference_profile: profile })).json
    : null
  return { message, matching }
}

const openSession = async () => (await call(POST_SESSIONS, '/api/ait/sessions', {})).json.session_id as string

describe('budget ranges reach the matching filter', () => {
  beforeEach(() => demoRepository().reset())
  afterEach(() => restoreRealClients())

  it('keeps "100-200k" (upper bound 200.000 đ) as ceiling and computes per-guest from group total', async () => {
    installFakeModel({
      intent: 'tour_matching',
      state_update: {
        ...EMPTY_STATE_UPDATE,
        craft: { action: 'set', crafts: ['silk'], unsupported_craft: null },
        group_size: { action: 'set', value: 10 },
        budget: { action: 'set', amount_vnd: 200000, scope: 'unspecified' },
      },
    })
    const sessionId = await openSession()
    const result = await turn(sessionId, 'làm lụa cho 10 khách, ngân sách tầm 100-200k')
    expect(result.message.tour_preference_profile.hard_constraints.max_budget_per_person).toBe(200000)
    expect(result.message.extraction.follow_up_text).not.toMatch(/ngân sách/i)
    const shown = result.matching!.top_matches as Json[]
    for (const item of shown) expect(item.price_per_person).toBeLessThanOrEqual(200000)
  })

  it('divides total-scope budget by group_size for matching filter', async () => {
    installFakeModel({
      intent: 'tour_matching',
      state_update: {
        ...EMPTY_STATE_UPDATE,
        craft: { action: 'set', crafts: ['silk'], unsupported_craft: null },
        group_size: { action: 'set', value: 10 },
        budget: { action: 'set', amount_vnd: 2000000, scope: 'total' },
      },
    })
    const sessionId = await openSession()
    const result = await turn(sessionId, 'làm lụa cho 10 khách, tổng cả đoàn 2 triệu')
    expect(result.message.tour_preference_profile.hard_constraints.max_budget_per_person).toBe(200000)
    for (const item of (result.matching!.top_matches ?? []) as Json[]) expect(item.price_per_person).toBeLessThanOrEqual(200000)
  })
})

describe('"Gợi ý thêm" goes beyond the current craft', () => {
  beforeEach(() => demoRepository().reset())
  afterEach(() => restoreRealClients())

  const profile = (craft: string) => ({
    hard_constraints: { group_size: 10 },
    matching_attributes: [{ type: 'craft_preference', value: craft }],
    preference_weights: { experience_fit: 0.4, route_convenience: 0.25, agency_preferences: 0.2, provider_quality: 0.15 },
  })
  const crafts = (items: Json[]) => items.map(item => item.village_name)

  it('adds at least 3 experiences of other crafts, leading with the craft the Agency asked about earlier', async () => {
    const sessionId = await openSession()
    installFakeModel({
      intent: 'tour_matching',
      state_update: {
        ...EMPTY_STATE_UPDATE,
        craft: { action: 'set', crafts: ['pottery'], unsupported_craft: null },
      },
    })
    await call(POST_MESSAGES, `/api/ait/sessions/${sessionId}/messages`, { sender: 'Agency', text: 'tôi thích làm gốm' }, { id: sessionId })
    const result = await call(POST_MATCHING, '/api/ait/matching', { session_id: sessionId, tour_preference_profile: profile('bamboo') })
    const extra = result.json.additional_suggestions as Json[]
    expect(extra.length).toBeGreaterThanOrEqual(3)
    expect(extra.length).toBeLessThanOrEqual(5)
    const shownIds = (result.json.top_matches as Json[]).map(item => item.experience_id)
    expect(extra.map(item => item.experience_id).some(id => shownIds.includes(id))).toBe(false)
    expect(new Set(extra.map(item => item.experience_id)).size).toBe(extra.length)
    expect(crafts(extra)[0]).toBe('Bát Tràng')
    for (const item of extra) expect(item.card).toBeTruthy()
  })

  it('keeps at most 2 more of the current craft and fills the rest from other crafts', async () => {
    const sessionId = await openSession()
    const result = await call(POST_MATCHING, '/api/ait/matching', { session_id: sessionId, tour_preference_profile: profile('silk') })
    const top = result.json.top_matches as Json[]
    const extra = result.json.additional_suggestions as Json[]
    expect(top.length).toBeGreaterThan(0)
    const sameCraft = extra.filter(item => /lụa|dệt|thêu/i.test(`${item.experience_name} ${item.provider_name}`))
    expect(sameCraft.length).toBeLessThanOrEqual(2)
    expect(extra.length - sameCraft.length).toBeGreaterThanOrEqual(3)
    expect(extra.length).toBeLessThanOrEqual(5)
  })

  it('does not widen the search when the Agency set budget and group size: other crafts must fit too', async () => {
    const sessionId = await openSession()
    const tight = { ...profile('bamboo'), hard_constraints: { group_size: 10, max_budget_per_person: 200000 } }
    const result = await call(POST_MATCHING, '/api/ait/matching', { session_id: sessionId, tour_preference_profile: tight })
    for (const item of (result.json.additional_suggestions ?? []) as Json[]) {
      expect(item.price_per_person).toBeLessThanOrEqual(200000)
      expect(item.max_participants).toBeGreaterThanOrEqual(10)
    }
  })
})
