import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildRecommendations } from '@/lib/matching/recommendation-service'
import { ConversationalAiService } from '@/lib/ai/llm-service'
import { CloudflareAiClient, type CloudflareChatMessage } from '@/lib/ai/cloudflare-client'
import { OpenRouterClient } from '@/lib/ai/openrouter-client'
import { buildRecommendationReasonsPrompt } from '@/lib/ai/prompt-templates'
import { composeGroundedReason, parseRawGroundedReason, validFactIds } from '@/lib/matching/grounded-reasons'

// RES-07, FB-03, FB-05, SOFT-02. Fake client only: no test calls a real model.

const PROFILE = {
  hard_constraints: { group_size: 10, max_budget_per_person: 250000 },
  matching_attributes: [{ type: 'craft_preference', value: 'silk' }],
}

function silk(id: string, extra: Record<string, unknown> = {}) {
  return {
    experience_id: id,
    provider_id: `provider-${id}`,
    experience_name: `Dệt lụa ${id}`,
    provider_name: 'Hợp tác xã dệt lụa Vạn Phúc',
    craft_type: 'Silk/Textile',
    price_per_person: 175000,
    max_participants: 13,
    distance_km: 12,
    duration_minutes: 120,
    match_score: 90,
    rank: 1,
    recommendation_facts: {
      craft: 'Dệt lụa',
      capacity: 13,
      price_per_person: 175000,
      duration_minutes: 120,
      highlights: ['Tập đưa thoi trên khung cửi'],
    },
    ...extra,
  }
}

function useModel(answer: (payload: any) => unknown) {
  const runChat = vi.fn(async (messages: CloudflareChatMessage[]) => ({
    success: true,
    text: JSON.stringify(answer(JSON.parse(messages[1].content))),
    modelUsed: 'fake-reason-model',
  }))
  ConversationalAiService.setClients(
    { isConfigured: () => true, runChat, fallbackModel: 'test' } as unknown as CloudflareAiClient,
    { isConfigured: () => false } as unknown as OpenRouterClient,
  )
  return runChat
}

const build = buildRecommendations as unknown as (candidates: any[], profile: typeof PROFILE) => ReturnType<typeof buildRecommendations>

describe('reasons are written only from the facts of the retrieved candidate', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    ConversationalAiService.setClients(new CloudflareAiClient(), new OpenRouterClient())
  })

  it('drops a claim with no fact id: an invented amenity never reaches the card (Vạn Phúc, "khu vực ăn uống")', async () => {
    useModel(() => ({
      reasons: {
        'e1': {
          claims: [
            { text: 'Xưởng có khu vực ăn uống rộng rãi cho cả đoàn.', fact_id: null },
            { text: 'Du khách tập đưa thoi trên khung cửi.', fact_id: 'e1#highlights' },
          ],
          criteria: [],
        },
      },
    }))
    const result = await build([silk('e1')], PROFILE)
    expect(result.top_matches[0].explanation).toContain('Du khách tập đưa thoi trên khung cửi.')
    expect(result.top_matches[0].explanation).not.toMatch(/ăn uống/)
  })

  it('drops a claim that cites a fact id the experience does not have, or a fact of another experience', async () => {
    useModel(() => ({
      reasons: {
        e1: {
          claims: [
            { text: 'Có bãi đỗ xe riêng.', fact_id: 'e1#parking' },
            { text: 'Giá rất tốt.', fact_id: 'e2#price_per_person' },
            { text: 'Nhận tối đa 13 khách.', fact_id: 'e1#capacity' },
          ],
          criteria: [],
        },
        e2: { claims: [{ text: 'Giá rất tốt.', fact_id: 'e2#price_per_person' }], criteria: [] },
      },
    }))
    const result = await build([silk('e1'), silk('e2')], PROFILE)
    const [first, second] = result.top_matches
    expect(first.explanation).toContain('Nhận tối đa 13 khách.')
    expect(first.explanation).not.toMatch(/bãi đỗ xe|Giá rất tốt/)
    expect(second.explanation).toContain('Giá rất tốt.')
  })

  it('a plain-text reason has no fact id, so it is not shown', async () => {
    useModel(() => ({ reasons: { e1: 'Xưởng có khu vực ăn uống và bãi đỗ xe.' } }))
    const result = await build([silk('e1')], PROFILE)
    expect(result.top_matches[0].explanation).toBe('')
  })

  it('a criterion with no fact is reported as not confirmed; a covered one is not', async () => {
    useModel(payload => ({
      reasons: {
        e1: {
          claims: [{ text: 'Dệt lụa trên khung cửi, giá 175.000 ₫.', fact_id: 'e1#price_per_person' }],
          // c1..cN come from the request: cover the first criterion only
          criteria: [{ criterion_id: payload.criteria[0].id, fact_id: 'e1#craft' }],
        },
      },
    }))
    const result = await build([silk('e1')], PROFILE)
    const explanation = result.top_matches[0].explanation
    // jade 22/12: the group size and the budget are filters every card passed; they are never listed as not confirmed.
    expect(explanation).not.toMatch(/Chưa xác nhận được/)
    const ids = new Set(['e1#craft'])
    const raw = { claims: [{ text: 'Dệt lụa trên khung cửi.', fact_id: 'e1#craft' }], criteria: [] }
    expect(composeGroundedReason(raw, ids, [{ id: 'group_size', label: 'số khách 10' }, { id: 'audience', label: 'phù hợp gia đình có trẻ nhỏ' }]).unconfirmed)
      .toEqual(['phù hợp gia đình có trẻ nhỏ'])
  })

  it('every criterion covered by a valid fact adds no "not confirmed" sentence', async () => {
    useModel(payload => ({
      reasons: {
        e1: {
          claims: [{ text: 'Dệt lụa truyền thống trên khung cửi.', fact_id: 'e1#craft' }],
          criteria: payload.criteria.map((criterion: { id: string }) => ({ criterion_id: criterion.id, fact_id: 'e1#craft' })),
        },
      },
    }))
    const result = await build([silk('e1')], PROFILE)
    expect(result.top_matches[0].explanation).toBe('Dệt lụa truyền thống trên khung cửi.')
  })

  it('a criterion cited with a fact id that is not valid is not confirmed', async () => {
    useModel(payload => ({
      reasons: {
        e1: {
          claims: [{ text: 'Dệt lụa truyền thống trên khung cửi.', fact_id: 'e1#craft' }],
          criteria: payload.criteria.map((criterion: { id: string }) => ({ criterion_id: criterion.id, fact_id: 'e9#craft' })),
        },
      },
    }))
    const result = await build([silk('e1')], PROFILE)
    // Only the group size and the budget were asked, and those are filters (jade 22/12): nothing is listed.
    expect(result.top_matches[0].explanation).not.toMatch(/Chưa xác nhận được/)
    const raw = { claims: [{ text: 'Dệt lụa truyền thống trên khung cửi.', fact_id: 'e1#craft' }], criteria: [{ criterion_id: 'audience', fact_id: 'e9#craft' }] }
    expect(composeGroundedReason(raw, new Set(['e1#craft']), [{ id: 'audience', label: 'phù hợp người cao tuổi' }]).unconfirmed).toEqual(['phù hợp người cao tuổi'])
  })

  it('still rejects a false number inside a claim that does cite a fact', async () => {
    useModel(() => ({
      reasons: { e1: { claims: [{ text: 'Xưởng cách điểm đón 40 km.', fact_id: 'e1#craft' }], criteria: [] } },
    }))
    const result = await build([silk('e1')], PROFILE)
    expect(result.top_matches[0].explanation).toBe('')
  })

  it('sends the criteria and one fact per key; the fact id rule is in the prompt', async () => {
    const runChat = useModel(() => ({ reasons: {} }))
    await build([silk('e1')], PROFILE)
    const payload = JSON.parse(runChat.mock.calls[0][0][1].content)
    expect(payload.criteria.map((criterion: { label: string }) => criterion.label)).toEqual(
      expect.arrayContaining(['số khách 10']),
    )
    expect(Object.keys(payload.experiences[0].facts)).toEqual(expect.arrayContaining(['craft', 'price_per_person', 'highlights']))
    expect(buildRecommendationReasonsPrompt()).toMatch(/fact_id/)
    expect(buildRecommendationReasonsPrompt()).toMatch(/null when no supplied fact confirms/)
  })
})

describe('grounded reason structure', () => {
  const ids = validFactIds('e1', { craft: 'Dệt lụa', capacity: 13, empty: '', none: null, list: [] })

  it('only facts that carry a value can be cited', () => {
    expect([...ids].sort()).toEqual(['e1#capacity', 'e1#craft'])
  })

  it('keeps at most three claims and drops duplicates', () => {
    const raw = parseRawGroundedReason({
      claims: ['a', 'a', 'b', 'c', 'd'].map(text => ({ text, fact_id: 'e1#craft' })),
      criteria: [],
    })
    expect(composeGroundedReason(raw, ids, []).claims).toEqual(['a', 'b', 'c'])
  })

  it('reads nothing from a malformed answer', () => {
    expect(parseRawGroundedReason('text')).toBeNull()
    expect(composeGroundedReason(parseRawGroundedReason({ claims: 'x' }), ids, [])).toEqual({ claims: [], unconfirmed: [] })
  })
})
