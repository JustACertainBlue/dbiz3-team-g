import { hanoiDate, isQueryDate } from '@/lib/booking/clock'
import { craftLabel } from '@/lib/matching/craft-taxonomy'
import type { AitConversationState } from '@/lib/ait/conversation-state'

// Small, deterministic checks applied to one conversation turn after the model has answered.

const EXPLICIT_DATE = /\b(?:(\d{4})-(\d{2})-(\d{2})|(\d{1,2})\/(\d{1,2})\/(\d{4}))\b/

/**
 * When the Agency wrote a complete date (with a year) that is already behind us, or that does not exist
 * (31/02), say so plainly.
 * Without a year the date means its next occurrence, so it can never be in the past.
 */
export function pastDateNotice(text: string, now: Date, isVi = true): string | undefined {
  const m = text.match(EXPLICIT_DATE)
  if (!m) return undefined
  const [year, month, day] = m[1] ? [m[1], m[2], m[3]] : [m[6], m[5], m[4]]
  const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
  const shown = `${day.padStart(2, '0')}/${month.padStart(2, '0')}/${year}`
  // A date that does not exist (31/02) is not a past date; say what is wrong with it.
  if (!isQueryDate(iso)) return isVi ? `Ngày ${shown} không tồn tại. Bạn vui lòng nhập lại một ngày hợp lệ.` : `The date ${shown} does not exist. Please enter a valid date.`
  if (iso >= hanoiDate(now.getTime())) return undefined
  return isVi
    ? `Ngày ${shown} đã qua. Bạn vui lòng chọn một ngày từ hôm nay trở đi.`
    : `The date ${shown} has already passed. Please choose a date from today onward.`
}

const VI_LABELS: Record<string, string> = {
  silk: 'dệt lụa',
  embroidery: 'thêu tay',
  pottery: 'làm gốm',
  woodcarving: 'chạm khắc gỗ',
  food: 'ẩm thực làng nghề',
  metalwork: 'đúc đồng',
  painting: 'sơn mài và tranh',
  'conical hat': 'làm nón lá',
  bamboo: 'mây tre đan',
  'water puppetry': 'múa rối nước',
}

/** Vietnamese craft name for the reply. Fixing it here means no English key is ever translated later. */
export function craftLabelVi(craft: string): string {
  return VI_LABELS[craft.toLowerCase()] ?? craftLabel(craft)
}

/** Craft name in the language of the Agency's message (English labels come from the craft catalog). */
export function craftLabelFor(craft: string, isVi: boolean): string {
  return isVi ? craftLabelVi(craft) : craftLabel(craft)
}

/** One suggestion target per craft the Agency named. Crafts are never merged into one itinerary. */
export function craftSuggestionTargets(state: Pick<AitConversationState, 'craft' | 'crafts' | 'craft_no_data'>): string[] {
  // A craft with no data is answered alone: no earlier craft's candidates are reused for this turn (SOFT-06).
  if (state.craft_no_data && state.craft) return [state.craft]
  const crafts = state.crafts?.length ? state.crafts : state.craft ? [state.craft] : []
  return [...new Set(crafts)]
}
