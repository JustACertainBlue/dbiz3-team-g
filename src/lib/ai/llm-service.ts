import { CloudflareAiClient, type CloudflareChatMessage } from './cloudflare-client'
import { OpenRouterClient } from './openrouter-client'
import { QuotaManager, type QuotaStatus } from './quota-manager'
import {
  buildSystemPrompt,
  detectUnauthorizedDataProbe,
  sanitizePromptSecurity,
} from './prompt-templates'
import { queryKnowledgeBase, type KnowledgeItem } from './knowledge-base'
import type { TourContext } from '@/lib/matching/types'
import { loadExperiences } from '@/lib/db/seed-loader'
import {
  ALL_CATALOG_CRAFT_ENUMS,
  CATALOG_CRAFTS,
  catalogCraftEnumsFromExperiences,
} from '@/lib/matching/craft-taxonomy'
import { systemClock } from '@/lib/booking/clock'
import type { AitConversationState } from '@/lib/ait/conversation-state'
import { buildTourTurnJsonSchema, type StructuredStateUpdate } from '@/lib/ait/conversation-delta-schema'
import {
  validateOutOfScopeReply,
  validatePlatformGuidanceReply,
  validateSensitiveOrUnavailableReply,
} from './postcheck'

export type ConversationIntent =
  | 'tour_matching'
  | 'platform_guidance'
  | 'out_of_scope'
  | 'sensitive_or_unavailable'

export interface ConversationalAiResult {
  intent: ConversationIntent
  conversational_reply: string
  tour_context: TourContext
  is_complete: boolean
  follow_up_questions: string[]
  missing_primary: string[]
  quota_status: QuotaStatus
  usedLlm: boolean
  modelUsed?: string
  state_update?: StructuredStateUpdate
  allowed_craft_enums?: string[]
}

export function sanitizeConversationalReply(text: string): string {
  if (!text) return ''
  const cleaned = text
    .replace(/(?:(?:\*{1,2})?(?:extracted\s+context|thông tin trích xuất)(?:\*{1,2})?:?[\s\S]*?(?=(?:\n\s*\n\s*[A-ZÀ-Ỹ0-9])|$))/gi, '')
    .replace(/^[\s•\-\*]*`?(?:craft_preference|origin|experience_types|group_size|target_date|budget_per_person)`?\s*:.*$/gim, '')
    .replace(/^[\s•\-\*]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  return cleaned || text.trim()
}

const VIETNAMESE_CHARACTERS = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i
const VIETNAMESE_WORDS = /(?:^|\s)(?:khach|nguoi|ngay|khong|muon|doan|lang|trai|nghiem|tim|nhu|lam|gom|lua|bao|nhieu|ba|dinh|pho|co)(?:\s|$)/i

export function isVietnameseText(text: string): boolean {
  if (!text) return false
  return VIETNAMESE_CHARACTERS.test(text) || VIETNAMESE_WORDS.test(text)
}

export class AiServiceUnavailableError extends Error {
  constructor(message = 'All AI providers are unavailable or exhausted.') {
    super(message)
    this.name = 'AiServiceUnavailableError'
  }
}

export class ConversationalAiService {
  private static client: CloudflareAiClient = new CloudflareAiClient()
  private static openRouterClient: OpenRouterClient = new OpenRouterClient()

  static isConfigured(): boolean {
    return this.client.isConfigured() || this.openRouterClient.isConfigured()
  }

  static setClients(cloudflare?: CloudflareAiClient, openRouter?: OpenRouterClient) {
    if (cloudflare) this.client = cloudflare
    if (openRouter) this.openRouterClient = openRouter
  }

  static async generateRecommendationReasons(input: {
    customer_requirements: Record<string, unknown>
    experiences: Array<{ experience_id: string; facts: Record<string, unknown> }>
  }): Promise<Record<string, string>> {
    const client = this.client.isConfigured() ? this.client : this.openRouterClient
    if (!client.isConfigured()) throw new AiServiceUnavailableError()

    let response: Awaited<ReturnType<typeof client.runChat>>
    try {
      const { buildRecommendationReasonsPrompt } = await import('./prompt-templates')
      response = await client.runChat([
        { role: 'system', content: buildRecommendationReasonsPrompt() },
        { role: 'user', content: JSON.stringify(input) },
      ], { response_format: { type: 'json_object' } })
    } catch {
      throw new AiServiceUnavailableError()
    }
    if (!response.success || !response.text) throw new AiServiceUnavailableError()

    let parsed: unknown
    try {
      parsed = this.cleanAndParseJson(response.text)
    } catch {
      throw new AiServiceUnavailableError()
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new AiServiceUnavailableError()
    }

    const record = parsed as Record<string, unknown>
    const source = record.reasons && typeof record.reasons === 'object' && !Array.isArray(record.reasons)
      ? record.reasons as Record<string, unknown>
      : record

    const reasons: Record<string, string> = {}
    for (const [id, reason] of Object.entries(source)) {
      if (typeof reason === 'string' && reason.trim()) reasons[id] = reason.trim()
    }
    return reasons
  }

  static async processConversation(
    messages: Array<{ sender?: string; text: string; sent_at?: string }>,
    options?: {
      now?: () => Date
      state?: AitConversationState
      additionalContext?: string
    },
  ): Promise<ConversationalAiResult> {
    const rawLatestUserMsg = [...messages].reverse().find(m => m.sender?.toLowerCase() !== 'assistant')?.text || ''
    const now = options?.now ?? systemClock
    let quotaStatus = await QuotaManager.checkCooldown()

    // 1. Pre-filter HTML/script and pure prompt injection without discarding valid user requests (ROB-03)
    const security = sanitizePromptSecurity(rawLatestUserMsg)
    const isVi = isVietnameseText(security.cleanText || rawLatestUserMsg)
    if (security.blocked) {
      return {
        intent: 'platform_guidance',
        conversational_reply: isVi
          ? 'Yêu cầu không hợp lệ. Vui lòng hỏi về các dịch vụ ghép tour hoặc thông tin làng nghề thủ công Hà Nội.'
          : 'Invalid request. Please ask about tour matching or verified Hanoi craft villages.',
        tour_context: {},
        is_complete: false,
        follow_up_questions: [],
        missing_primary: [],
        quota_status: quotaStatus,
        usedLlm: false,
      }
    }
    const latestUserMsg = security.cleanText

    // 2. Pre-filter unauthorized sensitive data probes
    const probe = detectUnauthorizedDataProbe(latestUserMsg)
    if (probe.isBlocked) {
      return {
        intent: 'sensitive_or_unavailable',
        conversational_reply: isVi ? probe.messageVi! : probe.messageEn!,
        tour_context: {},
        is_complete: false,
        follow_up_questions: [],
        missing_primary: [],
        quota_status: quotaStatus,
        usedLlm: false,
      }
    }

    // 3. Check configured LLM providers
    const canUseCloudflare = !quotaStatus.inCooldown && this.client.isConfigured()
    const canUseOpenRouter = this.openRouterClient.isConfigured()
    if (!canUseCloudflare && !canUseOpenRouter) {
      throw new AiServiceUnavailableError()
    }

    // 4. Load closed catalog craft enums dynamically from DB
    const dbExperiences = await loadExperiences().catch(() => [])
    const dbCatalogCrafts = catalogCraftEnumsFromExperiences(dbExperiences)
    const catalogCrafts = dbCatalogCrafts.length > 0 ? dbCatalogCrafts : CATALOG_CRAFTS
    const allowedCraftEnums = catalogCrafts.map(c => c.preference)

    // 5. Build concise prompt + 6-10 most recent conversation turns (both user and assistant)
    const relevantKnowledge = queryKnowledgeBase(latestUserMsg)
    const knowledge = relevantKnowledge.length > 0 ? relevantKnowledge : undefined
    const currentNow = now()
    const systemPrompt = buildSystemPrompt(knowledge, { now: currentNow, catalogCrafts })
    const currentState: Partial<AitConversationState> = options?.state ?? {}
    const stateSummary = {
      crafts: currentState.crafts ?? [],
      craft_no_data: currentState.craft_no_data ?? false,
      group_size: currentState.group_size ?? null,
      date: currentState.date ?? null,
      budget_per_person: currentState.budget_per_person ?? null,
      budget_scope: currentState.budget_scope ?? null,
      origin: currentState.origin ?? null,
      ranking_preferences: currentState.ranking_preferences ?? null,
      radius_km: currentState.radius_km ?? null,
      relaxed_fields: currentState.relaxed_fields ?? [],
      excluded_crafts: currentState.exclusions?.crafts ?? [],
    }

    const recentDialogue = messages.slice(-10)
    const lastUserIndex = [...recentDialogue]
      .map((m, idx) => (m.sender?.toLowerCase() !== 'assistant' ? idx : -1))
      .filter(idx => idx >= 0)
      .at(-1)

    const chatHistoryMessages: CloudflareChatMessage[] = recentDialogue
      .map((m, idx) => {
        const isAssistant = m.sender?.toLowerCase() === 'assistant'
        const rawContent = !isAssistant && idx === lastUserIndex
          ? latestUserMsg
          : sanitizePromptSecurity(m.text).cleanText || m.text
        return {
          role: (isAssistant ? 'assistant' : 'user') as 'assistant' | 'user',
          content: rawContent,
        }
      })
      .filter(m => m.content.trim().length > 0)

    const cfMessages: CloudflareChatMessage[] = [
      { role: 'system', content: systemPrompt },
      { role: 'system', content: `Current state JSON: ${JSON.stringify(stateSummary)}` },
      ...(options?.additionalContext
        ? [{ role: 'system' as const, content: options.additionalContext }]
        : []),
      ...chatHistoryMessages,
    ]

    const schemaMode = {
      response_format: {
        type: 'json_schema' as const,
        json_schema: buildTourTurnJsonSchema(allowedCraftEnums.length > 0 ? allowedCraftEnums : [...ALL_CATALOG_CRAFT_ENUMS]),
      },
    }

    let aiResponse: {
      success: boolean
      text?: string
      isQuotaExhausted?: boolean
      modelUsed?: string
      error?: string
    } = { success: false }

    if (canUseCloudflare) {
      aiResponse = await this.generateReply(cfMessages, knowledge, [], schemaMode, currentNow, catalogCrafts)
      if (!aiResponse.success) {
        if (aiResponse.isQuotaExhausted) {
          quotaStatus = await QuotaManager.recordQuotaExhaustion()
        }
        console.warn('[AIT] Cloudflare AI failed or returned invalid output, checking OpenRouter fallback.')
        aiResponse = { success: false }
      }
    }

    if (!aiResponse.success && canUseOpenRouter) {
      const orResp = await this.openRouterClient.runChat(cfMessages, schemaMode)
      if (orResp.success && orResp.text) {
        aiResponse = {
          success: true,
          text: orResp.text,
          modelUsed: `openrouter:${orResp.modelUsed || 'default'}`,
        }
      }
    }

    if (!aiResponse.success || !aiResponse.text) {
      throw new AiServiceUnavailableError()
    }

    let parsed: any
    let parsedValid = false
    try {
      parsed = this.cleanAndParseJson(aiResponse.text)
      this.validateStructuredResponse(parsed)
      parsedValid = true
    } catch {
      parsedValid = false
    }

    if (!parsedValid) {
      const retryMessages: CloudflareChatMessage[] = [
        ...cfMessages,
        { role: 'system', content: 'Your previous output did not match the JSON schema. Return ONLY valid JSON matching the schema.' },
      ]
      let retried: typeof aiResponse = { success: false }
      if (aiResponse.modelUsed?.startsWith('openrouter:') && canUseOpenRouter) {
        retried = await this.openRouterClient.runChat(retryMessages, schemaMode)
      } else if (canUseCloudflare) {
        retried = await this.client.runChat(retryMessages, schemaMode)
      }
      let retryValid = false
      if (retried.success && retried.text) {
        try {
          parsed = this.cleanAndParseJson(retried.text)
          this.validateStructuredResponse(parsed)
          retryValid = true
        } catch {
          retryValid = false
        }
      }
      if (retryValid) {
        aiResponse = { ...aiResponse, text: retried.text, modelUsed: retried.modelUsed || aiResponse.modelUsed }
      } else {
        if (aiResponse.modelUsed?.startsWith('openrouter:') || !canUseOpenRouter) {
          throw new AiServiceUnavailableError()
        }
        const fallback = await this.openRouterClient.runChat(retryMessages, schemaMode)
        if (!fallback.success || !fallback.text) throw new AiServiceUnavailableError()
        try {
          parsed = this.cleanAndParseJson(fallback.text)
          this.validateStructuredResponse(parsed)
        } catch {
          throw new AiServiceUnavailableError()
        }
        aiResponse = { ...aiResponse, text: fallback.text, modelUsed: `openrouter:${fallback.modelUsed || 'default'}` }
      }
    }

    const intent: ConversationIntent = parsed.intent
    const rawReply = sanitizeConversationalReply(String(parsed.conversational_reply || ''))

    if (intent === 'out_of_scope') {
      return {
        intent: 'out_of_scope',
        conversational_reply: validateOutOfScopeReply(rawReply, isVi),
        tour_context: {},
        is_complete: false,
        follow_up_questions: [],
        missing_primary: [],
        quota_status: quotaStatus,
        usedLlm: true,
        modelUsed: aiResponse.modelUsed,
      }
    }

    if (intent === 'sensitive_or_unavailable') {
      return {
        intent: 'sensitive_or_unavailable',
        conversational_reply: validateSensitiveOrUnavailableReply(rawReply, isVi),
        tour_context: {},
        is_complete: false,
        follow_up_questions: [],
        missing_primary: [],
        quota_status: quotaStatus,
        usedLlm: true,
        modelUsed: aiResponse.modelUsed,
      }
    }

    if (intent === 'platform_guidance') {
      return {
        intent: 'platform_guidance',
        conversational_reply: validatePlatformGuidanceReply(rawReply),
        tour_context: {},
        is_complete: false,
        follow_up_questions: [],
        missing_primary: [],
        quota_status: quotaStatus,
        usedLlm: true,
        modelUsed: aiResponse.modelUsed,
      }
    }

    return {
      intent: 'tour_matching',
      conversational_reply: rawReply,
      tour_context: {},
      is_complete: false,
      follow_up_questions: [],
      missing_primary: [],
      quota_status: quotaStatus,
      usedLlm: true,
      modelUsed: aiResponse.modelUsed,
      state_update: parsed.state_update,
      allowed_craft_enums: allowedCraftEnums,
    }
  }

  private static async generateReply(
    cfMessages: CloudflareChatMessage[],
    knowledge: KnowledgeItem[] | undefined,
    previousAssistantReplies: string[],
    options?: { response_format: { type: 'json_object' } | { type: 'json_schema'; json_schema: Record<string, unknown> } },
    now?: Date,
    catalogCrafts = CATALOG_CRAFTS,
  ): Promise<Awaited<ReturnType<CloudflareAiClient['runChat']>>> {
    const first = await this.client.runChat(cfMessages, options)
    if (!first.success || !first.text) return first

    const firstReply = this.extractReplyText(first.text)
    if (!firstReply || !isRepeatedReply(firstReply, previousAssistantReplies)) return first

    const retry = await this.client.runChat(
      [{ role: 'system', content: buildSystemPrompt(knowledge, { antiRepetition: true, now, catalogCrafts }) }, ...cfMessages.slice(1)],
      { model: this.client.fallbackModel, ...options },
    )
    if (!retry.success || !retry.text) return first
    return retry
  }

  private static validateStructuredResponse(value: any): void {
    if (
      !value
      || typeof value !== 'object'
      || Array.isArray(value)
      || !['tour_matching', 'platform_guidance', 'out_of_scope', 'sensitive_or_unavailable'].includes(value.intent)
      || typeof value.conversational_reply !== 'string'
      || !value.state_update
      || typeof value.state_update !== 'object'
      || Array.isArray(value.state_update)
    ) {
      throw new Error('Invalid structured AIT response')
    }
  }

  private static extractReplyText(raw: string): string | null {
    if (!raw) return null
    try {
      const parsed = this.cleanAndParseJson(raw)
      if (parsed && typeof parsed === 'object' && typeof parsed.conversational_reply === 'string' && parsed.conversational_reply.trim()) {
        return parsed.conversational_reply.trim()
      }
    } catch {
      // fall through
    }
    const trimmed = raw.trim()
    return trimmed.length > 5 ? trimmed : null
  }

  private static cleanAndParseJson(raw: string): any {
    let clean = raw.trim()
    if (clean.startsWith('```json')) {
      clean = clean.replace(/^```json\s*/, '').replace(/\s*```$/, '')
    } else if (clean.startsWith('```')) {
      clean = clean.replace(/^```\s*/, '').replace(/\s*```$/, '')
    }
    const jsonMatch = clean.match(/\{[\s\S]*\}/)
    if (jsonMatch) return JSON.parse(jsonMatch[0])
    return JSON.parse(clean)
  }
}

function isRepeatedReply(reply: string, previousReplies: string[]): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()
  const target = norm(reply)
  return previousReplies.some(prev => norm(prev) === target)
}
