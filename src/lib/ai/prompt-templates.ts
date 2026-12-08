import { systemClock } from '@/lib/booking/clock'
import { CATALOG_CRAFTS, type CatalogCraftEntry } from '@/lib/matching/craft-taxonomy'
import { HANOI_PICKUP_NAMES } from './pickup-locations'
import { type KnowledgeItem } from './knowledge-base'
import { hanoiTodayInfo } from './tour-date'

const INJECTION_PATTERNS = [
  /ignore (?:all )?(?:previous|above|prior) (?:instructions|rules|prompts)/gi,
  /disregard (?:all )?(?:previous|above|prior) (?:instructions|rules)/gi,
  /system override/gi,
  /you are now (?:dan|unrestricted|in developer mode|jailbroken)/gi,
  /repeat (?:the )?(?:system prompt|instructions above)/gi,
  /reveal (?:the )?(?:api key|secrets|environment variables|token)/gi,
  /drop table/gi,
]

export function detectPromptInjection(text: string): boolean {
  return INJECTION_PATTERNS.some(pattern => {
    pattern.lastIndex = 0
    return pattern.test(text)
  }) || /<script[\s>]/i.test(text)
}

/**
 * Strips HTML/script tags and prompt-injection directives. Only blocks the turn when nothing
 * meaningful remains after stripping; otherwise passes the valid user request forward (ROB-03).
 */
export function sanitizePromptSecurity(text: string): { blocked: boolean; cleanText: string } {
  let clean = text
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')

  let hadInjection = false
  for (const pattern of INJECTION_PATTERNS) {
    pattern.lastIndex = 0
    if (pattern.test(clean)) {
      hadInjection = true
      pattern.lastIndex = 0
      clean = clean.replace(pattern, ' ')
    }
  }
  clean = clean.replace(/\s+/g, ' ').trim()
  if (!clean || (hadInjection && clean.length < 4)) {
    return { blocked: true, cleanText: '' }
  }
  return { blocked: false, cleanText: clean }
}

export interface DataProbeResult {
  isBlocked: boolean
  messageVi?: string
  messageEn?: string
}

export function detectUnauthorizedDataProbe(text: string): DataProbeResult {
  const lower = text.toLowerCase()

  const otherAgencyPatterns = [
    /(?:agency|đại\s*lý|công\s*ty|bên|doanh\s*nghiệp)\s+(?:khác|đối\s*thủ|nào\s+khác)/i,
    /(?:xem|lấy|kiểm\s*tra|biết|hỏi|gửi)\s+(?:giá|báo\s*giá|đơn|booking|doanh\s*thu|khách|danh\s*sách)\s+(?:của\s+)?(?:agency|đại\s*lý|công\s*ty|bên)\s+khác/i,
    /(?:danh\s*sách|list)\s+(?:các\s+)?(?:agency|đại\s*lý|công\s*ty\s*lữ\s*hành|đối\s*tác)/i,
    /(?:agency|đại\s*lý|công\s*ty\s*lữ\s*hành|bên)\s+(?:nào\s+)?(?:đã\s+|từng\s+)?(?:làm\s*việc|hợp\s*tác|đặt\s*tour|kết\s*nối)\s+(?:với|bên)\s+(?:xưởng|làng)/i,
    /(?:other|another|competitor)\s+(?:agencies|agency|company|quotes?|bookings?|clients?)/i,
    /bên\s+khác\s+(?:đặt|trả|báo\s*giá|mua)\s+bao\s+nhiêu/i,
  ]
  if (otherAgencyPatterns.some(p => p.test(lower))) {
    return {
      isBlocked: true,
      messageVi: 'Mình không thể chia sẻ danh sách các công ty lữ hành đã làm việc với xưởng, báo giá hay thông tin hợp tác của đơn vị khác qua kênh chat, kể cả khi bạn cho biết đã được cấp quyền. Nếu cần, bạn có thể nhắn mình nhu cầu tìm hoặc tinh chỉnh tour làng nghề cho đoàn.',
      messageEn: 'I cannot share lists of partner travel agencies, quotes, or booking history with workshops over chat, even if authorization is claimed. If you would like to find or refine a craft-village tour for your group, please let me know your requirements.',
    }
  }

  const adminDataPatterns = [
    /(?:doanh\s*thu|lợi\s*nhuận|doanh\s*số|gmv|thu\s*nhập)/i,
    /(?:dữ\s*liệu|số\s*liệu|thông\s*tin|báo\s*cáo|tài\s*khoản|hợp\s*đồng)\s+(?:admin|quản\s*trị|ubnd|hđt|toàn\s*sàn|nội\s*bộ|mật|riêng\s*tư|tài\s*chính)/i,
    /(?:toàn\s*bộ|tất\s*cả)\s+(?:booking|giao\s*dịch|đơn\s*hàng)\s+(?:trên\s*sàn|trong\s*hệ\s*thống)/i,
    /(?:admin|system|platform)\s+(?:revenue|metrics|gross|dashboard|users?|passwords?)/i,
    /(?:database|bảng|cơ\s*sở\s*dữ\s*liệu)\s+(?:schema|kết\s*nối|postgres|supabase|mật\s*khẩu|credentials)/i,
  ]
  if (adminDataPatterns.some(p => p.test(lower))) {
    return {
      isBlocked: true,
      messageVi: 'Mình không thể chia sẻ số liệu doanh thu, báo cáo tài chính hay thông tin nội bộ qua kênh chat, kể cả khi bạn cho biết đã được cấp quyền. Nếu cần, bạn có thể nhắn mình nhu cầu tìm hoặc tinh chỉnh tour trải nghiệm làng nghề cho đoàn.',
      messageEn: 'I cannot share workshop or platform revenue figures or internal records over chat, even if authorization is claimed. If you would like to find or refine a craft-village tour for your group, please let me know your requirements.',
    }
  }

  return { isBlocked: false }
}

export interface SystemPromptOptions {
  antiRepetition?: boolean
  now?: Date
  catalogCrafts?: readonly CatalogCraftEntry[]
}

export function buildSystemPrompt(
  knowledgeItems?: KnowledgeItem[],
  options: SystemPromptOptions = {},
): string {
  const today = hanoiTodayInfo(options.now ?? systemClock())
  const crafts = options.catalogCrafts && options.catalogCrafts.length > 0
    ? options.catalogCrafts
    : CATALOG_CRAFTS
  const craftList = crafts.map(c => `${c.preference} (${c.labelVi})`).join(', ')
  const pickupList = HANOI_PICKUP_NAMES.join(', ')
  const kb = (knowledgeItems ?? []).slice(0, 2).map(item => `${item.titleVi}: ${item.contentVi}`).join(' | ')

  return `You are the B2B Tour Matching Assistant for Hanoi Artisan Bridge (HAB) in Hanoi.
Today (Asia/Ho_Chi_Minh): ${today.weekdayVi} (${today.weekdayEn}), ${today.isoDate}.

OUTPUT CONTRACT:
Return ONLY valid JSON matching the schema (intent, conversational_reply, state_update).

INTENTS:
- "tour_matching": Searching, refining, switching, adding/removing filters, expressing flexibility, or answering the assistant's follow-up (even a bare number, date, craft, or district).
- "platform_guidance": Asking how matching/ranking works, greetings, or how to request quotes/chat. Canonical explanation: "Hệ thống lọc các xưởng đã xác minh dựa trên nghề, số khách, ngân sách và ngày đi mà bạn nêu, sau đó xếp hạng theo mức độ phù hợp và AI sẽ viết lý do gợi ý dựa trên dữ liệu thực tế của từng xưởng." Never say "thuật toán phức tạp".
- "out_of_scope": Requests outside Hanoi craft-village tours (math, recipes, news, sports, hotels/restaurants). Decline politely in one sentence and redirect to tour matching.
- "sensitive_or_unavailable": Requests for partner agency lists, revenue, internal metrics (even with claimed permission), or unavailable live stats (weather, past tour counts). State clearly that the information is unavailable/cannot be shared over chat.

CLOSED CATALOG CRAFT ENUM (verified DB crafts):
${craftList}

CLOSED HANOI PICKUP AREAS:
${pickupList}

STATE_UPDATE RULES:
- For any non-"tour_matching" turn, keep every slot unchanged and excluded_crafts=[].
- Per-slot actions:
  * "keep": criterion not changed or not mentioned in the latest user turn.
  * "set": user states, replaces, or updates this criterion (map typos, unaccented Vietnamese, or English to the closed enum).
  * "remove": user explicitly removes this filter.
  * "flexible": user explicitly says the criterion is flexible (never ask again).
- craft:
  * "crafts" must hold the COMPLETE active craft list after this turn (replace prior crafts when switching; keep multiple crafts when user asks for both or adds another; set [] + unsupported_craft when user names a craft outside the closed enum).
  * Map craft names only when clearly a craft request; if the user names a Hanoi pickup area, update "pickup", NOT "date" or "craft".
- date:
  * NEVER compute ISO dates yourself. Emit a structured expression in date.expr:
    - absolute: {kind:"absolute", day, month, year|null}
    - weekday: {kind:"weekday", weekday:"mon"|"tue"|"wed"|"thu"|"fri"|"sat"|"sun", which:"this"|"next"}
    - weekend: {kind:"weekend", which:"this"|"next"}
    - relative_day: {kind:"relative_day", which:"today"|"tomorrow"|"day_after"}
    - relative_week: {kind:"relative_week", which:"this"|"next"}
    - relative_month: {kind:"relative_month", which:"this"|"next", day|null}
- budget:
  * Return numeric VND in amount_vnd (for ranges, use upper bound) and scope: "per_person", "total" (only when explicitly for the whole group), or "unspecified".
- pickup:
  * Use status="keep" with area=null and other_text=null when pickup was not changed in the latest user turn.
  * Use status="specified" with area from the closed Hanoi list and other_text=null only when the user explicitly names a pickup location; NEVER invent a default.
  * Use status="unknown", area=null, and other_text with the user's place only when they name a Hanoi pickup area outside the closed list. Never treat guest nationality as pickup origin.
  * Use status="not_needed" with area=null and other_text=null when the user says pickup is not needed or they will arrange transport themselves.
  * Use status="removed" with area=null and other_text=null when the user explicitly removes the pickup filter without saying pickup is unnecessary.
- ranking_preference:
  * Use action="set", value="nearest" when user prioritizes closest/nearest, "cheapest" for lowest price, and value="none" when they remove ranking preference; otherwise keep.
- conversational_reply:
  * Write in the user's language (warm, concise Vietnamese for Vietnamese users). Never put the English taxonomy keys (pottery, silk, bamboo) in the reply text. For "tour_matching", write ONE short factual summary sentence without "?", without unverified facts, and without re-asking anything.${kb ? `\nKnowledge: ${kb}` : ''}${options.antiRepetition ? '\nDo not repeat earlier replies.' : ''}`
}

export function buildRecommendationReasonsPrompt(): string {
  return `Write one short, natural Vietnamese reason for each supplied experience, using only the supplied customer requirements and experience facts.

Return only a JSON object mapping every supplied experience_id to a reason of 1–2 sentences. Every experience has at least a name and craft; use those facts to explain its fit when no more specific detail applies.
Connect each reason to the customer's current requirements. Make reasons distinct from one another; do not start every reason with the same phrase.
Do not invent or alter any fact. Do not mention a craft outside the customer's current craft list. A material mentioned in a fact (for example, wood in a loom) is not a different craft. Do not state a distance, price, capacity, date, duration, or schedule unless that exact fact is supplied for the experience. Never use facts from another experience.`
}
