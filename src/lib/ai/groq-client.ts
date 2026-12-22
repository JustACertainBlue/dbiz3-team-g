/**
 * Groq AI Client (OpenAI-compatible chat completions).
 * Second provider in the chain Cloudflare Workers AI -> Groq -> OpenRouter. Used when Cloudflare is out of quota,
 * unavailable or returns unusable output. Without GROQ_API_KEY the client is simply not configured and is skipped.
 */
import { attemptTimeoutMs, budgetExhausted, type CallBudget } from './call-budget'
import type { OpenRouterChatMessage, OpenRouterResponse } from './openrouter-client'
import { logger } from '../log'

export type GroqChatMessage = OpenRouterChatMessage
export type GroqResponse = OpenRouterResponse
type ResponseFormat = { type: 'json_object' } | { type: 'json_schema'; json_schema: Record<string, unknown> }

export interface GroqClientOptions {
  apiKey?: string
  primaryModel?: string
  fallbackModels?: string[]
  timeoutMs?: number
}

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions'
// llama-3.3-70b-versatile is gone from Groq (404 in jade's real run 17/12); gpt-oss-20b is fast and supports strict JSON.
const DEFAULT_MODEL = 'openai/gpt-oss-20b'

/** gpt-oss models support strict json_schema and spend tokens on reasoning first. */
const isGptOss = (model: string) => model.startsWith('openai/gpt-oss')

export class GroqClient {
  private readonly options?: GroqClientOptions

  constructor(options?: GroqClientOptions) {
    this.options = options
  }

  get apiKey(): string | undefined {
    return this.options?.apiKey || process.env.GROQ_API_KEY
  }

  get primaryModel(): string {
    // Tolerate quotes and spaces copied into .env values.
    const fromEnv = process.env.GROQ_MODEL?.trim().replace(/^["']|["']$/g, '').trim()
    return this.options?.primaryModel || fromEnv || DEFAULT_MODEL
  }

  get fallbackModels(): string[] {
    if (this.options?.fallbackModels) return this.options.fallbackModels
    return (process.env.GROQ_FALLBACK_MODELS ?? '').split(',').map(m => m.trim().replace(/^["']|["']$/g, '')).filter(Boolean)
  }

  get timeoutMs(): number {
    const configured = Number(process.env.AIT_BACKEND_TIMEOUT_MS)
    return this.options?.timeoutMs || (Number.isFinite(configured) && configured > 0 ? configured : 25000)
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey && this.apiKey.trim().length > 0)
  }

  /** 429 (rate limit or daily quota) is the only status that always means "out of capacity". */
  static isQuotaExhaustionError(status: number, errorBodyText: string): boolean {
    if (status === 429) return true
    const lower = errorBodyText.toLowerCase()
    return lower.includes('rate limit') || lower.includes('quota') || lower.includes('tokens per day')
  }

  private async request(model: string, messages: GroqChatMessage[], options: ({ temperature?: number; max_tokens?: number; response_format?: ResponseFormat } & CallBudget) | undefined, format: ResponseFormat | undefined) {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), attemptTimeoutMs(this.timeoutMs, options))
    try {
      const response = await fetch(GROQ_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages,
          temperature: options?.temperature ?? 0.3,
          // Reasoning tokens count against the limit, so gpt-oss needs more room and low effort to leave room for the JSON.
          ...(isGptOss(model)
            ? { max_completion_tokens: Math.max(options?.max_tokens ?? 2048, 4096), reasoning_effort: 'low' }
            : { max_tokens: options?.max_tokens ?? 2048 }),
          ...(format ? { response_format: format } : {}),
        }),
        signal: controller.signal,
      })
      return { status: response.status, ok: response.ok, bodyText: await response.text() }
    } finally {
      clearTimeout(timeoutId)
    }
  }

  async runChat(
    messages: GroqChatMessage[],
    options?: { model?: string; temperature?: number; max_tokens?: number; response_format?: ResponseFormat } & CallBudget,
  ): Promise<GroqResponse> {
    if (!this.isConfigured()) {
      return { success: false, isQuotaExhausted: false, isNetworkError: false, error: 'Groq API key not configured (GROQ_API_KEY missing)' }
    }
    if (budgetExhausted(this.timeoutMs, options)) {
      return { success: false, isQuotaExhausted: false, isNetworkError: true, error: 'AIT call budget used up' }
    }
    const model = options?.model || this.primaryModel
    // Only gpt-oss accepts json_schema; other models get plain JSON mode (the prompt already demands JSON).
    let format: ResponseFormat | undefined = options?.response_format
    if (format?.type === 'json_schema' && !isGptOss(model)) format = { type: 'json_object' }

    try {
      let result = await this.request(model, messages, options, format)
      // The model refused the response format: retry once in plain JSON mode before giving up on Groq.
      if (!result.ok && result.status === 400 && format?.type === 'json_schema') {
        logger.warn('[AIT] Groq rejected JSON schema; retrying in JSON mode', { provider: 'groq', model })
        result = await this.request(model, messages, options, { type: 'json_object' })
      } else if (!result.ok && result.status === 400 && format?.type === 'json_object') {
        // JSON mode refused or its check failed (real run 17/12: 6 of 16 writing calls): once more without it;
        // the prompt already asks for JSON and the caller checks the answer.
        result = await this.request(model, messages, options, undefined)
      }
      if (!result.ok) {
        return {
          success: false,
          status: result.status,
          isQuotaExhausted: GroqClient.isQuotaExhaustionError(result.status, result.bodyText),
          isNetworkError: false,
          error: `Groq API error (${result.status})`,
          modelUsed: model,
        }
      }
      let parsed: any
      try {
        parsed = JSON.parse(result.bodyText)
      } catch {
        return { success: false, isQuotaExhausted: false, isNetworkError: false, error: 'Groq returned a non-JSON body', modelUsed: model }
      }
      const choice = parsed.choices?.[0]
      const text = typeof choice?.message?.content === 'string' ? choice.message.content : ''
      // Cut off (reasoning used the budget) or empty content: unusable, let the next provider answer.
      if (!text.trim() || choice?.finish_reason === 'length') {
        return { success: false, isQuotaExhausted: false, isNetworkError: false, error: 'Groq returned empty or truncated content', modelUsed: parsed.model || model }
      }
      return { success: true, text, rawResponse: parsed, isQuotaExhausted: false, isNetworkError: false, modelUsed: parsed.model || model }
    } catch (err: any) {
      const isTimeout = err?.name === 'AbortError'
      return {
        success: false,
        isQuotaExhausted: false,
        isNetworkError: true,
        error: isTimeout ? `Groq request timed out after ${this.timeoutMs}ms` : 'Groq network error',
        modelUsed: model,
      }
    }
  }
}
