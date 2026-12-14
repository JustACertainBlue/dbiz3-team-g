// What a refinement turn changed, and a short reply that says only that ("Mình đã cập nhật ngân sách dưới
// 300.000 ₫/người."), instead of the model re-writing the whole summary every turn. Pure.
import type { AitConversationState } from './conversation-state'
import { craftLabelVi } from '@/lib/ai/turn-guards'
import { INTENT_NEEDS } from './intent-profile'

export type ChangedSlot = 'craft' | 'group_size' | 'budget' | 'date' | 'origin' | 'ranking' | 'audience' | 'exclusions'

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

export function changedSlots(before: AitConversationState, after: AitConversationState): ChangedSlot[] {
  const changed: ChangedSlot[] = []
  if (!same([...(before.crafts ?? [])].sort(), [...(after.crafts ?? [])].sort())) changed.push('craft')
  if (!same(before.group_size, after.group_size)) changed.push('group_size')
  if (!same(before.budget_per_person, after.budget_per_person)) changed.push('budget')
  if (!same(before.date, after.date)) changed.push('date')
  if (!same(before.origin, after.origin)) changed.push('origin')
  if (!same(before.ranking_preferences, after.ranking_preferences)) changed.push('ranking')
  if (!same(before.audience, after.audience)) changed.push('audience')
  if (!same(before.exclusions, after.exclusions)) changed.push('exclusions')
  return changed
}

/** True when the conversation already had search criteria, so a turn is a refinement rather than the first ask. */
export function hadCriteria(state: AitConversationState): boolean {
  return Boolean(state.crafts?.length || state.group_size || state.budget_per_person || state.date || state.origin)
}

const WEEKDAYS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']
const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function dayLabel(iso: string, isVi = true): string {
  const [y, m, d] = iso.split('-').map(Number)
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return isVi ? `${WEEKDAYS[weekday]} ${d}/${m}` : `${WEEKDAYS_EN[weekday]} ${d}/${m}`
}

const money = (amount: number) => `${amount.toLocaleString('vi-VN')} ₫`

/** One short sentence naming only what changed; undefined when nothing it can describe changed. */
export function deltaReply(before: AitConversationState, after: AitConversationState, isVi = true): string | undefined {
  const parts: string[] = []
  for (const slot of changedSlots(before, after)) {
    if (slot === 'craft') {
      if (after.crafts?.length) parts.push(isVi ? `nghề ${after.crafts.map(craftLabelVi).join(' và ')}` : `craft: ${after.crafts.join(', ')}`)
      else parts.push(isVi ? 'không giới hạn nghề' : 'any craft')
    } else if (slot === 'group_size') {
      if (after.group_size) parts.push(isVi ? `${after.group_size} khách` : `${after.group_size} guests`)
    } else if (slot === 'budget') {
      parts.push(after.budget_per_person
        ? (isVi ? `ngân sách tối đa ${money(after.budget_per_person)}/người` : `budget up to ${money(after.budget_per_person)} per person`)
        : (isVi ? 'bỏ giới hạn ngân sách' : 'no budget limit'))
    } else if (slot === 'date') {
      parts.push(after.date ? (isVi ? `ngày đi ${dayLabel(after.date)}` : `date ${dayLabel(after.date, false)}`) : (isVi ? 'chưa chốt ngày' : 'no fixed date'))
    } else if (slot === 'origin') {
      parts.push(after.origin ? (isVi ? `đón ở ${after.origin}` : `pickup at ${after.origin}`) : (isVi ? 'không cần đón' : 'no pickup'))
    } else if (slot === 'ranking') {
      if (after.ranking_preferences?.nearest) parts.push(isVi ? 'xếp xưởng gần nhất lên trước' : 'nearest first')
      else if (after.ranking_preferences?.cheapest) parts.push(isVi ? 'xếp giá thấp nhất lên trước' : 'lowest price first')
    } else if (slot === 'audience' && after.audience) {
      parts.push(isVi ? `đoàn ${INTENT_NEEDS[after.audience].label_vi}` : `for ${INTENT_NEEDS[after.audience].label_en}`)
    }
  }
  if (parts.length === 0) return undefined
  return isVi ? `Mình đã cập nhật: ${parts.join(', ')}.` : `Updated: ${parts.join(', ')}.`
}
