import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CloudflareAiClient, type CloudflareChatMessage } from '@/lib/ai/cloudflare-client'
import { ConversationalAiService } from '@/lib/ai/llm-service'
import { OpenRouterClient } from '@/lib/ai/openrouter-client'
import { applyStructuredStateUpdate } from '@/lib/ait/conversation-delta'
import { emptyConversationState } from '@/lib/ait/conversation-state'
import { ALL_CATALOG_CRAFT_ENUMS } from '@/lib/matching/craft-taxonomy'
import { demoRepository } from '@/lib/demo/json-repository'
import { hasRecommendationDetails, recommendationCardView } from '@/app/ai-matching/card-view'
import { applyHardConstraints } from '@/lib/matching/constraint-engine'
import { buildRecommendations } from '@/lib/matching/recommendation-service'
import { buildSystemPrompt } from '@/lib/ai/prompt-templates'
import { followUpFieldsForProfile } from '@/lib/ai/follow-up-text'
import { matchesCraftPreferences } from '@/lib/matching/constraint-engine'
import { extractTourDate } from '@/lib/ai/tour-date'

const PROFILE = {
  hard_constraints: {
    group_size: 10,
    max_budget_per_person: 300000,
    target_date_or_range: { start_date: '2026-12-10' },
    origin: { origin_address: 'Hoàn Kiếm' },
  },
  matching_attributes: [{ type: 'craft_preference', value: 'bamboo' }],
}

function candidate(id: string, extra: Record<string, unknown> = {}) {
  return {
    experience_id: id,
    provider_id: `provider-${id}`,
    experience_name: `Đan mây tre ${id}`,
    provider_name: `Xưởng ${id}`,
    craft_type: 'Other',
    price_per_person: 200000,
    max_participants: 14,
    distance_km: 27,
    duration_minutes: 90,
    match_score: 90,
    rank: Number(id.replace(/\D/g, '')) || 1,
    recommendation_facts: {
      craft: 'Mây tre đan',
      capacity: 14,
      price_per_person: 200000,
      distance_km: 27,
      duration_minutes: 90,
      schedule: 'Còn trống ngày 10/12',
      highlights: ['Tự tay đan sản phẩm'],
    },
    ...extra,
  }
}

/**
 * Fake reason model. Reasons are structured claims, and each claim cites a fact id of its own experience
 * (`<experience_id>#<key>`). Every criterion of the request is covered by the same fact unless `cover` is false.
 */
function structuredReasons(
  texts: Record<string, string>,
  options: { key?: string; cover?: boolean } = {},
) {
  const key = options.key ?? 'craft'
  return (payload: { criteria?: Array<{ id: string }> }) => ({
    reasons: Object.fromEntries(Object.entries(texts).map(([id, text]) => [id, {
      claims: [{ text, fact_id: `${id}#${key}` }],
      criteria: options.cover === false ? [] : (payload.criteria ?? []).map(criterion => ({ criterion_id: criterion.id, fact_id: `${id}#${key}` })),
    }])),
  })
}

function configureReasonModel(answer: Record<string, unknown> | ((payload: { criteria?: Array<{ id: string }> }) => Record<string, unknown>)) {
  const runChat = vi.fn(async (messages: CloudflareChatMessage[]) => ({
    success: true,
    text: JSON.stringify(typeof answer === 'function' ? answer(JSON.parse(messages[1].content)) : answer),
    modelUsed: 'fake-reason-model',
  }))
  ConversationalAiService.setClients(
    { isConfigured: () => true, runChat, fallbackModel: 'test' } as unknown as CloudflareAiClient,
    { isConfigured: () => false } as unknown as OpenRouterClient,
  )
  return runChat
}

const buildWithProfile = buildRecommendations as unknown as (
  candidates: any[],
  profile: typeof PROFILE,
) => ReturnType<typeof buildRecommendations>

describe('AIT result-quality regressions', () => {
  beforeEach(() => demoRepository().reset())
  afterEach(() => {
    vi.restoreAllMocks()
    ConversationalAiService.setClients(new CloudflareAiClient(), new OpenRouterClient())
  })

  it('resolves relative weekend and per-person / total budget cleanly via structured state', () => {
    const now = new Date('2026-12-06T12:00:00+07:00')
    const out = applyStructuredStateUpdate(emptyConversationState(), {
      craft: { action: 'set', crafts: ['pottery'], unsupported_craft: null },
      group_size: { action: 'set', value: 15 },
      date: { action: 'set', expr: { kind: 'weekday', weekday: 'sat', which: 'this' } },
      budget: { action: 'set', amount_vnd: 300000, scope: 'per_person' },
      pickup: { status: 'keep', area: null, other_text: null },
      ranking_preference: { action: 'keep', value: 'none' },
      radius_km: { action: 'keep', value: null },
      excluded_crafts: [],
    }, now, ALL_CATALOG_CRAFT_ENUMS)

    expect(out.errors).toEqual([])
    expect(out.state.date).toBe('2026-12-12')
    expect(out.state.budget_per_person).toBe(300000)
    expect(out.state.crafts).toEqual(['pottery'])
  })

  it('structured craft arrays replace prior craft state, preserve multiple crafts, and clear or mark unsupported crafts', () => {
    const now = new Date('2026-12-01')
    const emptyUpdate = {
      craft: { action: 'keep', crafts: [], unsupported_craft: null },
      group_size: { action: 'keep', value: null },
      date: { action: 'keep', expr: null },
      budget: { action: 'keep', amount_vnd: null, scope: 'unspecified' },
      pickup: { status: 'keep', area: null, other_text: null },
      ranking_preference: { action: 'keep', value: 'none' },
      radius_km: { action: 'keep', value: null },
      excluded_crafts: [],
    }
    const original = { ...emptyConversationState(), craft: 'pottery', crafts: ['pottery'] }
    const replaced = applyStructuredStateUpdate(original, {
      ...emptyUpdate,
      craft: { action: 'set', crafts: ['bamboo'], unsupported_craft: null },
    }, now, ALL_CATALOG_CRAFT_ENUMS)
    expect(replaced.state.crafts).toEqual(['bamboo'])

    const multiple = applyStructuredStateUpdate(replaced.state, {
      ...emptyUpdate,
      craft: { action: 'set', crafts: ['bamboo', 'silk'], unsupported_craft: null },
    }, now, ALL_CATALOG_CRAFT_ENUMS)
    expect(multiple.state.crafts).toEqual(['bamboo', 'silk'])

    const cleared = applyStructuredStateUpdate(multiple.state, {
      ...emptyUpdate,
      craft: { action: 'remove', crafts: [], unsupported_craft: null },
    }, now, ALL_CATALOG_CRAFT_ENUMS)
    expect(cleared.state.crafts).toBeUndefined()

    const unsupported = applyStructuredStateUpdate(original, {
      ...emptyUpdate,
      craft: { action: 'set', crafts: [], unsupported_craft: 'tò he' },
    }, now, ALL_CATALOG_CRAFT_ENUMS)
    expect(unsupported.state.craft_no_data).toBe(true)
    expect(unsupported.state.crafts).toEqual(['tò he'])
  })

  it('hard-filters Other candidates by fine craft using provider name before experience name', async () => {
    const candidates = [
      { experience_id: 'bamboo', provider_id: 'p1', provider_name: 'Xưởng mây tre Phú Vinh', experience_name: 'Nặn gốm', craft_type: 'Other', price_per_person: 1, max_participants: 20 },
      { experience_id: 'hat', provider_id: 'p2', provider_name: 'Xưởng nón Thanh Liễu', experience_name: 'Khâu vành nón lá', craft_type: 'Other', price_per_person: 1, max_participants: 20 },
      { experience_id: 'puppet', provider_id: 'p3', provider_name: 'Xưởng thủ công Đào Thục', experience_name: 'Điều khiển rối nước', craft_type: 'Other', price_per_person: 1, max_participants: 20 },
      { experience_id: 'silk', provider_id: 'p4', provider_name: 'Xưởng lụa Vạn Phúc', experience_name: 'Dệt khăn', craft_type: 'Silk/Textile', price_per_person: 1, max_participants: 20 },
      { experience_id: 'pottery', provider_id: 'p5', provider_name: 'Xưởng gốm Bát Tràng', experience_name: 'Nặn bình', craft_type: 'Ceramics', price_per_person: 1, max_participants: 20 },
      { experience_id: 'unknown', provider_id: 'p6', provider_name: 'Xưởng thủ công', experience_name: 'Trải nghiệm làng nghề', craft_type: 'Other', price_per_person: 1, max_participants: 20 },
    ]

    expect(matchesCraftPreferences(candidates[0], ['bamboo'])).toBe(true)
    expect(matchesCraftPreferences(candidates[1], ['conical hat'])).toBe(true)
    expect(matchesCraftPreferences(candidates[2], ['water puppetry'])).toBe(true)
    expect(matchesCraftPreferences(candidates[5], ['bamboo'])).toBe(false)
    const result = await applyHardConstraints(candidates, { craft_preferences: ['water puppetry'] })
    expect(result.eligible_candidates.map(item => item.experience_id)).toEqual(['puppet'])
  })

  it('does not request more details when all supported fields are already known', () => {
    const state = {
      ...emptyConversationState(),
      craft: 'pottery',
      crafts: ['pottery'],
      group_size: 15,
      date: '2026-12-12',
      budget_per_person: 300000,
      origin: 'Hoàn Kiếm',
      slots: {
        craft: { value: 'pottery', raw_span: 'thích gốm', created_turn: 1, source_turn: 1, source: 'explicit' as const },
        group_size: { value: 15, raw_span: 'Đoàn 15 người', created_turn: 1, source_turn: 1, source: 'explicit' as const },
        date: { value: '2026-12-12', raw_span: 'cuối tuần này', created_turn: 1, source_turn: 1, source: 'explicit' as const },
        budget_per_person: { value: 300000, raw_span: '300.000 đ/khách', created_turn: 1, source_turn: 1, source: 'explicit' as const },
        origin: { value: 'Hoàn Kiếm', raw_span: 'Hoàn Kiếm', created_turn: 1, source_turn: 1, source: 'explicit' as const },
      },
    }

    expect(followUpFieldsForProfile({}, state).missing).toEqual([])
  })

  it('applies the current craft as a hard constraint instead of a ranking bonus', async () => {
    const result = await applyHardConstraints([
      { experience_id: 'bamboo', name: 'Đan mây tre', craft_type: 'Other', price_per_person: 1, max_participants: 20 },
      { experience_id: 'pottery', name: 'Nặn gốm', craft_type: 'Ceramics', price_per_person: 1, max_participants: 20 },
    ], { craft_preferences: ['bamboo'] } as never)
    expect(result.eligible_candidates.map(item => item.experience_id)).toEqual(['bamboo'])
  })

  it('surfaces multiple craft categories when the current profile has no craft filter', async () => {
    ConversationalAiService.setClients(
      { isConfigured: () => false } as unknown as CloudflareAiClient,
      { isConfigured: () => false } as unknown as OpenRouterClient,
    )
    const unfilteredProfile = { ...PROFILE, matching_attributes: [] }
    const candidates = [
      ...Array.from({ length: 5 }, (_, index) => candidate(`silk-${index}`, {
        provider_name: 'Xưởng lụa Vạn Phúc',
        experience_name: `Dệt khăn lụa ${index}`,
        craft_type: 'Silk/Textile',
      })),
      candidate('bamboo-1'),
      candidate('pottery-1', { provider_name: 'Xưởng gốm Bát Tràng', experience_name: 'Nặn gốm', craft_type: 'Ceramics' }),
      candidate('hat-1', { provider_name: 'Xưởng nón Chuông', experience_name: 'Khâu nón lá', craft_type: 'Other' }),
      candidate('puppet-1', { provider_name: 'Xưởng thủ công Đào Thục', experience_name: 'Điều khiển rối nước', craft_type: 'Other' }),
    ]
    const results = await buildWithProfile(candidates, unfilteredProfile as typeof PROFILE)

    expect(new Set(results.top_matches.map(item => item.experience_id.split('-')[0]))).toEqual(
      new Set(['silk', 'bamboo', 'pottery', 'hat', 'puppet']),
    )
  })

  it('uses one batched LLM call, accepts grounded distinct reasons, and drops false distance or craft claims', async () => {
    const runChat = configureReasonModel(structuredReasons({
      'exp-1': 'Không gian đan mây tre phù hợp với đoàn 10 khách và lịch ngày 10/12.',
      'exp-2': 'Không gian đan mây tre phù hợp với đoàn 10 khách và lịch ngày 10/12.',
      'exp-3': 'Xưởng cách điểm xuất phát 12 km.',
      'exp-4': 'Trải nghiệm gốm phù hợp với nhu cầu của đoàn.',
      'exp-5': 'Trải nghiệm này có giá 175k/khách.',
    }))
    const recommendations = await buildWithProfile([
      candidate('exp-1'),
      candidate('exp-2'),
      candidate('exp-3'),
      candidate('exp-4'),
      candidate('exp-5'),
    ], PROFILE)

    expect(runChat).toHaveBeenCalledTimes(1)
    const prompt = runChat.mock.calls[0][0].map(message => message.content).join('\n')
    expect(prompt).toContain('"distance_km":27')
    expect(prompt).toContain('"price_per_person":200000')
    expect(prompt).toContain('"group_size":10')
    expect(recommendations.top_matches.map(item => item.explanation)).toEqual([
      'Không gian đan mây tre phù hợp với đoàn 10 khách và lịch ngày 10/12.',
      '',
      '',
      '',
      '',
    ])
    expect(JSON.stringify(recommendations)).not.toContain('khoảng 12 km')
  })

  it('keeps the captured live silk reason that mentions the wooden loom material', async () => {
    const capturedRawReason = JSON.parse(`{
      "exp-1":"Bạn sẽ được trải nghiệm dệt mẫu vải lụa trên khung cửi gỗ, nơi bạn có thể tập đưa thoi và dập lược."
    }`)
    configureReasonModel(structuredReasons(capturedRawReason, { key: 'highlights' }))
    const silkProfile = {
      ...PROFILE,
      matching_attributes: [{ type: 'craft_preference', value: 'silk' }],
    }
    const result = await buildWithProfile([
      candidate('exp-1', {
        experience_name: 'Dệt mẫu vải lụa trên khung cửi gỗ',
        craft_type: 'Silk/Textile',
        recommendation_facts: {
          craft: 'Dệt lụa',
          highlights: ['Khung cửi gỗ mắc sẵn', 'Tập đưa thoi, dập lược'],
        },
      }),
    ], silkProfile)

    expect(result.top_matches[0].explanation).toBe(capturedRawReason['exp-1'])
  })

  it('maps the captured live nested reasons object onto the supplied experience IDs', async () => {
    const rawResponse = JSON.parse(`{
      "reasons": {
        "exp-1": "Bạn có thể tự tay đan sản phẩm mây tre trong buổi trải nghiệm này."
      }
    }`)
    configureReasonModel(structuredReasons(rawResponse.reasons))
    const result = await buildWithProfile([candidate('exp-1')], PROFILE as typeof PROFILE)

    expect(result.top_matches[0].explanation).toBe(rawResponse.reasons['exp-1'])
  })

  it('does not use a fixed explanation when no LLM is available', async () => {
    ConversationalAiService.setClients(
      { isConfigured: () => false } as unknown as CloudflareAiClient,
      { isConfigured: () => false } as unknown as OpenRouterClient,
    )
    const result = await buildRecommendations([candidate('exp-1')])
    expect(result.top_matches[0].explanation).toBe('')
  })

  it('omits reasons when the configured LLM call fails', async () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const runChat = vi.fn(async () => ({ success: false, error: 'unavailable' }))
    ConversationalAiService.setClients(
      { isConfigured: () => true, runChat, fallbackModel: 'test' } as unknown as CloudflareAiClient,
      { isConfigured: () => false } as unknown as OpenRouterClient,
    )
    const result = await buildWithProfile([candidate('exp-1')], PROFILE)
    expect(result.top_matches[0].explanation).toBe('')
    expect(runChat).toHaveBeenCalledTimes(1)
    warning.mockRestore()
  })

  it('removes exact-id and same-workshop near-duplicate additional suggestions and prefers new workshops', async () => {
    const result = await buildRecommendations([
      ...Array.from({ length: 5 }, (_, index) => candidate(`exp-${index + 1}`)),
      candidate('exp-5'),
      candidate('exp-6', { provider_id: 'provider-exp-1', experience_name: 'Combo đan và tham quan xưởng 1' }),
      candidate('exp-7', { provider_id: 'new-provider', experience_name: 'Workshop đan giỏ tre' }),
    ])
    expect(result.additional_suggestions.map(item => item.experience_id)).toEqual(['exp-7'])
  })

  it('removes the live “Dệt lụa truyền thống” near-duplicate by normalized workshop name and title keywords', async () => {
    const top = Array.from({ length: 5 }, (_, index) => candidate(`silk-${index}`, {
      provider_id: 'provider-silk',
      provider_name: 'Xưởng dệt Vạn Phúc',
      village_id: 'village-silk',
      experience_name: index === 0 ? 'Dệt mẫu vải lụa trên khung cửi gỗ' : `Nhuộm khăn lụa màu ${index}`,
      craft_type: 'Silk/Textile',
      category: 'Workshop/Hands-on',
    }))
    const result = await buildRecommendations([
      ...top,
      candidate('near-silk', {
        provider_id: 'legacy-provider-id',
        provider_name: ' XƯỞNG DỆT   VẠN PHÚC ',
        village_id: 'village-silk',
        experience_name: 'Dệt lụa truyền thống',
        craft_type: 'Silk/Textile',
        category: 'Workshop/Hands-on',
      }),
      candidate('different-shop', {
        provider_id: 'different-provider',
        provider_name: 'Xưởng lụa khác',
        village_id: 'village-silk',
        experience_name: 'Dệt lụa trên khung cửi nhỏ',
        craft_type: 'Silk/Textile',
        category: 'Workshop/Hands-on',
      }),
    ], { ...PROFILE, matching_attributes: [{ type: 'craft_preference', value: 'silk' }] })

    expect(result.additional_suggestions.map(item => item.experience_id)).toEqual(['different-shop'])
  })

  it('prioritizes suggestions from another workshop, then another experience format', async () => {
    const top = Array.from({ length: 5 }, (_, index) => candidate(`top-${index}`, {
      provider_id: 'provider-silk',
      provider_name: 'Xưởng dệt Vạn Phúc',
      village_id: 'village-silk',
      experience_name: `Dệt khăn lụa ${index}`,
      craft_type: 'Silk/Textile',
      category: 'Workshop/Hands-on',
      duration_minutes: 90,
    }))
    const result = await buildRecommendations([
      ...top,
      candidate('other-shop', {
        provider_id: 'other-provider',
        provider_name: 'Xưởng lụa B',
        village_id: 'village-silk',
        experience_name: 'Dệt lụa trên khung cửi mới',
        craft_type: 'Silk/Textile',
        category: 'Workshop/Hands-on',
        duration_minutes: 90,
      }),
      candidate('other-format', {
        provider_id: 'provider-silk',
        provider_name: 'Xưởng dệt Vạn Phúc',
        village_id: 'village-silk',
        experience_name: 'Xem nghệ nhân dệt lụa',
        craft_type: 'Silk/Textile',
        category: 'Sightseeing',
        duration_minutes: 90,
      }),
      candidate('same-format', {
        provider_id: 'provider-silk',
        provider_name: 'Xưởng dệt Vạn Phúc',
        village_id: 'village-silk',
        experience_name: 'Nhuộm và phối màu khăn lụa',
        craft_type: 'Silk/Textile',
        category: 'Workshop/Hands-on',
        duration_minutes: 180,
      }),
    ], { ...PROFILE, matching_attributes: [{ type: 'craft_preference', value: 'silk' }] })

    expect(result.additional_suggestions.map(item => item.experience_id)).toEqual([
      'other-shop',
      'other-format',
      'same-format',
    ])
  })

  it('trims empty highlights and hides details when both reason and highlights are empty', () => {
    const view = recommendationCardView({
      experience_id: 'exp-1',
      provider_id: 'provider-1',
      explanation: ' ',
      card: { distance: '', tags: [], highlights: ['  ', ' Điểm nổi bật '] } as never,
    })
    expect(view.highlights).toEqual(['Điểm nổi bật'])
    expect(hasRecommendationDetails({ why: ' ', highlights: ['  '] })).toBe(false)
    expect(hasRecommendationDetails(view)).toBe(true)
  })
})
