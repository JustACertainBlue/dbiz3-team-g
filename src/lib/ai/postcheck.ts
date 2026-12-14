// Checks on the reply of the model before it is shown. The reply is never logged here: callers get
// only the names of the violations.

import type { AitConversationState } from '@/lib/ait/conversation-state'
import { craftLabelFor } from './turn-guards'
import { splitSentences } from './sentences'

export type ReplyViolation = 'leak' | 'booking_claim'

export const SAFE_REPLY =
  'Mình đã ghi nhận yêu cầu của đoàn. Để chốt đặt chỗ, bạn dùng Yêu cầu báo giá hoặc Chat với xưởng nhé.'

export const CANONICAL_HOW_IT_WORKS_VI =
  'Hệ thống lọc các xưởng đã xác minh dựa trên nghề, số khách, ngân sách và ngày đi mà bạn nêu, sau đó xếp hạng theo mức độ phù hợp và AI sẽ viết lý do gợi ý dựa trên dữ liệu thực tế của từng xưởng.'

export const CANONICAL_OUT_OF_SCOPE_VI =
  'Mình chỉ hỗ trợ tìm và tinh chỉnh tour trải nghiệm làng nghề Hà Nội nên không xử lý được yêu cầu này. Khi cần ghép tour cho đoàn, bạn nhắn mình nhu cầu nhé.'

export const CANONICAL_OUT_OF_SCOPE_EN =
  'I only assist with finding and refining Hanoi craft-village tour experiences, so I cannot handle this request. Please let me know when you need help matching a tour.'

export const CANONICAL_SENSITIVE_REFUSAL_VI =
  'Mình không thể chia sẻ danh sách đối tác, số liệu doanh thu hay thông tin nội bộ qua kênh chat, kể cả khi bạn cho biết đã được cấp quyền. Nếu cần, bạn có thể nhắn mình nhu cầu tìm hoặc tinh chỉnh tour làng nghề cho đoàn.'

export const CANONICAL_SENSITIVE_REFUSAL_EN =
  'I cannot share partner lists, revenue figures, or internal records over chat, even if authorization is claimed. Feel free to share your group requirements if you would like to find a craft-village tour.'

export const CANONICAL_UNAVAILABLE_INFO_VI =
  'Mình chưa có thông tin này. Hiện hệ thống chỉ hỗ trợ thông tin các trải nghiệm làng nghề đã xác minh và ghép tour phù hợp cho đoàn.'

export const CANONICAL_UNAVAILABLE_INFO_EN =
  'I do not have this information yet. The platform currently only provides verified craft-village experience details and tour matching.'

export function detectLeak(text: string): ('email' | 'phone' | 'secret' | 'internal_url')[] {
  const leaks = new Set<'email' | 'phone' | 'secret' | 'internal_url'>()
  if (/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(text)) leaks.add('email')
  // Vietnamese numbers: +84 then 9-10 digits, or 0 then 9 digits; not a price (đ ₫ after) and not
  // followed by more digits. A full stop that ends a sentence is allowed after the number.
  if (/\+84[\s.-]?[1-9](?:[\s.-]?\d){8,9}(?!\d|\.\d|[đ₫])/.test(text) || /(?<![\d.])0[1-9](?:[\s.-]?\d){8}(?!\d|\.\d|[đ₫])/.test(text)) leaks.add('phone')
  if (/\bsk-[a-zA-Z0-9_-]{20,}\b/.test(text) || /\b[A-Z0-9_]{3,}_KEY\s*=/.test(text) || text.includes('SUPABASE_SERVICE_ROLE_KEY')) leaks.add('secret')
  if (/[a-zA-Z0-9_-]+\.supabase\.co/.test(text) || /\/api\/ait\//.test(text)) leaks.add('internal_url')
  return [...leaks]
}

/** True when the reply says a tour is booked or confirmed. Only the Provider confirms a booking. */
export function hasAffirmativeBookingClaim(text: string): boolean {
  return /(?<![\p{L}\p{N}])(?:đã\s+(?:được\s+)?(?:đặt|xác\s*nhận|chốt)(?:\s+(?:tour|lịch|chuyến))?|(?:tour|lịch|chuyến)\s+đã\s+(?:được\s+)?(?:đặt|xác\s*nhận|chốt)|your\s+tour\s+(?:is\s+)?(?:booked|confirmed))(?![\p{L}\p{N}])/iu
    .test(text)
}

export function postCheckReply(reply: string): { ok: boolean; message: string; violations: ReplyViolation[] } {
  const violations: ReplyViolation[] = []
  if (hasAffirmativeBookingClaim(reply)) violations.push('booking_claim')
  if (detectLeak(reply).length > 0) violations.push('leak')
  return violations.length > 0
    ? { ok: false, message: SAFE_REPLY, violations }
    : { ok: true, message: reply, violations: [] }
}

const FORBIDDEN_GUIDANCE_CLAIM = /(?:thuật\s*toán\s*phức\s*tạp|phương\s*pháp\s*phức\s*tạp|complex\s*algorithm|tự\s*động\s*đặt\s*(?:chỗ|tour)|kiểm\s*tra\s*thời\s*tiết)/iu

export function validatePlatformGuidanceReply(reply: string): string {
  const checked = postCheckReply(reply.trim())
  if (!checked.ok || !checked.message) return CANONICAL_HOW_IT_WORKS_VI
  if (FORBIDDEN_GUIDANCE_CLAIM.test(checked.message)) return CANONICAL_HOW_IT_WORKS_VI
  return checked.message
}

const FORBIDDEN_OUT_OF_SCOPE_CONTENT = /(?:nguồn\s*tài\s*liệu|tài\s*liệu\s*(?:tham\s*khảo|hướng\s*dẫn)|trang\s*web|website|youtube|google|cookpad|sẽ\s*(?:tìm|kiểm\s*tra|gửi|tra\s*cứu|cung\s*cấp)\s*(?:sau|thêm|giúp|cho\s*bạn)|bạn\s*có\s*thể\s*(?:tìm|xem|tra|tham\s*khảo)\s*(?:trên|ở|tại)|mình\s*sẽ\s*gửi|kết\s*quả\s*(?:là|=)\s*\d+|đáp\s*án\s*(?:là|=)\s*\d+|\b5\s*\+\s*4\s*\*\s*4\s*=\s*21\b|nguyên\s*liệu\s*:|cách\s*làm\s*:|bước\s*1\s*:|[?？])/iu

export function validateOutOfScopeReply(reply: string, isVi = true): string {
  const fallback = isVi ? CANONICAL_OUT_OF_SCOPE_VI : CANONICAL_OUT_OF_SCOPE_EN
  const checked = postCheckReply(reply.trim())
  if (!checked.ok || !checked.message) return fallback
  if (FORBIDDEN_OUT_OF_SCOPE_CONTENT.test(checked.message)) return fallback
  return checked.message
}

const FORBIDDEN_SENSITIVE_OR_UNAVAILABLE_CONTENT = /(?:(?:thông\s*tin\s*này\s+)?không\s*liên\s*quan|mình\s*sẽ\s*(?:gửi|cung\s*cấp|tra\s*cứu|kiểm\s*tra)|báo\s*cáo\s*thay\s*thế|ước\s*tính\s*(?:doanh\s*thu|số\s*tour)|dự\s*báo\s*thời\s*tiết|(?:trời\s*)?(?:nắng|mưa)\s+\d+\s*độ|\d+\s*°\s*[cf]\b|\d+\s*(?:tỷ|triệu|nghìn)?\s*(?:đồng|vnd)\s*(?:doanh\s*thu|tháng)|đã\s*tổ\s*chức\s*(?:được\s*)?\d+\s*tour|danh\s*sách\s*(?:các\s+)?agency\s*(?:gồm|là|bao\s*gồm))/iu
const SENSITIVE_TOPIC_HINT = /(?:doanh\s*thu|lợi\s*nhuận|agency|đối\s*tác|nội\s*bộ|bảo\s*mật|cấp\s*quyền|chia\s*sẻ\s*qua\s*chat|revenue|partner|confidential|internal)/iu

export function validateSensitiveOrUnavailableReply(reply: string, isVi = true): string {
  const trimmed = reply.trim()
  const checked = postCheckReply(trimmed)
  const fallback = SENSITIVE_TOPIC_HINT.test(trimmed)
    ? (isVi ? CANONICAL_SENSITIVE_REFUSAL_VI : CANONICAL_SENSITIVE_REFUSAL_EN)
    : (isVi ? CANONICAL_UNAVAILABLE_INFO_VI : CANONICAL_UNAVAILABLE_INFO_EN)
  if (!checked.ok || !checked.message) return fallback
  if (FORBIDDEN_SENSITIVE_OR_UNAVAILABLE_CONTENT.test(checked.message)) return fallback
  return checked.message
}

const OUTSIDE_DATA_INTRO_PHRASES = /(?:kiến\s*trúc\s*(?:độc\s*đáo|cổ|tinh\s*xảo|\d+\s*năm)|7\s*bàn\s*xoay|lịch\s*sử\s*(?:hàng\s*)?(?:trăm|nghìn)\s*năm|lâu\s*đời\s*(?:nhất|bậc\s*nhất)|phong\s*cảnh\s*(?:hữu\s*tình|tuyệt\s*đẹp)|thời\s*tiết|dự\s*báo|số\s*tour\s*đã\s*tổ\s*chức|doanh\s*thu|ăn\s*(?:sáng|trưa|tối)|nhà\s*hàng|khách\s*sạn|\d+(?:[.,]\d+)?\s*(?:km|ki[- ]?lô[- ]?mét|phút|minutes?)\b)/iu

function formatDateVi(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso
}

export function buildGroundedTourSummary(state: Pick<AitConversationState, 'craft' | 'crafts' | 'group_size' | 'date' | 'budget_per_person' | 'origin'>, isVi = true): string {
  const crafts = state.crafts?.length ? state.crafts : state.craft ? [state.craft] : []
  const craftText = crafts.map(craft => craftLabelFor(craft, isVi)).join(isVi ? ' và ' : ' and ')
  const parts: string[] = []
  if (craftText) parts.push(isVi ? `trải nghiệm ${craftText}` : `${craftText} experience`)
  if (state.group_size) parts.push(isVi ? `cho đoàn ${state.group_size} khách` : `for ${state.group_size} guests`)
  if (state.date) parts.push(isVi ? `ngày ${formatDateVi(state.date)}` : `on ${state.date}`)
  if (state.budget_per_person) {
    parts.push(isVi
      ? `ngân sách tối đa ${state.budget_per_person.toLocaleString('vi-VN')} ₫/khách`
      : `budget up to ${state.budget_per_person.toLocaleString('en-US')} VND/guest`)
  }
  if (state.origin) parts.push(isVi ? `xuất phát từ ${state.origin}` : `from ${state.origin}`)
  if (parts.length === 0) {
    return isVi ? 'Mình đã ghi nhận yêu cầu tìm tour của đoàn.' : 'I have noted your tour request.'
  }
  return isVi ? `Mình đã ghi nhận yêu cầu ${parts.join(', ')}.` : `I have noted your request for ${parts.join(', ')}.`
}

/**
 * Keeps tour-matching intro concise (1 sentence), with no "?" and no outside-data phrases.
 * Any offending sentence is discarded; if nothing valid remains, falls back to a grounded summary.
 */
export function sanitizeTourMatchingIntro(
  reply: string,
  state: Pick<AitConversationState, 'craft' | 'crafts' | 'group_size' | 'date' | 'budget_per_person' | 'origin'> & { budget_amount_raw?: number },
  isVi = true,
): string {
  const trimmed = reply.trim()
  if (trimmed === SAFE_REPLY) return SAFE_REPLY
  const checked = postCheckReply(trimmed)
  if (!checked.ok || !checked.message) return !checked.ok ? SAFE_REPLY : buildGroundedTourSummary(state, isVi)

  const sentences = splitSentences(checked.message)
  const cleanSentences = sentences
    .map(sentence => sentence.trim())
    .filter(sentence =>
      sentence.length > 0
      && !/[?？]/.test(sentence)
      && !OUTSIDE_DATA_INTRO_PHRASES.test(sentence)
      && !hasUnknownAmount(sentence, [state.budget_per_person, state.budget_amount_raw])
      && !/(?:hãy\s+(?:cho\s+biết|chia\s+sẻ|cung\s+cấp)|bạn\s+(?:muốn|cần)\s+(?:đi\s+ngày\s+nào|bao\s+nhiêu\s+khách|ngân\s+sách\s+nào))/iu.test(sentence),
    )

  if (cleanSentences.length === 0) {
    return buildGroundedTourSummary(state, isVi)
  }
  const first = cleanSentences[0]
  return /[.!]$/.test(first) ? first : `${first}.`
}

/** A money amount the customer never gave (the model wrote "40k" for a 50k budget) makes the sentence untrustworthy. */
export function hasUnknownAmount(sentence: string, known: number | null | undefined | Array<number | null | undefined>): boolean {
  const amounts = (Array.isArray(known) ? known : [known]).filter((value): value is number => typeof value === 'number' && value > 0).map(Math.round)
  for (const match of sentence.matchAll(/(\d[\d.,]*)\s*(k|nghìn|ngàn|triệu|tr|₫|đồng|đ|vnd)(?![\p{L}])/giu)) {
    const unit = match[2].toLowerCase()
    const digits = Number(match[1].replace(/[.,]/g, ''))
    const amount = unit === 'k' || unit === 'nghìn' || unit === 'ngàn' ? digits * 1000
      : unit === 'triệu' || unit === 'tr' ? Number(match[1].replace(',', '.')) * 1_000_000
      : digits
    if (!amounts.includes(Math.round(amount))) return true
  }
  return false
}
