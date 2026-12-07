import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CloudflareAiClient, type CloudflareChatMessage } from '@/lib/ai/cloudflare-client'
import { ConversationalAiService } from '@/lib/ai/llm-service'
import { OpenRouterClient } from '@/lib/ai/openrouter-client'
import { applyConversationDelta, validateConversationDelta } from '@/lib/ait/conversation-delta'
import { emptyConversationState } from '@/lib/ait/conversation-state'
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

function configureReasonModel(answer: Record<string, unknown>) {
  const runChat = vi.fn(async (_messages: CloudflareChatMessage[]) => ({
    success: true,
    text: JSON.stringify(answer),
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

  it('parses the captured live relative date “cuối tuần này” as an upcoming Saturday', () => {
    expect(extractTourDate('đi cuối tuần này', new Date('2026-12-06T12:00:00+07:00')))
      .toBe('2026-12-12')
  })

  it('accepts a grounded live “cuối tuần này” date delta', () => {
    const validation = validateConversationDelta(
      { date: { action: 'set', value: '2026-12-12', raw_span: 'cuối tuần này' } },
      'Đoàn 15 người, đi cuối tuần này, ngân sách 300.000 đ/khách, thích gốm',
      [],
      emptyConversationState(),
      new Date('2026-12-06T12:00:00+07:00'),
    )

    expect(validation.rejected).toEqual([])
    expect(validation.accepted.date?.value).toBe('2026-12-12')
  })

  it('uses the live 300.000 đ/khách value as per-person budget and removes the repeated budget chip', () => {
    const validation = validateConversationDelta(
      {
        budget_per_person: { action: 'set', value: 300000, raw_span: 'ngân sách 300.000 đ/khách' },
        budget_basis: { action: 'set', value: 'group_total', raw_span: 'ngân sách 300.000 đ/khách' },
      },
      'Đoàn 15 người, đi cuối tuần này, ngân sách 300.000 đ/khách, thích gốm',
      [],
      { ...emptyConversationState(), group_size: 15 },
      new Date('2026-12-06T12:00:00+07:00'),
    )

    expect(validation.rejected).toEqual([])
    expect(validation.accepted.budget_per_person?.value).toBe(300000)
    expect(validation.accepted.budget_basis?.value).toBe('per_person')
  })

  it('LLM craft arrays replace prior craft state, preserve multiple crafts, and clear to no filter', () => {
    const original = { ...emptyConversationState(), craft: 'pottery', crafts: ['pottery'] }
    const changed = validateConversationDelta(
      { craft: { action: 'set', value: ['bamboo'], raw_span: 'Đổi sang mây tre' } },
      'Đổi sang mây tre',
      [],
      original,
    )
    expect(changed.rejected).toEqual([])
    expect(applyConversationDelta(original, changed, new Date('2026-12-01')).crafts).toEqual(['bamboo'])

    const priorSilk = { ...emptyConversationState(), craft: 'silk', crafts: ['silk'] }
    const multiple = validateConversationDelta(
      { craft: { action: 'set', value: ['bamboo', 'silk'], raw_span: 'thêm mây tre nữa' } },
      'thêm mây tre nữa',
      [],
      priorSilk,
    )
    expect(applyConversationDelta(priorSilk, multiple, new Date('2026-12-01')).crafts).toEqual(['bamboo', 'silk'])

    const cleared = validateConversationDelta(
      { craft: { action: 'set', value: [], raw_span: 'Bỏ lọc nghề' } },
      'Bỏ lọc nghề',
      [],
      original,
    )
    expect(applyConversationDelta(original, cleared, new Date('2026-12-01')).crafts).toEqual([])
  })

  it('accepts and canonicalizes the captured live LLM craft phrase for A1', () => {
    const rawResponse = JSON.parse(`{
      "intent":"tour_matching",
      "conversational_reply":"Làm mây tre đan là một hoạt động thú vị.",
      "missing_primary":[],
      "conversation_delta":{
        "craft":{"action":"set","value":["mây tre đan"],"raw_span":"làm mây tre đan"}
      },
      "is_tour_complete":false,
      "follow_up_questions":[]
    }`)

    const validation = validateConversationDelta(
      rawResponse.conversation_delta,
      'Tôi muốn trải nghiệm làm mây tre đan',
      [],
      emptyConversationState(),
    )

    expect(validation.rejected).toEqual([])
    expect(validation.accepted.craft?.value).toEqual(['bamboo'])
    expect(applyConversationDelta(emptyConversationState(), validation, new Date()).crafts).toEqual(['bamboo'])
  })

  it('uses the captured A2 bad clear response as a prompt regression, not server-side intent detection', () => {
    const rawResponse = JSON.parse(`{
      "intent":"platform_guidance",
      "conversational_reply":"Bạn muốn trải nghiệm làm nón lá.",
      "missing_primary":[],
      "conversation_delta":{
        "craft":{"action":"clear","raw_span":"Thôi làm nón lá đi"},
        "follow_up_questions":[]
      }
    }`)
    const current = { ...emptyConversationState(), craft: 'silk', crafts: ['silk'] }
    const validation = validateConversationDelta(
      rawResponse.conversation_delta,
      'Thôi làm nón lá đi',
      ['Tôi thích dệt lụa'],
      current,
    )

    expect(validation.accepted.craft).toBeUndefined()
    expect(validation.rejected).toContainEqual({ slot: 'craft', reason: 'clear_not_explicitly_requested' })
    expect(applyConversationDelta(current, validation, new Date()).crafts).toEqual(['silk'])
    expect(buildSystemPrompt()).toContain(
      '“Thôi làm nón lá đi” replaces the previous craft: set craft to ["conical hat"] and keep intent as tour_matching.',
    )
    expect(buildSystemPrompt()).toContain(
      'Exact example: prior craft ["silk"] + latest “Không lụa nữa, nghề nào cũng được” → intent "tour_matching", craft action "set" with value [], then search without a craft filter.',
    )
    expect(buildSystemPrompt()).toContain(
      'Exact example: prior craft ["bamboo"] + latest “Thêm nón lá nữa” → craft ["bamboo", "conical hat"], not just ["conical hat"].',
    )
    expect(buildSystemPrompt()).toContain(
      'For craft additions, action is always "set", raw_span quotes only the latest user turn, and the set value includes prior crafts: prior ["silk"] + “Thêm mây tre nữa” → {"action":"set","value":["silk","bamboo"],"raw_span":"Thêm mây tre nữa"}.',
    )
  })

  it('uses the captured A9 raw response to keep a bare water-puppetry request on the craft-matching path', () => {
    const rawResponse = JSON.parse(`{
      "intent":"tour_matching",
      "conversation_delta":{
        "experience_types":{"action":"set","value":["Cultural Show"],"raw_span":"rối nước"}
      }
    }`)
    const validation = validateConversationDelta(
      rawResponse.conversation_delta,
      'Rối nước',
      [],
      emptyConversationState(),
    )

    expect(validation.accepted.craft).toBeUndefined()
    expect(buildSystemPrompt()).toContain(
      'Exact example: latest user turn “Rối nước” → intent "tour_matching", craft action "set" with value ["water puppetry"] and raw_span "Rối nước"; do not classify it as experience_types "Cultural Show" or platform guidance.',
    )
  })

  it('accepts the captured live A4 empty-craft response despite the harmless “ngành nghề” raw-span variant', () => {
    const rawResponse = JSON.parse(`{
      "intent":"tour_matching",
      "conversation_delta":{
        "craft":{"action":"set","value":[],"raw_span":"ngành nghề nào cũng được"}
      }
    }`)
    const current = { ...emptyConversationState(), craft: 'silk', crafts: ['silk'] }
    const validation = validateConversationDelta(
      rawResponse.conversation_delta,
      'Không lụa nữa, nghề nào cũng được',
      ['Tôi thích dệt lụa'],
      current,
    )

    expect(validation.rejected).toEqual([])
    expect(applyConversationDelta(current, validation, new Date()).crafts).toEqual([])
  })

  it.each([
    ['conical drum', 'làm kèn trống', 'Tôi muốn làm kèn trống'],
    ['conical hat', 'tò he', 'Tôi muốn làm tò he'],
  ])('does not let the captured unsupported-craft response map "%s" to a catalog craft', (value, rawSpan, userText) => {
    const rawResponse = JSON.parse(JSON.stringify({
      intent: 'tour_matching',
      conversation_delta: { craft: { action: 'set', value: [value], raw_span: rawSpan } },
    }))
    const validation = validateConversationDelta(
      rawResponse.conversation_delta,
      userText,
      [],
      emptyConversationState(),
    )

    expect(validation.accepted.craft).toBeUndefined()
    expect(validation.unsupported.craft?.value).toBe(rawSpan)
    expect(applyConversationDelta(emptyConversationState(), validation, new Date()).craft_no_data).toBe(true)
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
    const runChat = configureReasonModel({
      'exp-1': 'Không gian đan mây tre phù hợp với đoàn 10 khách và lịch ngày 10/12.',
      'exp-2': 'Không gian đan mây tre phù hợp với đoàn 10 khách và lịch ngày 10/12.',
      'exp-3': 'Xưởng cách điểm xuất phát 12 km.',
      'exp-4': 'Trải nghiệm gốm phù hợp với nhu cầu của đoàn.',
      'exp-5': 'Trải nghiệm này có giá 175k/khách.',
    })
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
    configureReasonModel(capturedRawReason)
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
    configureReasonModel(rawResponse)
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
      card: { distance: '', tags: [], highlights: ['  ', ' Điểm nổi bật ' ] } as never,
    })
    expect(view.highlights).toEqual(['Điểm nổi bật'])
    expect(hasRecommendationDetails({ why: ' ', highlights: ['  '] })).toBe(false)
    expect(hasRecommendationDetails(view)).toBe(true)
  })
})
