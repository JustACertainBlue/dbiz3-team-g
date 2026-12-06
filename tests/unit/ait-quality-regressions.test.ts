import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { CloudflareAiClient, type CloudflareChatMessage } from '@/lib/ai/cloudflare-client'
import { ConversationalAiService } from '@/lib/ai/llm-service'
import { OpenRouterClient } from '@/lib/ai/openrouter-client'
import { applyConversationDelta, validateConversationDelta } from '@/lib/ait/conversation-delta'
import { emptyConversationState } from '@/lib/ait/conversation-state'
import { demoRepository } from '@/lib/demo/json-repository'
import { hasRecommendationDetails, recommendationCardView } from '@/app/ai-matching/card-view'
import { applyHardConstraints } from '@/lib/matching/constraint-engine'
import { retrieveCandidates } from '@/lib/matching/candidate-repo'
import { buildRecommendations } from '@/lib/matching/recommendation-service'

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

function configureReasonModel(answer: Record<string, string>) {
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

    const multiple = validateConversationDelta(
      { craft: { action: 'set', value: ['bamboo', 'silk'], raw_span: 'thêm lụa' } },
      'thêm lụa',
      [],
      original,
    )
    expect(applyConversationDelta(original, multiple, new Date('2026-12-01')).crafts).toEqual(['bamboo', 'silk'])

    const cleared = validateConversationDelta(
      { craft: { action: 'set', value: [], raw_span: 'Bỏ lọc nghề' } },
      'Bỏ lọc nghề',
      [],
      original,
    )
    expect(applyConversationDelta(original, cleared, new Date('2026-12-01')).crafts).toEqual([])
  })

  it('applies the current craft as a hard constraint instead of a ranking bonus', async () => {
    const result = await applyHardConstraints([
      { experience_id: 'bamboo', name: 'Đan mây tre', craft_type: 'Other', price_per_person: 1, max_participants: 20 },
      { experience_id: 'pottery', name: 'Nặn gốm', craft_type: 'Ceramics', price_per_person: 1, max_participants: 20 },
    ], { craft_preferences: ['bamboo'] } as never)
    expect(result.eligible_candidates.map(item => item.experience_id)).toEqual(['bamboo'])
  })

  it('excludes the demo provider and bracketed demo names, but retains an unbracketed "Demo" name', async () => {
    const repo = demoRepository()
    const demoProvider = DEMO_IDENTITIES.provider.providerId
    const demoExperience = repo.find('experiences', row => row.provider_id === demoProvider)!
    const phuVinh = repo.find('experiences', row => row.provider_id === '0858b5e8-89e1-577f-904a-562150c4fe4f')!
    repo.update('experiences', row => row.experience_id === phuVinh.experience_id, { name: '[ dEmO ] thử nghiệm' })
    const quatDong = repo.find('provider_profile_versions', row => row.provider_id === '484e5f78-4ebf-555b-8643-e180d3542ecf')!
    repo.update('provider_profile_versions', row => row.provider_id === quatDong.provider_id, { business_name: '[DEMO] xưởng không hiển thị' })
    const realDemoName = repo.find('experiences', row => row.provider_id === '70efa801-a908-5e16-8510-fd094fbdc020')!
    repo.update('experiences', row => row.experience_id === realDemoName.experience_id, { name: 'Demo đan thủ công' })

    const candidates = await retrieveCandidates()
    expect(candidates.some(item => item.provider_id === demoProvider)).toBe(false)
    expect(candidates.some(item => item.name === '[ dEmO ] thử nghiệm')).toBe(false)
    expect(candidates.some(item => item.provider_name === '[DEMO] xưởng không hiển thị')).toBe(false)
    expect(candidates.some(item => item.name === 'Demo đan thủ công')).toBe(true)
    expect(demoExperience).toBeDefined()

    const runChat = configureReasonModel({})
    await buildWithProfile(candidates, PROFILE)
    const prompt = runChat.mock.calls[0][0].map(message => message.content).join('\n')
    expect(prompt).not.toContain('[ dEmO ] thử nghiệm')
    expect(prompt).not.toContain('[DEMO] xưởng không hiển thị')
    expect(prompt).toContain('Demo đan thủ công')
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
