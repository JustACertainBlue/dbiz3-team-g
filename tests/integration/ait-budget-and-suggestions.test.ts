import { afterEach, beforeEach, describe, expect, it, onTestFinished } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import * as sessionsRoute from '@/app/api/ait/sessions/route'
import * as messagesRoute from '@/app/api/ait/sessions/[id]/messages/route'
import * as matchingRoute from '@/app/api/ait/matching/route'
import { ADDITIONAL_SUGGESTION_INSTRUCTION } from '@/app/ai-matching/suggestion-prompt'
import { loadExperiences } from '@/lib/db/seed-loader'
import { loadExploreRuntime } from '@/lib/explore/seed-repository'
import { listableRows } from '@/lib/explore/v3-home'
import { classifyCandidateCraft } from '@/lib/matching/craft-taxonomy'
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

  it('does not report a craft missing when its verified experiences fail another hard constraint', async () => {
    const sessionId = await openSession()
    const result = await call(POST_MATCHING, '/api/ait/matching', {
      session_id: sessionId,
      tour_preference_profile: {
        hard_constraints: { group_size: 500 },
        matching_attributes: [{ type: 'craft_preference', value: 'pottery' }],
        preference_weights: { experience_fit: 0.4, route_convenience: 0.25, agency_preferences: 0.2, provider_quality: 0.15 },
      },
    })
    expect(result.status).toBe(200)
    expect(result.json.top_matches).toEqual([])
    expect(result.json.missing_crafts).toEqual([])
    expect(result.json.relaxation_suggestions.conversation_prompt).toContain('500')
  })

  it('does not lower the stated capacity maximum because the largest card was already shown', async () => {
    const sessionId = await openSession()
    const listedIds = new Set(listableRows(await loadExploreRuntime()).map(row => row.experience.experience_id))
    const experiences = (await loadExperiences()).filter(experience => listedIds.has(experience.experience_id))
    const largestCapacity = Math.max(...experiences.map(experience => experience.max_participants))
    const alreadyShown = experiences
      .filter(experience => experience.max_participants === largestCapacity)
      .map(experience => experience.experience_id)
    const result = await call(POST_MATCHING, '/api/ait/matching', {
      session_id: sessionId,
      exclude_experience_ids: alreadyShown,
      tour_preference_profile: {
        hard_constraints: { group_size: 500 },
        matching_attributes: [],
        preference_weights: { experience_fit: 0.4, route_convenience: 0.25, agency_preferences: 0.2, provider_quality: 0.15 },
      },
    })
    expect(result.status).toBe(200)
    expect(result.json.relaxation_suggestions.conversation_prompt).toContain(`${largestCapacity}`)
  })

  it('does not claim a craft is absent after all of its cards were already shown', async () => {
    const sessionId = await openSession()
    const listedIds = new Set(listableRows(await loadExploreRuntime()).map(row => row.experience.experience_id))
    const potteryIds = (await loadExperiences())
      .filter(experience => listedIds.has(experience.experience_id))
      .filter(experience => classifyCandidateCraft(experience) === 'pottery')
      .map(experience => experience.experience_id)
    expect(potteryIds.length).toBeGreaterThan(0)
    const result = await call(POST_MATCHING, '/api/ait/matching', {
      session_id: sessionId,
      exclude_experience_ids: potteryIds,
      tour_preference_profile: {
        hard_constraints: { group_size: 500 },
        matching_attributes: [{ type: 'craft_preference', value: 'pottery' }],
        preference_weights: { experience_fit: 0.4, route_convenience: 0.25, agency_preferences: 0.2, provider_quality: 0.15 },
      },
    })
    expect(result.status).toBe(200)
    expect(result.json.missing_crafts).toEqual([])
    expect(result.json.available_crafts).toContain('làm gốm')
    expect(result.json.relaxation_suggestions.conversation_prompt).not.toContain('chưa có trải nghiệm nghề')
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

  it('adds at least 3 other-craft experiences and does not repeat results in the session', async () => {
    const sessionId = await openSession()
    installFakeModel({
      intent: 'tour_matching',
      state_update: {
        ...EMPTY_STATE_UPDATE,
        craft: { action: 'set', crafts: ['pottery'], unsupported_craft: null },
      },
    })
    await call(POST_MESSAGES, `/api/ait/sessions/${sessionId}/messages`, { sender: 'Agency', text: 'tôi thích làm gốm' }, { id: sessionId })
    const requestBody = { session_id: sessionId, tour_preference_profile: profile('bamboo') }
    const result = await call(POST_MATCHING, '/api/ait/matching', requestBody)
    const repeated = await call(POST_MATCHING, '/api/ait/matching', requestBody)
    const extra = result.json.additional_suggestions as Json[]
    const repeatedExtra = repeated.json.additional_suggestions as Json[]
    expect(extra.length).toBeGreaterThanOrEqual(3)
    expect(extra.length).toBeLessThanOrEqual(5)
    const topIds = (result.json.top_matches as Json[]).map(item => item.experience_id)
    expect(extra.some(item => topIds.includes(item.experience_id))).toBe(false)
    const shownIds = [...topIds, ...extra.map(item => item.experience_id)]
    expect(new Set(extra.map(item => item.experience_id)).size).toBe(extra.length)
    expect([
      ...(repeated.json.top_matches as Json[]),
      ...repeatedExtra,
    ].some(item => shownIds.includes(item.experience_id))).toBe(false)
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

  it('nearest expands the candidate pool across crafts and orders displayed cards by distance', async () => {
    const sessionId = await openSession()
    const result = await call(POST_MATCHING, '/api/ait/matching', {
      session_id: sessionId,
      tour_preference_profile: {
        ...profile('silk'),
        ranking_preferences: { nearest: true },
      },
    })
    const cards = result.json.top_matches as Json[]
    const requested = result.json.requested_crafts as string[]
    const distances = cards.map(item => {
      const match = String(item.card?.distance ?? '').match(/([\d.,]+)\s*km/i)
      return match ? Number(match[1].replace(',', '.')) : Number.POSITIVE_INFINITY
    })
    expect(result.json.expanded_by_nearest).toBe(true)
    expect(cards.some(item => item.craft_preference && !requested.includes(item.craft_preference))).toBe(true)
    expect(cards.every(item => /km/i.test(item.explanation))).toBe(true)
    expect(distances).toEqual([...distances].sort((a, b) => a - b))
  })

  it('splits the five-card top list across named crafts and never fills a missing quota with another craft', async () => {
    const sessionId = await openSession()
    const result = await call(POST_MATCHING, '/api/ait/matching', {
      session_id: sessionId,
      tour_preference_profile: {
        ...profile('pottery'),
        matching_attributes: [
          { type: 'craft_preference', value: 'pottery' },
          { type: 'craft_preference', value: 'silk' },
        ],
      },
    })
    const cards = result.json.top_matches as Json[]
    const counts = new Map<string, number>()
    for (const card of cards) {
      expect(['pottery', 'silk']).toContain(card.craft_preference)
      counts.set(card.craft_preference, (counts.get(card.craft_preference) ?? 0) + 1)
    }
    expect(counts.get('pottery') ?? 0).toBeLessThanOrEqual(3)
    expect(counts.get('silk') ?? 0).toBeLessThanOrEqual(2)
    if (result.json.craft_shortfalls.length > 0) {
      expect(result.json.craft_shortfalls.join(' ')).toMatch(/gốm|lụa/i)
    }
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

  it('retrieves verified suggestion cards after an assistant answer without a match profile', async () => {
    const sessionId = await openSession()
    installFakeModel({
      intent: 'platform_guidance',
      conversational_reply: 'Mình có thể giúp bạn tìm hiểu các trải nghiệm.',
    })
    const answer = await call(
      POST_MESSAGES,
      `/api/ait/sessions/${sessionId}/messages`,
      { sender: 'Agency', text: 'Tôi muốn tìm hiểu thêm.' },
      { id: sessionId },
    )
    expect(answer.status).toBe(201)
    expect(answer.json.tour_preference_profile).toBeNull()

    const suggestions = await call(POST_MATCHING, '/api/ait/matching', {
      session_id: sessionId,
      suggestions_only: true,
    })
    expect(suggestions.status).toBe(200)
    expect(suggestions.json.top_matches).toEqual([])
    expect(suggestions.json.additional_suggestions.length).toBeGreaterThan(0)
    for (const item of suggestions.json.additional_suggestions as Json[]) {
      expect(item.card).toBeTruthy()
      expect(item.experience_id).toBeTruthy()
    }
  })

  it('excludes every experience already shown in the same conversation', async () => {
    const sessionId = await openSession()
    const first = await call(POST_MATCHING, '/api/ait/matching', {
      session_id: sessionId,
      suggestions_only: true,
    })
    const shownIds = (first.json.additional_suggestions as Json[]).map(item => item.experience_id)
    expect(shownIds.length).toBeGreaterThan(0)

    const next = await call(POST_MATCHING, '/api/ait/matching', {
      session_id: sessionId,
      suggestions_only: true,
    })
    const nextIds = (next.json.additional_suggestions as Json[]).map(item => item.experience_id)
    expect(nextIds.some((id: string) => shownIds.includes(id))).toBe(false)
  })

  it('keeps the click message short, supplies verified details only as hidden model context, and returns that card', async () => {
    // The hidden model context is the v1 brain's path. Since test chéo 20/12 (AI-12) v2 answers a tap itself
    // (tests/integration/test-cheo-2012-flows.test.ts), so this test runs on v1.
    const brainBefore = process.env.AIT_BRAIN
    process.env.AIT_BRAIN = 'v1'
    onTestFinished(() => { if (brainBefore === undefined) delete process.env.AIT_BRAIN; else process.env.AIT_BRAIN = brainBefore })
    const sessionId = await openSession()
    const found = await call(POST_MATCHING, '/api/ait/matching', {
      session_id: sessionId,
      suggestions_only: true,
    })
    const selected = (found.json.additional_suggestions as Json[])[0]
    expect(selected).toBeTruthy()
    let modelMessages: { role: string; content: string }[] = []
    installFakeModel(messages => {
      modelMessages = messages
      return { intent: 'tour_matching', state_update: EMPTY_STATE_UPDATE }
    })

    const visibleText = `Tìm hiểu thêm về ${selected.experience_name} - ${selected.provider_name}`
    const message = await call(
      POST_MESSAGES,
      `/api/ait/sessions/${sessionId}/messages`,
      {
        sender: 'Agency',
        text: visibleText,
        selected_experience_id: selected.experience_id,
        additional_context: ADDITIONAL_SUGGESTION_INSTRUCTION,
      },
      { id: sessionId },
    )
    expect(message.status).toBe(201)
    const hiddenSystemContext = modelMessages.find(item =>
      item.role === 'system' && item.content.includes('verified catalog data'),
    )
    expect(hiddenSystemContext?.content).toContain(selected.experience_name)
    expect(hiddenSystemContext?.content).toContain('Do not list duration, capacity, or cost')
    const userContent = modelMessages.filter(item => item.role === 'user').map(item => item.content)
    expect(userContent).toContain(visibleText)
    expect(userContent.some(text => text.includes('verified catalog data'))).toBe(false)

    const matching = await call(POST_MATCHING, '/api/ait/matching', {
      session_id: sessionId,
      tour_preference_profile: message.json.tour_preference_profile,
      selected_experience_id: selected.experience_id,
    })
    expect(matching.status).toBe(200)
    expect(matching.json.top_matches[0].experience_id).toBe(selected.experience_id)
    expect(matching.json.top_matches[0].card).toBeTruthy()
  })
})
