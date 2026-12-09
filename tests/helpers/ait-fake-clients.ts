import { vi } from 'vitest'
import { ConversationalAiService } from '@/lib/ai/llm-service'
import { CloudflareAiClient, type CloudflareChatMessage, type LlmResponseFormat } from '@/lib/ai/cloudflare-client'
import { OpenRouterClient } from '@/lib/ai/openrouter-client'
import { GroqClient } from '@/lib/ai/groq-client'

// Fake AI providers for tests. No test ever calls a real model API.

export interface FakeModelAnswer {
  intent?: 'tour_matching' | 'platform_guidance' | 'out_of_scope' | 'sensitive_or_unavailable'
  conversational_reply?: string
  state_update?: Record<string, unknown>
  follow_up_text?: string
  [key: string]: unknown
}

export const EMPTY_STATE_UPDATE = {
  craft: { action: 'keep', crafts: [], unsupported_craft: null },
  group_size: { action: 'keep', value: null },
  date: { action: 'keep', expr: null },
  budget: { action: 'keep', amount_vnd: null, scope: 'unspecified' },
  pickup: { status: 'keep', area: null, other_text: null },
  ranking_preference: { action: 'keep', value: 'none' },
  radius_km: { action: 'keep', value: null },
  excluded_crafts: [],
}

export function installFakeModel(answer: FakeModelAnswer | ((messages: CloudflareChatMessage[]) => FakeModelAnswer)) {
  const runChat = vi.fn(async (
    _messages: CloudflareChatMessage[],
    _options?: { model?: string; temperature?: number; max_tokens?: number; response_format?: LlmResponseFormat },
  ) => {
    const value = typeof answer === 'function' ? answer(_messages) : answer
    return {
      success: true,
      text: JSON.stringify({
        intent: 'tour_matching',
        conversational_reply: 'Mình đã ghi nhận yêu cầu của đoàn.',
        state_update: value.state_update ?? EMPTY_STATE_UPDATE,
        ...value,
      }),
      modelUsed: 'fake-model',
    }
  })
  ConversationalAiService.setClients(
    { isConfigured: () => true, runChat, fallbackModel: 'fake-fallback' } as unknown as CloudflareAiClient,
    { isConfigured: () => false } as unknown as OpenRouterClient,
  )
  return runChat
}

export function installUnavailableModel() {
  ConversationalAiService.setClients(
    { isConfigured: () => false } as unknown as CloudflareAiClient,
    { isConfigured: () => false } as unknown as OpenRouterClient,
  )
}

export function installFailingModel() {
  const runChat = vi.fn(async () => ({ success: false, error: 'boom' }))
  ConversationalAiService.setClients(
    { isConfigured: () => true, runChat, fallbackModel: 'fake-fallback' } as unknown as CloudflareAiClient,
    { isConfigured: () => true, runChat } as unknown as OpenRouterClient,
  )
  return runChat
}

export function restoreRealClients() {
  ConversationalAiService.setClients(new CloudflareAiClient(), new OpenRouterClient(), new GroqClient())
}
