import { findCraftMentions } from '@/lib/matching/craft-taxonomy'

/**
 * Model-independent safety net for the question "does this turn ask the platform to suggest villages or
 * activities?". A weak or differently-configured model may label such a turn "platform_guidance", which
 * would answer in prose and show no cards. This check is deterministic, so the Agency always gets
 * suggestions whatever model answered. It never overrides out_of_scope or sensitive_or_unavailable.
 */

// Questions about how the platform itself works, or requests the platform cannot do: these stay guidance.
const PLATFORM_QUESTION = /(?:hệ\s*thống|nền\s*tảng|thuật\s*toán|cách\s+(?:ghép|hoạt\s*động|xếp\s*hạng|tính|dùng|sử\s*dụng)|ghép\s+(?:như|thế)\s*nào|xếp\s*hạng|thang\s*điểm|công\s*thức|quy\s*trình|như\s+thế\s+nào|như\s+nào|giải\s*thích|hướng\s*dẫn|báo\s*giá|how\s+(?:does|do|to)|what\s+is|explain)/iu

const GREETING_ONLY = /^\s*(?:xin\s*chào|chào|hello|hi|hey|alo)\b[\s\p{P}]*$/iu

// Words that ask for suggestions or for what a village, craft or activity offers.
const DISCOVERY_WORDS = /(?:gợi\s*ý|đề\s*xuất|hoạt\s*động|trải\s*nghiệm|tham\s*quan|workshop|tour|xưởng|làng|có\s+gì|có\s+những\s+gì|ngẫu\s*nhiên|random|bất\s*kỳ|suggest|recommend|activities|experiences)/iu

// Short follow-ups that only make sense after a craft was already discussed.
const SHORT_FOLLOW_UP = /^\s*(?:hoạt\s*động\s+nào|có\s+gì(?:\s+nữa)?|còn\s+gì(?:\s+nữa)?|giá\s+(?:sao|bao\s*nhiêu)|bao\s*nhiêu\s*tiền|gợi\s*ý(?:\s+(?:đi|thêm|nữa))?|nữa\s+đi)[\s\p{P}]*$/iu

export interface DiscoveryDecision {
  isDiscovery: boolean
  crafts: { preference: string; span: string }[]
}

/** True when the latest Agency turn should run matching and show cards even though the model said guidance. */
export function detectDiscoveryRequest(text: string, hasCurrentCraft: boolean): DiscoveryDecision {
  const none: DiscoveryDecision = { isDiscovery: false, crafts: [] }
  if (!text.trim() || GREETING_ONLY.test(text)) return none
  if (PLATFORM_QUESTION.test(text)) return none
  const crafts = findCraftMentions(text)
  if (crafts.length > 0) return { isDiscovery: true, crafts }
  if (DISCOVERY_WORDS.test(text)) return { isDiscovery: true, crafts: [] }
  if (hasCurrentCraft && SHORT_FOLLOW_UP.test(text)) return { isDiscovery: true, crafts: [] }
  return none
}
