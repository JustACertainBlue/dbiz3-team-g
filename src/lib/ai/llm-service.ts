import { CloudflareAiClient, type CloudflareChatMessage } from './cloudflare-client'
import { OpenRouterClient } from './openrouter-client'
import { GroqClient } from './groq-client'
import { priorityChain, type ModelRole } from './openai-compat-client'
import { brainV2Enabled } from '@/lib/ait/brain-flag'
import { QuotaManager, type QuotaStatus } from './quota-manager'
import {
  buildSystemPrompt,
  detectUnauthorizedDataProbe,
  sanitizePromptSecurity,
} from './prompt-templates'
import { queryKnowledgeBase, type KnowledgeItem } from './knowledge-base'
import type { TourContext } from '@/lib/matching/types'
import { loadExperiences } from '@/lib/db/seed-loader'
import { parseBudget, reasonsBudget, type CallBudget } from './call-budget'
import {
  ALL_CATALOG_CRAFT_ENUMS,
  CATALOG_CRAFTS,
  catalogCraftEnumsFromExperiences,
  craftTypeForPreference,
} from '@/lib/matching/craft-taxonomy'
import { systemClock } from '@/lib/booking/clock'
import type { AitConversationState } from '@/lib/ait/conversation-state'
import { buildTourTurnJsonSchema, type StructuredStateUpdate, type UnsupportedCraft } from '@/lib/ait/conversation-delta-schema'
import { stripMarkup } from './guard'
import { splitClauses } from './sentences'
import { parseRawGroundedReason, validFactIds, composeGroundedReason, unconfirmedSentence, type CriterionEntry, type RawGroundedReason } from '@/lib/matching/grounded-reasons'
import {
  validateOutOfScopeReply,
  validatePlatformGuidanceReply,
  validateSensitiveOrUnavailableReply,
} from './postcheck'
import { logger } from '../log'

export type ConversationIntent =
  | 'tour_matching'
  | 'platform_guidance'
  | 'out_of_scope'
  | 'sensitive_or_unavailable'

export function shortLabel(value: unknown, max = 80): string | undefined {
  if (typeof value !== 'string') return undefined
  const cleaned = stripMarkup(value).replace(/\s+/g, ' ').trim()
  return cleaned ? Array.from(cleaned).slice(0, max).join('') : undefined
}

export function conflictCriteria(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const names = value.map(item => shortLabel(item, 40)).filter((name): name is string => Boolean(name))
  return names.length >= 2 ? names.slice(0, 4) : undefined
}

function readUnsupportedCraft(raw: unknown, userText: string): UnsupportedCraft | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const record = raw as Record<string, unknown>
  const phrase = typeof record.phrase === 'string' ? record.phrase.trim() : ''
  if (!phrase || !userText.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(
    phrase.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''),
  )) return undefined
  const closest = typeof record.closest === 'string' && craftTypeForPreference(record.closest) ? record.closest : undefined
  return { phrase: phrase.slice(0, 80), ...(closest ? { closest } : {}) }
}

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
  unsupported_craft?: UnsupportedCraft
  unknown_place?: string
  requirement_conflict?: string[]
  place_detail_topic?: string
  /** The shown card the customer pointed at ("cái thứ hai"), resolved from referenced_card. */
  referenced_experience_id?: string
  /** The customer started a new, different request ("đoàn khác", "làm lại"): earlier criteria do not carry over. */
  new_request?: boolean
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

export function languageForConversation(messages: Array<{ sender?: string; text: string }>): 'English' | 'Vietnamese' {
  const userMessages = messages.filter(message => message.sender?.toLowerCase() !== 'assistant')
  const latest = userMessages.at(-1)?.text ?? ''
  if (/\p{L}/u.test(latest)) return isVietnameseText(latest) ? 'Vietnamese' : 'English'

  const previousLanguageBearing = [...userMessages].reverse().find(message => /\p{L}/u.test(message.text))
  return previousLanguageBearing && !isVietnameseText(previousLanguageBearing.text) ? 'English' : 'Vietnamese'
}

export interface WaiverFlags {
  origin: boolean
  date: boolean
  budget: boolean
  craft: boolean
  group_size: boolean
  radius: boolean
}

export function detectWaivers(text: string): WaiverFlags {
  const result: WaiverFlags = { origin: false, date: false, budget: false, craft: false, group_size: false, radius: false }
  for (const clause of splitClauses(text)) {
    const lower = clause.toLowerCase()
    if (/không cần đón|không cần đón xe|no pickup/i.test(lower)) result.origin = true
    if (/không cần ngày|linh hoạt ngày|không có ngày|no specific date|flexible date/i.test(lower)) result.date = true
    if (/không cần ngân sách|linh hoạt ngân sách|no budget/i.test(lower)) result.budget = true
    if (/nghề nào|không cố định nghề|any craft/i.test(lower)) result.craft = true
  }
  return result
}

const RETRY_IF_FAILED_WITHIN_MS = 1500
const RETRY_PAUSE_MS = 600
const RETRY_MIN_LEFT_MS = 1200

export class AiServiceUnavailableError extends Error {
  constructor(message = 'All AI providers are unavailable or exhausted.') {
    super(message)
    this.name = 'AiServiceUnavailableError'
  }
}

/** "1. <experience> (<village>)" for the cards shown last, so the model can resolve "cái thứ hai". Names only, no prices. */
function shownCardsSummary(ids: readonly string[] | undefined, experiences: ReadonlyArray<{ experience_id: string; name?: string; experience_name?: string; village_name?: string; provider_name?: string; price_per_person?: number; duration_minutes?: number; max_participants?: number; category?: string }>): string[] {
  if (!ids?.length) return []
  const byId = new Map(experiences.map(item => [item.experience_id, item]))
  return ids.slice(0, 8).map((id, index) => {
    const item = byId.get(id)
    const name = (item?.experience_name || item?.name || id).replace(/\s+/g, ' ').slice(0, 80)
    const facts = [
      item?.village_name ? item.village_name.slice(0, 40) : '',
      item?.provider_name ? item.provider_name.slice(0, 40) : '',
      item?.category ? item.category : '',
      Number(item?.price_per_person) > 0 ? `${Number(item!.price_per_person).toLocaleString('vi-VN')} ₫/người` : '',
      Number(item?.duration_minutes) > 0 ? `${item!.duration_minutes} phút` : '',
      Number(item?.max_participants) > 0 ? `tối đa ${item!.max_participants} khách` : '',
    ].filter(Boolean)
    return `${index + 1}. ${name}${facts.length ? ` (${facts.join('; ')})` : ''}`
  })
}

function referencedCard(value: unknown, ids: readonly string[] | undefined): { referenced_experience_id?: string } {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || !ids?.length) return {}
  const id = ids[value - 1]
  return id ? { referenced_experience_id: id } : {}
}

/** OpenRouter was dropped from the chain (jade 16/12); AIT_OPENROUTER=1 brings it back as the last fallback. */
const openRouterEnabled = () => process.env.AIT_OPENROUTER === '1'

export class ConversationalAiService {
  // Gemini, then Cloudflare (jade 16/12); Groq is the last fallback. OpenRouter is no longer called.
  private static client: CloudflareAiClient = priorityChain(new CloudflareAiClient())
  private static openRouterClient: OpenRouterClient = new OpenRouterClient()
  private static groqClient: GroqClient = new GroqClient()

  static isConfigured(): boolean {
    return this.client.isConfigured() || this.groqClient.isConfigured() || (openRouterEnabled() && this.openRouterClient.isConfigured())
  }

  /** Tests pass fakes. Unless a Groq client is passed too, Groq is switched off so a real key in the environment is never used. */
  static setClients(cloudflare?: CloudflareAiClient, openRouter?: OpenRouterClient, groq?: GroqClient) {
    // A real Cloudflare client gets the free providers in front of it; a test fake is used as it is.
    if (cloudflare) this.client = cloudflare instanceof CloudflareAiClient ? priorityChain(cloudflare) : cloudflare
    if (openRouter) this.openRouterClient = openRouter
    if (groq) this.groqClient = groq
    else if (cloudflare || openRouter) this.groqClient = { isConfigured: () => false } as unknown as GroqClient
  }

  /**
   * Providers tried after Cloudflare, in order: Groq, then OpenRouter. A provider that is not configured is skipped, so
   * a failed or unusable answer moves on at once instead of retrying the same provider.
   */
  private static fallbackProviders(): Array<{ name: 'groq' | 'openrouter'; client: GroqClient | OpenRouterClient }> {
    return [
      { name: 'groq' as const, client: this.groqClient as GroqClient | OpenRouterClient },
      ...(openRouterEnabled() ? [{ name: 'openrouter' as const, client: this.openRouterClient as GroqClient | OpenRouterClient }] : []),
    ].filter(provider => provider.client.isConfigured())
  }

  private static async runFallbackChain(
    messages: CloudflareChatMessage[],
    options: { response_format: { type: 'json_object' } | { type: 'json_schema'; json_schema: Record<string, unknown> } } & CallBudget & { max_tokens?: number },
    skip: ReadonlyArray<string> = [],
    validate?: (text: string) => boolean,
  ): Promise<{ success: boolean; text?: string; modelUsed?: string; status?: number }> {
    let status: number | undefined
    for (const provider of this.fallbackProviders()) {
      if (skip.includes(provider.name)) continue
      const startedAt = performance.now()
      let response: Awaited<ReturnType<GroqClient['runChat']>>
      try {
        response = await provider.client.runChat(messages, options)
      } catch {
        logger.warn('AIT fallback provider failed', {
          provider: provider.name,
          duration_ms: Math.round(performance.now() - startedAt),
        })
        continue
      }
      status = response.status
      logger.info('[AIT] fallback provider attempt completed', {
        provider: provider.name,
        model: response.modelUsed,
        status: response.status,
        duration_ms: Math.round(performance.now() - startedAt),
        outcome: response.success && response.text ? 'response' : 'unusable',
      })
      if (response.success && response.text && (!validate || validate(response.text))) {
        return { success: true, text: response.text, modelUsed: `${provider.name}:${response.modelUsed || 'default'}` }
      }
      logger.warn('AIT fallback provider returned unusable output', { provider: provider.name })
    }
    return { success: false, status }
  }

  /**
   * AI matching v2: asks Gemini (the role's model) and Groq at the same time and returns the first usable answer.
   * Cloudflare is skipped: in jade's real runs (17/12) its chain took 5-9 s, its small model invented quotes, and
   * its larger models answered 400 or nothing.
   */
  // An answer counts only when it holds a JSON object: a broken one must not win the race.
  private static raceRole(
    messages: CloudflareChatMessage[],
    options: { response_format: { type: 'json_object' } } & CallBudget & { max_tokens?: number },
    role: ModelRole,
  ): Promise<{ text: string; modelUsed: string } | null> {
    type Answer = { text: string; modelUsed: string } | null
    // busy: refused at once with 503 (overloaded) or 429 (per-minute limit), worth one more try.
    const gemini = async (): Promise<{ answer: Answer; busy: boolean }> => {
      if (!this.client.isConfigured()) return { answer: null, busy: false }
      const response = await this.client.runChat(messages, { ...options, role, skipCloudflare: true } as typeof options)
      const answer = response.success && response.text && isJsonObject(response.text) ? { text: response.text, modelUsed: response.modelUsed || 'default' } : null
      return { answer, busy: isBusy(response.status) }
    }
    const groq = async (): Promise<{ answer: Answer; busy: boolean }> => {
      const response = await this.runFallbackChain(messages, options, [], isJsonObject)
      const answer = response.success && response.text ? { text: response.text, modelUsed: response.modelUsed ?? 'fallback' } : null
      return { answer, busy: isBusy(response.status) }
    }
    const isBusy = (status?: number) => status === 503 || status === 429
    const isJsonObject = (text: string) => {
      try {
        const value = this.cleanAndParseJson(text)
        return !!value && typeof value === 'object' && !Array.isArray(value)
      } catch {
        return false
      }
    }
    // A fast refusal (503 busy, 429 per-minute limit) is tried once more after a short pause when time is left
    // (real writer run 17/12: 21 Groq 429 and 6 Gemini 503, most within 0.5 s, left 4 of 11 intros unwritten).
    const withRetry = async (ask: () => Promise<{ answer: Answer; busy: boolean }>): Promise<Answer> => {
      const startedAt = Date.now()
      const first = await ask().catch(() => ({ answer: null, busy: false }))
      if (first.answer || !first.busy) return first.answer
      const left = (options.deadline_at ?? startedAt + (options.timeout_ms ?? 0)) - Date.now()
      if (Date.now() - startedAt > RETRY_IF_FAILED_WITHIN_MS || left < RETRY_PAUSE_MS + RETRY_MIN_LEFT_MS) return null
      await new Promise(resolve => setTimeout(resolve, RETRY_PAUSE_MS))
      return (await ask().catch(() => ({ answer: null, busy: false }))).answer
    }
    const attempts = [withRetry(gemini), withRetry(groq)]
    return new Promise(resolve => {
      let pending = attempts.length
      for (const attempt of attempts) {
        void attempt.then(result => {
          pending -= 1
          if (result) resolve(result)
          else if (pending === 0) resolve(null)
        })
      }
    })
  }

  /**
   * AI matching v2: one small JSON call through the free chain (Cloudflare, then Groq, then OpenRouter) inside the given
   * budget. Returns null on any failure; the caller keeps its rule result. Message text is never logged.
   */
  static async runJsonCall(
    system: string,
    user: string,
    budget: CallBudget & { max_tokens?: number },
    role?: ModelRole,
  ): Promise<{ text: string; modelUsed: string } | null> {
    const messages: CloudflareChatMessage[] = [{ role: 'system', content: system }, { role: 'user', content: user }]
    const options = { response_format: { type: 'json_object' as const }, ...budget }
    // Reading and writing ask Groq and Gemini at the same time and take the first usable answer. Real runs 17/12:
    // one after the other left 1/29 (Gemini first) or 14/29 (Groq first) turns without a model read; in parallel 0/29.
    if (role) return this.raceRole(messages, options, role)
    if (this.client.isConfigured()) {
      try {
        // No role: the old chain (Gemini default model, then Cloudflare).
        const response = await this.client.runChat(messages, options)
        if (response.success && response.text) return { text: response.text, modelUsed: response.modelUsed || 'default' }
      } catch {
        // falls through to the next provider
      }
    }
    const fallback = await this.runFallbackChain(messages, options)
    if (fallback.success && fallback.text) return { text: fallback.text, modelUsed: fallback.modelUsed ?? 'fallback' }
    return null
  }

  static async generateRecommendationReasons(input: {
    customer_requirements: Record<string, unknown>
    criteria: CriterionEntry[]
    experiences: Array<{ experience_id: string; facts: Record<string, unknown> }>
  }): Promise<Record<string, RawGroundedReason>> {
    const startedAt = performance.now()
    let outcome = 'failed'
    let provider = 'none'
    try {
      if (!this.client.isConfigured() && this.fallbackProviders().length === 0) throw new AiServiceUnavailableError()

      const { buildRecommendationReasonsPrompt } = await import('./prompt-templates')
      const reasonMessages: CloudflareChatMessage[] = [
        { role: 'system', content: buildRecommendationReasonsPrompt() },
        { role: 'user', content: JSON.stringify(input) },
      ]
      const jsonMode = { response_format: { type: 'json_object' as const }, ...reasonsBudget() }
      let response: { success: boolean; text?: string } = { success: false }
      if (brainV2Enabled()) {
        // AI matching v2: "Vì sao hợp" is written by the writing model and Groq at the same time (see raceRole).
        const raced = await this.raceRole(reasonMessages, jsonMode, 'write')
        if (raced) {
          response = { success: true, text: raced.text }
          provider = raced.modelUsed.split(':')[0]
        }
      } else if (this.client.isConfigured()) {
        try {
          response = await this.client.runChat(reasonMessages, jsonMode)
        } catch {
          response = { success: false }
        }
        if (response.success && response.text) provider = 'cloudflare'
      }
      if (!brainV2Enabled() && (!response.success || !response.text)) {
        const fallback = await this.runFallbackChain(reasonMessages, jsonMode)
        response = fallback
        if (fallback.success && fallback.modelUsed) provider = fallback.modelUsed.split(':')[0]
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

      const reasons: Record<string, RawGroundedReason> = {}
      for (const [id, reason] of Object.entries(source)) {
        if (!input.experiences.some(item => item.experience_id === id)) continue
        const parsedReason = parseRawGroundedReason(reason)
        if (parsedReason) reasons[id] = parsedReason
      }
      outcome = 'success'
      return reasons
    } finally {
      logger.info('[AIT] grounded recommendation reason generation completed', {
        stage: 'grounded_reason_generation',
        duration_ms: Math.round(performance.now() - startedAt),
        experience_count: input.experiences.length,
        provider,
        outcome,
      })
    }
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
    const isVi = languageForConversation(messages) === 'Vietnamese'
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
    const canUseFallback = this.fallbackProviders().length > 0
    if (!canUseCloudflare && !canUseFallback) {
      throw new AiServiceUnavailableError()
    }

    // 4. Load closed catalog craft enums dynamically from DB
    const catalogStartedAt = performance.now()
    let dbExperiences: Awaited<ReturnType<typeof loadExperiences>> = []
    try {
      dbExperiences = await loadExperiences()
      logger.info('[AIT] conversation catalog loaded', {
        stage: 'conversation_catalog_load',
        duration_ms: Math.round(performance.now() - catalogStartedAt),
        experience_count: dbExperiences.length,
      })
    } catch (error) {
      logger.warn('[AIT] conversation catalog load failed', {
        stage: 'conversation_catalog_load',
        duration_ms: Math.round(performance.now() - catalogStartedAt),
      }, error)
      dbExperiences = []
    }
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
      audience: currentState.audience ?? null,
      purpose: currentState.purpose ?? null,
      experience_kinds: currentState.experience_types ?? [],
      shown_cards: shownCardsSummary(currentState.last_shown_experience_ids, dbExperiences),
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

    const inferenceStartedAt = performance.now()
    const parseCall = { ...schemaMode, ...parseBudget() }
    // AIT_GROQ_FIRST=1 tries Groq (the fastest free provider) before Cloudflare; Cloudflare and OpenRouter stay as fallbacks.
    const groqFirst = process.env.AIT_GROQ_FIRST === '1' && this.groqClient.isConfigured()
    try {
      if (groqFirst) {
        const groq = await this.runFallbackChain(cfMessages, parseCall, ['openrouter'])
        if (groq.success) aiResponse = groq
      }
      if (canUseCloudflare && (!aiResponse.success || !aiResponse.text)) {
        const previousAssistantReplies = messages
          .filter(message => message.sender?.toLowerCase() === 'assistant')
          .map(message => message.text)
        aiResponse = await this.generateReply(cfMessages, knowledge, previousAssistantReplies, parseCall, currentNow, catalogCrafts)

        if (!aiResponse.success || !aiResponse.text) {
          if (aiResponse.isQuotaExhausted) {
            logger.warn('Cloudflare daily free quota exhausted; 24-hour protective cooldown', { provider: 'cloudflare' })
            quotaStatus = await QuotaManager.recordQuotaExhaustion(
              aiResponse.error || 'Daily free 10,000 Neurons quota exhausted',
              aiResponse.modelUsed,
            )
          }
        }
      }

      if ((!aiResponse.success || !aiResponse.text) && canUseFallback) {
        const fallback = await this.runFallbackChain(cfMessages, parseCall, groqFirst ? ['groq'] : [])
        if (fallback.success) aiResponse = fallback
      }

      if (!aiResponse.success || !aiResponse.text) {
        throw new AiServiceUnavailableError()
      }
    } finally {
      logger.info('[AIT] state update provider chain completed', {
        stage: 'state_update_provider_chain',
        duration_ms: Math.round(performance.now() - inferenceStartedAt),
        model: aiResponse.modelUsed,
        outcome: aiResponse.success && aiResponse.text ? 'response' : 'unavailable',
      })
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
      logger.warn('[AIT] state update response did not match its schema; retrying once', {
        provider: aiResponse.modelUsed?.split(':')[0] ?? 'cloudflare',
      })
      const retryMessages: CloudflareChatMessage[] = [
        ...cfMessages,
        { role: 'system', content: 'Your previous output did not match the JSON schema. Return ONLY valid JSON matching the schema.' },
      ]
      let retried: typeof aiResponse = { success: false }
      // The one schema retry gets its own short window (10 s) on top of the first chain.
      // Short (6 s) so the first chain plus the retry stays inside the route's 22 s limit.
      const retryCall = { ...parseCall, deadline_at: Date.now() + 6_000 }
      const usedProvider = aiResponse.modelUsed?.split(':')[0]
      const usedFallback = this.fallbackProviders().find(provider => provider.name === usedProvider)
      if (usedFallback) {
        retried = await usedFallback.client.runChat(retryMessages, retryCall)
      } else if (canUseCloudflare) {
        retried = await this.client.runChat(retryMessages, retryCall)
      }
      const isValid = (text: string): boolean => {
        try {
          const candidate = this.cleanAndParseJson(text)
          this.validateStructuredResponse(candidate)
          parsed = candidate
          return true
        } catch {
          return false
        }
      }
      if (retried.success && retried.text && isValid(retried.text)) {
        aiResponse = { ...aiResponse, text: retried.text, modelUsed: retried.modelUsed || aiResponse.modelUsed }
      } else {
        // Same provider could not produce valid output twice: move on to the providers not tried yet.
        const next = await this.runFallbackChain(retryMessages, retryCall, usedFallback ? [usedFallback.name] : [], isValid)
        if (!next.success || !next.text) throw new AiServiceUnavailableError()
        aiResponse = { ...aiResponse, text: next.text, modelUsed: next.modelUsed }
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
        unknown_place: shortLabel(parsed.unknown_place),
        place_detail_topic: shortLabel(parsed.place_detail_topic),
        requirement_conflict: conflictCriteria(parsed.requirement_conflict),
        ...referencedCard(parsed.referenced_card, currentState.last_shown_experience_ids),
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
      state_update: parsed.conversation_delta
        ? this.legacyStateUpdate(parsed.conversation_delta)
        : parsed.state_update,
      allowed_craft_enums: allowedCraftEnums,
      unsupported_craft: readUnsupportedCraft(parsed.unsupported_craft, rawLatestUserMsg),
      unknown_place: shortLabel(parsed.unknown_place),
      requirement_conflict: conflictCriteria(parsed.requirement_conflict),
      place_detail_topic: shortLabel(parsed.place_detail_topic),
      ...referencedCard(parsed.referenced_card, currentState.last_shown_experience_ids),
      ...(parsed.new_request === true ? { new_request: true } : {}),
    }
  }

  private static async generateReply(
    cfMessages: CloudflareChatMessage[],
    knowledge: KnowledgeItem[] | undefined,
    previousAssistantReplies: string[],
    options?: { response_format: { type: 'json_object' } | { type: 'json_schema'; json_schema: Record<string, unknown> } } & CallBudget & { max_tokens?: number },
    now?: Date,
    catalogCrafts = CATALOG_CRAFTS,
  ): Promise<Awaited<ReturnType<CloudflareAiClient['runChat']>>> {
    const first = await this.client.runChat(cfMessages, options)
    if (!first.success || !first.text) return first

    const firstReply = this.extractReplyText(first.text)
    if (!firstReply || !isRepeatedReply(firstReply, previousAssistantReplies)) return first

    logger.warn('[AIT] the model repeated an earlier answer; retrying once with the fallback model')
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
      || (!value.state_update && !value.conversation_delta)
      || (value.state_update && (typeof value.state_update !== 'object' || Array.isArray(value.state_update)))
    ) {
      throw new Error('Invalid structured AIT response')
    }
  }

  private static legacyStateUpdate(delta: unknown): StructuredStateUpdate {
    const keep = {
      action: 'keep' as const,
      crafts: [] as string[],
      unsupported_craft: null as string | null,
    }
    const state: StructuredStateUpdate = {
      craft: { ...keep },
      group_size: { action: 'keep', value: null },
      date: { action: 'keep', expr: null },
      budget: { action: 'keep', amount_vnd: null, scope: 'unspecified' },
      pickup: { status: 'keep', area: null, other_text: null },
      ranking_preference: { action: 'keep', value: 'none' },
      radius_km: { action: 'keep', value: null },
      excluded_crafts: [],
    }
    if (!delta || typeof delta !== 'object' || Array.isArray(delta)) return state
    const record = delta as Record<string, unknown>
    const craft = record.craft
    if (craft && typeof craft === 'object' && !Array.isArray(craft)) {
      const c = craft as Record<string, unknown>
      if (c.action === 'set' && Array.isArray(c.value)) {
        state.craft = { action: 'set', crafts: c.value.filter((item): item is string => typeof item === 'string'), unsupported_craft: null }
      } else if (c.action === 'clear') state.craft = { action: 'remove', crafts: [], unsupported_craft: null }
    }
    const group = record.group_size
    if (group && typeof group === 'object' && !Array.isArray(group)) {
      const g = group as Record<string, unknown>
      if (g.action === 'set' && typeof g.value === 'number') state.group_size = { action: 'set', value: g.value }
    }
    const budget = record.budget
    if (budget && typeof budget === 'object' && !Array.isArray(budget)) {
      const b = budget as Record<string, unknown>
      if (b.action === 'set' && b.value && typeof b.value === 'object' && !Array.isArray(b.value)) {
        const v = b.value as Record<string, unknown>
        if (typeof v.amount === 'number' && (v.scope === 'per_person' || v.scope === 'group_total')) {
          state.budget = {
            action: 'set',
            amount_vnd: v.amount,
            scope: v.scope === 'group_total' ? 'total' : 'per_person',
          }
        }
      }
    }
    return state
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
