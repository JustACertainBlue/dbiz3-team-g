import { afterEach, describe, expect, it } from 'vitest'
import { AiServiceUnavailableError, ConversationalAiService } from '@/lib/ai/llm-service'
import { CloudflareAiClient } from '@/lib/ai/cloudflare-client'
import { OpenRouterClient } from '@/lib/ai/openrouter-client'
import { applyStructuredStateUpdate } from '@/lib/ait/conversation-delta'
import { emptyConversationState } from '@/lib/ait/conversation-state'
import { ALL_CATALOG_CRAFT_ENUMS } from '@/lib/matching/craft-taxonomy'
import { hanoiDate } from '@/lib/booking/clock'

// OpenRouter is off by default since 16/12 (jade); these tests cover it as the opt-in last fallback.
process.env.AIT_OPENROUTER = '1'

const response = (text: string) => ({ success: true, text, isQuotaExhausted: false, isNetworkError: false })
const valid = JSON.stringify({
  intent: 'tour_matching',
  conversational_reply: 'Mình đã ghi nhận yêu cầu làm gốm của đoàn.',
  state_update: {
    craft: { action: 'set', crafts: ['pottery'], unsupported_craft: null },
    group_size: { action: 'keep', value: null },
    date: { action: 'keep', expr: null },
    budget: { action: 'keep', amount_vnd: null, scope: 'unspecified' },
    pickup: { status: 'keep', area: null, other_text: null },
    ranking_preference: { action: 'keep', value: 'none' },
    radius_km: { action: 'keep', value: null },
    excluded_crafts: [],
  },
})

afterEach(() => ConversationalAiService.setClients(new CloudflareAiClient(), new OpenRouterClient()))

describe('AIT review regressions', () => {
  it('retries invalid model JSON once and accepts a valid structured response', async () => {
    let call = 0
    const cloudflare = {
      isConfigured: () => true,
      runChat: async () => (++call === 1 ? response('plain text') : response(valid)),
    } as unknown as CloudflareAiClient
    ConversationalAiService.setClients(cloudflare, new OpenRouterClient({ apiKey: '' }))
    await expect(ConversationalAiService.processConversation([{ sender: 'Agency', text: 'Tìm tour làm gốm' }]))
      .resolves.toMatchObject({
        intent: 'tour_matching',
        state_update: { craft: { action: 'set', crafts: ['pottery'] } },
      })
    expect(call).toBe(2)
  })

  it('fails closed when both structured response attempts are invalid', async () => {
    let call = 0
    const cloudflare = {
      isConfigured: () => true,
      runChat: async () => (++call === 1 ? response('plain text') : response('{"intent":"bad"}')),
    } as unknown as CloudflareAiClient
    ConversationalAiService.setClients(cloudflare, new OpenRouterClient({ apiKey: '' }))
    await expect(ConversationalAiService.processConversation([{ sender: 'Agency', text: 'Tìm tour làm gốm' }]))
      .rejects.toBeInstanceOf(AiServiceUnavailableError)
    expect(call).toBe(2)
  })

  it('falls back to OpenRouter with json_schema when Cloudflare JSON retry fails at provider level', async () => {
    let cloudflareCalls = 0
    const cloudflare = {
      isConfigured: () => true,
      runChat: async () => ++cloudflareCalls === 1
        ? response('not json')
        : { success: false, error: 'network unavailable', isQuotaExhausted: false, isNetworkError: true },
    } as unknown as CloudflareAiClient
    const runChat = async (_messages: unknown, options?: { response_format?: { type: string } }) => {
      expect(options?.response_format?.type).toBe('json_schema')
      return { ...response(valid), modelUsed: 'fallback-test' }
    }
    const openRouter = { isConfigured: () => true, runChat } as unknown as OpenRouterClient
    ConversationalAiService.setClients(cloudflare, openRouter)
    await expect(ConversationalAiService.processConversation([{ sender: 'Agency', text: 'Tìm tour làm gốm' }]))
      .resolves.toMatchObject({
        intent: 'tour_matching',
        state_update: { craft: { action: 'set', crafts: ['pottery'] } },
        modelUsed: 'openrouter:fallback-test',
      })
    expect(cloudflareCalls).toBe(2)
  })

  it('keeps included crafts and excludes only excluded_crafts', () => {
    const out = applyStructuredStateUpdate(emptyConversationState(), {
      craft: { action: 'set', crafts: ['pottery', 'silk', 'embroidery'], unsupported_craft: null },
      group_size: { action: 'keep', value: null },
      date: { action: 'keep', expr: null },
      budget: { action: 'keep', amount_vnd: null, scope: 'unspecified' },
      pickup: { status: 'keep', area: null, other_text: null },
      ranking_preference: { action: 'keep', value: 'none' },
      radius_km: { action: 'keep', value: null },
      excluded_crafts: ['embroidery'],
    }, new Date('2026-11-01T00:00:00Z'), ALL_CATALOG_CRAFT_ENUMS)
    expect(out.state.crafts).toEqual(['pottery', 'silk'])
    expect(out.state.exclusions.crafts).toEqual(['embroidery'])
  })

  it('uses Hanoi calendar dates across month, year and leap-day boundaries', () => {
    expect(hanoiDate(Date.parse('2026-01-31T17:30:00Z'))).toBe('2026-02-01')
    expect(hanoiDate(Date.parse('2026-12-31T17:30:00Z'))).toBe('2027-01-01')
    expect(hanoiDate(Date.parse('2024-02-29T16:30:00Z'))).toBe('2024-02-29')
  })
})
