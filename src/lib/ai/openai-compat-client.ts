/**
 * Free providers with an OpenAI-compatible chat API: Google Gemini (AI Studio), Cerebras and Mistral (jade 16/12).
 * Chain order: Gemini → Cerebras → Mistral → Cloudflare Workers AI → Groq. A provider without its API key is not
 * configured and is skipped. Message text is never logged; only provider, model, status and duration.
 */
import { attemptTimeoutMs, budgetExhausted, type CallBudget } from './call-budget'
import type { CloudflareAiClient, CloudflareAiResponse, CloudflareChatMessage, LlmResponseFormat } from './cloudflare-client'
import { logger } from '../log'

export interface CompatProviderSpec {
  name: 'gemini' | 'cerebras' | 'mistral'
  url: string
  keyEnv: string
  modelEnv: string
  defaultModel: string
  /** Extra body fields for reasoning models, so the JSON answer is not cut off by thinking tokens. */
  reasoning?: (model: string) => Record<string, unknown> | undefined
}

export const COMPAT_PROVIDERS: CompatProviderSpec[] = [
  {
    name: 'gemini',
    url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    keyEnv: 'GEMINI_API_KEY',
    modelEnv: 'GEMINI_MODEL',
    defaultModel: 'gemini-3.8-flash',
    reasoning: () => ({ reasoning_effort: 'low' }),
  },
  {
    name: 'cerebras',
    url: 'https://api.cerebras.ai/v1/chat/completions',
    keyEnv: 'CEREBRAS_API_KEY',
    modelEnv: 'CEREBRAS_MODEL',
    defaultModel: 'gpt-oss-120b',
    reasoning: model => (model.startsWith('gpt-oss') ? { reasoning_effort: 'low' } : undefined),
  },
  {
    name: 'mistral',
    url: 'https://api.mistral.ai/v1/chat/completions',
    keyEnv: 'MISTRAL_API_KEY',
    modelEnv: 'MISTRAL_MODEL',
    defaultModel: 'mistral-small-latest',
  },
]

const clean = (value: string | undefined) => value?.trim().replace(/^["']|["']$/g, '').trim() || undefined

export class OpenAiCompatClient {
  constructor(readonly spec: CompatProviderSpec, private readonly timeoutDefaultMs = 25_000) {}

  get apiKey(): string | undefined { return clean(process.env[this.spec.keyEnv]) }
  get model(): string { return clean(process.env[this.spec.modelEnv]) ?? this.spec.defaultModel }
  isConfigured(): boolean { return Boolean(this.apiKey) }

  private async post(messages: CloudflareChatMessage[], options: ({ temperature?: number; max_tokens?: number } & CallBudget) | undefined, format: LlmResponseFormat | undefined) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), attemptTimeoutMs(this.timeoutDefaultMs, options))
    const reasoning = this.spec.reasoning?.(this.model)
    try {
      const response = await fetch(this.spec.url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.model,
          messages,
          temperature: options?.temperature ?? 0.3,
          // Thinking tokens count against the limit: leave room for the JSON answer.
          max_tokens: reasoning ? Math.max(options?.max_tokens ?? 2048, 2048) : options?.max_tokens ?? 2048,
          ...(reasoning ?? {}),
          ...(format ? { response_format: format } : {}),
        }),
        signal: controller.signal,
      })
      return { status: response.status, ok: response.ok, bodyText: await response.text() }
    } finally {
      clearTimeout(timer)
    }
  }

  async runChat(
    messages: CloudflareChatMessage[],
    options?: { model?: string; temperature?: number; max_tokens?: number; response_format?: LlmResponseFormat } & CallBudget,
  ): Promise<CloudflareAiResponse> {
    const name = this.spec.name
    if (!this.isConfigured()) return { success: false, isQuotaExhausted: false, isNetworkError: false, error: `${name} not configured` }
    if (budgetExhausted(this.timeoutDefaultMs, options)) return { success: false, isQuotaExhausted: false, isNetworkError: true, error: 'AIT call budget used up' }
    // Plain JSON mode everywhere (the prompts already describe the JSON); a strict schema is not portable across providers.
    let format: LlmResponseFormat | undefined = options?.response_format ? { type: 'json_object' } : undefined
    try {
      let result = await this.post(messages, options, format)
      if (!result.ok && result.status === 400 && format) {
        // The provider refused JSON mode: once more without it.
        format = undefined
        result = await this.post(messages, options, format)
      }
      if (!result.ok) {
        return { success: false, status: result.status, isQuotaExhausted: result.status === 429, isNetworkError: false, error: `${name} API error (${result.status})`, modelUsed: this.model }
      }
      const parsed = JSON.parse(result.bodyText)
      const choice = parsed.choices?.[0]
      const text = typeof choice?.message?.content === 'string' ? choice.message.content : ''
      if (!text.trim() || choice?.finish_reason === 'length') {
        return { success: false, isQuotaExhausted: false, isNetworkError: false, error: `${name} returned empty or truncated content`, modelUsed: this.model }
      }
      return { success: true, text, rawResponse: parsed, isQuotaExhausted: false, isNetworkError: false, modelUsed: `${name}:${parsed.model || this.model}` }
    } catch (error: any) {
      return { success: false, isQuotaExhausted: false, isNetworkError: true, error: error?.name === 'AbortError' ? `${name} timed out` : `${name} network error`, modelUsed: this.model }
    }
  }
}

/**
 * The primary "client" the AI service calls: tries Gemini, Cerebras, Mistral in order, then Cloudflare. A call that
 * names a model (the anti-repetition retry) is a Cloudflare model and goes to Cloudflare only.
 */
export class PriorityChainClient {
  constructor(private readonly first: OpenAiCompatClient[], private readonly cloudflare: CloudflareAiClient) {}

  get fallbackModel(): string { return this.cloudflare.fallbackModel }

  isConfigured(): boolean {
    return this.first.some(client => client.isConfigured()) || this.cloudflare.isConfigured()
  }

  async runChat(
    messages: CloudflareChatMessage[],
    options?: { model?: string; temperature?: number; max_tokens?: number; response_format?: LlmResponseFormat } & CallBudget,
  ): Promise<CloudflareAiResponse> {
    if (!options?.model) {
      for (const client of this.first) {
        if (!client.isConfigured()) continue
        const startedAt = performance.now()
        const response = await client.runChat(messages, options)
        logger.info('[AIT] provider attempt completed', {
          provider: client.spec.name,
          model: client.model,
          status: response.status,
          duration_ms: Math.round(performance.now() - startedAt),
          outcome: response.success ? 'response' : response.isQuotaExhausted ? 'quota' : 'unusable',
        })
        if (response.success && response.text) return response
      }
    }
    if (!this.cloudflare.isConfigured()) return { success: false, isQuotaExhausted: false, isNetworkError: false, error: 'no provider answered' }
    return this.cloudflare.runChat(messages, options)
  }
}

export function priorityChain(cloudflare: CloudflareAiClient): CloudflareAiClient {
  return new PriorityChainClient(COMPAT_PROVIDERS.map(spec => new OpenAiCompatClient(spec)), cloudflare) as unknown as CloudflareAiClient
}
