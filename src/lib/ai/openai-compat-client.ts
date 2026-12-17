/**
 * Free provider with an OpenAI-compatible chat API: Google Gemini (AI Studio). Cerebras and Mistral were removed (jade 16/12).
 * Chain order: Gemini → Cloudflare Workers AI → Groq. A provider without its API key is not
 * configured and is skipped. Message text is never logged; only provider, model, status and duration.
 */
import { attemptTimeoutMs, budgetExhausted, type CallBudget } from './call-budget'
import type { CloudflareAiClient, CloudflareAiResponse, CloudflareChatMessage, LlmResponseFormat } from './cloudflare-client'
import { logger } from '../log'

export interface CompatProviderSpec {
  name: 'gemini'
  url: string
  keyEnv: string
  modelEnv: string
  defaultModel: string
  /** Step 4 (jade 16/12): a model per job. "parse" reads vague messages fast (Flash); "write" writes the text after the
   * cards (since 17/12 Flash-lite too, raced with Groq). Unset → each role uses its default below, else modelEnv. */
  roleModelEnv?: { parse: string; write: string }
  /** Default model for reading messages: a fast one (jade's real run 17/12: gemini-3.8-flash timed out or gave 503). */
  parseModel?: string
  /** Default model for writing (jade 17/12: gemini-4-hydrogen answered 0/22 in the real run, 15 time-outs and 6× 503). */
  writeModel?: string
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
    roleModelEnv: { parse: 'GEMINI_PARSE_MODEL', write: 'GEMINI_WRITE_MODEL' },
    parseModel: 'gemini-3.5-flash-lite',
    writeModel: 'gemini-3.5-flash-lite',
    reasoning: () => ({ reasoning_effort: 'low' }),
  },
]

export type ModelRole = 'parse' | 'write'
type ChatOptions = { model?: string; temperature?: number; max_tokens?: number; response_format?: LlmResponseFormat; role?: ModelRole; skipCloudflare?: boolean } & CallBudget

const clean = (value: string | undefined) => value?.trim().replace(/^["']|["']$/g, '').trim() || undefined

export class OpenAiCompatClient {
  constructor(readonly spec: CompatProviderSpec, private readonly timeoutDefaultMs = 25_000) {}

  get apiKey(): string | undefined { return clean(process.env[this.spec.keyEnv]) }
  get model(): string { return clean(process.env[this.spec.modelEnv]) ?? this.spec.defaultModel }
  modelFor(role?: ModelRole): string {
    if (role === 'parse' && this.spec.roleModelEnv) return clean(process.env[this.spec.roleModelEnv.parse]) ?? this.spec.parseModel ?? this.spec.defaultModel
    if (role === 'write' && this.spec.roleModelEnv) return clean(process.env[this.spec.roleModelEnv.write]) ?? this.spec.writeModel ?? this.model
    return this.model
  }
  isConfigured(): boolean { return Boolean(this.apiKey) }

  private async post(messages: CloudflareChatMessage[], options: ChatOptions | undefined, format: LlmResponseFormat | undefined) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), attemptTimeoutMs(this.timeoutDefaultMs, options))
    const model = this.modelFor(options?.role)
    const reasoning = this.spec.reasoning?.(model)
    try {
      const response = await fetch(this.spec.url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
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

  async runChat(messages: CloudflareChatMessage[], options?: ChatOptions): Promise<CloudflareAiResponse> {
    const name = this.spec.name
    const model = this.modelFor(options?.role)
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
        return { success: false, status: result.status, isQuotaExhausted: result.status === 429, isNetworkError: false, error: `${name} API error (${result.status})`, modelUsed: model }
      }
      const parsed = JSON.parse(result.bodyText)
      const choice = parsed.choices?.[0]
      const text = typeof choice?.message?.content === 'string' ? choice.message.content : ''
      if (!text.trim() || choice?.finish_reason === 'length') {
        return { success: false, isQuotaExhausted: false, isNetworkError: false, error: `${name} returned empty or truncated content`, modelUsed: model }
      }
      return { success: true, text, rawResponse: parsed, isQuotaExhausted: false, isNetworkError: false, modelUsed: `${name}:${parsed.model || model}` }
    } catch (error: any) {
      return { success: false, isQuotaExhausted: false, isNetworkError: true, error: error?.name === 'AbortError' ? `${name} timed out` : `${name} network error`, modelUsed: model }
    }
  }
}

/**
 * The primary "client" the AI service calls: tries Gemini, then Cloudflare. A call that
 * names a model (the anti-repetition retry) is a Cloudflare model and goes to Cloudflare only.
 */
export class PriorityChainClient {
  constructor(private readonly first: OpenAiCompatClient[], private readonly cloudflare: CloudflareAiClient) {}

  get fallbackModel(): string { return this.cloudflare.fallbackModel }

  isConfigured(): boolean {
    return this.first.some(client => client.isConfigured()) || this.cloudflare.isConfigured()
  }

  async runChat(messages: CloudflareChatMessage[], options?: ChatOptions): Promise<CloudflareAiResponse> {
    if (!options?.model) {
      for (const client of this.first) {
        if (!client.isConfigured()) continue
        const startedAt = performance.now()
        const response = await client.runChat(messages, options)
        logger.info('[AIT] provider attempt completed', {
          provider: client.spec.name,
          model: client.modelFor(options?.role),
          status: response.status,
          duration_ms: Math.round(performance.now() - startedAt),
          outcome: response.success ? 'response' : response.isQuotaExhausted ? 'quota' : 'unusable',
        })
        if (response.success && response.text) return response
      }
    }
    if (!this.cloudflare.isConfigured() || options?.skipCloudflare) return { success: false, isQuotaExhausted: false, isNetworkError: false, error: 'no provider answered' }
    const { role: _role, skipCloudflare: _skip, ...cloudflareOptions } = options ?? {}
    return this.cloudflare.runChat(messages, cloudflareOptions)
  }
}

export function priorityChain(cloudflare: CloudflareAiClient): CloudflareAiClient {
  return new PriorityChainClient(COMPAT_PROVIDERS.map(spec => new OpenAiCompatClient(spec)), cloudflare) as unknown as CloudflareAiClient
}
