/**
 * Cloudflare Workers AI Client
 * Uses the official Cloudflare Workers AI REST API endpoint:
 * https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/ai/run/{MODEL}
 *
 * Enforces:
 * - Free allocation only (10,000 Neurons/day).
 * - Primary and ordered fallback models are configurable through CLOUDFLARE_AI_MODEL and
 *   CLOUDFLARE_AI_FALLBACK_MODELS.
 * - Quota exhaustion classification.
 * - Zero paid fallback.
 */
import { attemptTimeoutMs, budgetExhausted, type CallBudget } from './call-budget'
import { logger } from '../log'

export interface CloudflareChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface CloudflareAiResponse {
  success: boolean
  text?: string
  rawResponse?: any
  usage?: { neurons?: number }
  error?: string
  status?: number
  isQuotaExhausted: boolean
  isNetworkError: boolean
  modelUsed?: string
}

export interface CloudflareClientOptions {
  accountId?: string
  apiToken?: string
  primaryModel?: string
  fallbackModel?: string
  fallbackModels?: string[]
  timeoutMs?: number
}

export type LlmResponseFormat =
  | { type: 'json_object' }
  | { type: 'json_schema'; json_schema: Record<string, unknown> }

export class CloudflareAiClient {
  private readonly options?: CloudflareClientOptions

  constructor(options?: CloudflareClientOptions) {
    this.options = options
  }

  get accountId(): string | undefined {
    return this.options?.accountId || process.env.CLOUDFLARE_ACCOUNT_ID
  }

  get apiToken(): string | undefined {
    return this.options?.apiToken || process.env.CLOUDFLARE_API_TOKEN
  }

  get primaryModel(): string {
    return this.options?.primaryModel || process.env.CLOUDFLARE_AI_MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
  }

  get fallbackModel(): string {
    return this.fallbackModels[0] || this.primaryModel
  }

  get fallbackModels(): string[] {
    const configured = this.options?.fallbackModels
      ?? (process.env.CLOUDFLARE_AI_FALLBACK_MODELS?.trim()
        ? process.env.CLOUDFLARE_AI_FALLBACK_MODELS.split(',')
        : this.options?.fallbackModel
          ? [this.options.fallbackModel]
          : process.env.CLOUDFLARE_AI_FALLBACK_MODEL?.trim()
            ? [process.env.CLOUDFLARE_AI_FALLBACK_MODEL]
            : ['@cf/zai-org/glm-4.7-flash', '@cf/meta/llama-3.1-8b-instruct'])
    return [...new Set(configured.map(model => model.trim()).filter(model => model && model !== this.primaryModel))]
  }

  get timeoutMs(): number {
    const configured = Number(process.env.AIT_BACKEND_TIMEOUT_MS)
    return this.options?.timeoutMs || (Number.isFinite(configured) && configured > 0 ? configured : 30000)
  }

  isConfigured(): boolean {
    return Boolean(this.accountId && this.apiToken)
  }

  /**
   * Evaluates whether an HTTP error status and body indicate confirmed quota exhaustion.
   */
  static isQuotaExhaustionError(status: number, errorBodyText: string): boolean {
    if (status !== 429) return false
    const lower = errorBodyText.toLowerCase()
    const indicatesDailyAllocation = /\b(?:daily|per day|each day|24[- ]hour)\b/.test(lower)
    const indicatesAllocation = /\b(?:quota|neuron|allocation|usage limit|free tier limit|10016|4006)\b/.test(lower)
    return indicatesDailyAllocation && indicatesAllocation
  }

  async runChat(
    messages: CloudflareChatMessage[],
    options?: { model?: string; temperature?: number; max_tokens?: number; response_format?: LlmResponseFormat } & CallBudget
  ): Promise<CloudflareAiResponse> {
    if (!this.isConfigured()) {
      return {
        success: false,
        isQuotaExhausted: false,
        isNetworkError: false,
        error: 'Cloudflare credentials not configured (CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN missing)',
      }
    }

    const modelToUse = options?.model || this.primaryModel
    const candidates = options?.model ? [modelToUse] : [modelToUse, ...this.fallbackModels]
    let lastFailure: CloudflareAiResponse | undefined

    for (const model of [...new Set(candidates)]) {
      if (lastFailure && budgetExhausted(this.timeoutMs, options)) break
      const startedAt = performance.now()
      const response = await this.executeRequest(model, messages, options)
      logger.info('[AIT] Cloudflare model attempt completed', {
        provider: 'cloudflare',
        model,
        duration_ms: Math.round(performance.now() - startedAt),
        status: response.status,
        outcome: response.success && response.text?.trim()
          ? 'success'
          : response.isQuotaExhausted
            ? 'quota_exhausted'
            : response.isNetworkError
              ? 'network_error'
              : response.status
                ? 'http_error'
                : 'empty_response',
        ...(response.usage?.neurons !== undefined ? { neurons: response.usage.neurons } : {}),
      })
      if (response.success && response.text?.trim()) return response
      lastFailure = response
      if (response.isQuotaExhausted || response.status === 429 || response.status === 503) break
    }

    return lastFailure ?? {
      success: false,
      isQuotaExhausted: false,
      isNetworkError: false,
      error: 'No Cloudflare AI models were configured.',
    }
  }

  private async executeRequest(
    model: string,
    messages: CloudflareChatMessage[],
    options?: { temperature?: number; max_tokens?: number; response_format?: LlmResponseFormat } & CallBudget
  ): Promise<CloudflareAiResponse> {
    if (budgetExhausted(this.timeoutMs, options)) {
      return { success: false, isQuotaExhausted: false, isNetworkError: true, error: 'AIT call budget used up' }
    }
    const url = `https://api.cloudflare.com/client/v4/accounts/${this.accountId}/ai/run/${model}`
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), attemptTimeoutMs(this.timeoutMs, options))

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messages,
          temperature: options?.temperature ?? 0.3,
          max_tokens: options?.max_tokens ?? 2048,
          ...(options?.response_format ? { response_format: options.response_format } : {}),
        }),
        signal: controller.signal,
      })

      clearTimeout(timeoutId)
      const status = response.status
      const bodyText = await response.text()

      if (!response.ok) {
        const isQuota = CloudflareAiClient.isQuotaExhaustionError(status, bodyText)
        return {
          success: false,
          status,
          isQuotaExhausted: isQuota,
          isNetworkError: false,
          error: `Cloudflare API error (${status}): ${bodyText}`,
          modelUsed: model,
        }
      }

      let parsed: any
      try {
        parsed = JSON.parse(bodyText)
      } catch {
        return {
          success: true,
          text: bodyText,
          isQuotaExhausted: false,
          isNetworkError: false,
          modelUsed: model,
        }
      }

      // Handle Cloudflare Workers AI response:
      // Format 1: OpenAI chat completion format (e.g. @cf/zai-org/glm-4.7-flash): { result: { choices: [{ message: { content: "...", reasoning: "..." } }] } }
      // Format 2: Standard Workers AI format: { result: { response: "..." }, success: true }
      const msg = parsed.result?.choices?.[0]?.message || parsed.choices?.[0]?.message
      let text = msg?.content || parsed.result?.response || parsed.result?.text || ''

      // If content was truncated or left in reasoning, extract JSON block from reasoning
      if (!text && (msg?.reasoning || msg?.reasoning_content)) {
        const reasoning = msg.reasoning || msg.reasoning_content
        const jsonMatch = reasoning.match(/\{[\s\S]*\}/)
        if (jsonMatch) {
          text = jsonMatch[0]
        }
      }

      if (!text && typeof parsed.result === 'string') {
        text = parsed.result
      }

      return {
        success: true,
        text,
        rawResponse: parsed,
        ...(typeof (parsed.usage?.neurons ?? parsed.result?.usage?.neurons) === 'number'
          && Number.isFinite(parsed.usage?.neurons ?? parsed.result?.usage?.neurons)
          ? { usage: { neurons: parsed.usage?.neurons ?? parsed.result?.usage?.neurons } }
          : {}),
        isQuotaExhausted: false,
        isNetworkError: false,
        modelUsed: model,
      }
    } catch (err: any) {
      clearTimeout(timeoutId)
      const isTimeout = err.name === 'AbortError'
      return {
        success: false,
        isQuotaExhausted: false,
        isNetworkError: true,
        error: isTimeout ? `Request timed out after ${this.timeoutMs}ms` : err.message || 'Network error',
        modelUsed: model,
      }
    }
  }
}
