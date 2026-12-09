import {
  hasInvalidRadiusConstraint,
  hasNonPositiveGroupSize,
  hasUnsupportedDistanceConstraint,
  hasZeroRadiusConstraint,
  isBookingActionRequest,
  isExplicitConversationReset,
} from '@/lib/ait/conversation-state'

// Requests that can be answered without the model. Each answer is fixed text; no state is changed
// except by an explicit reset.

export type PreCheck =
  | { kind: 'notice'; reply: string }
  | { kind: 'reset'; reply: string }

export function preCheckTurn(text: string, isVi = true): PreCheck | null {
  const say = (vi: string, en: string) => (isVi ? vi : en)
  if (isExplicitConversationReset(text)) {
    return { kind: 'reset', reply: say('Mình đã xoá các tiêu chí cũ. Đoàn của bạn muốn tìm trải nghiệm gì?', 'I have cleared your earlier criteria. What experience is your group looking for?') }
  }
  if (hasNonPositiveGroupSize(text)) {
    return { kind: 'notice', reply: say('Số khách không hợp lệ; vui lòng nhập số nguyên dương.', 'The group size is not valid; please enter a positive whole number.') }
  }
  if (hasZeroRadiusConstraint(text) || hasInvalidRadiusConstraint(text)) {
    return { kind: 'notice', reply: say('Bán kính không hợp lệ; vui lòng nhập giá trị lớn hơn 0 km.', 'The radius is not valid; please enter a value greater than 0 km.') }
  }
  if (hasUnsupportedDistanceConstraint(text)) {
    return { kind: 'notice', reply: say('Mình chưa hỗ trợ điều kiện khoảng cách dạng khoảng hoặc "xa hơn … km". Bạn bỏ điều kiện này hoặc nêu lại giúp mình nhé.', 'I do not support distance conditions given as a range or "farther than … km". Please drop this condition or restate it.') }
  }
  if (isBookingActionRequest(text)) {
    return { kind: 'notice', reply: say('Mình không đặt chỗ thay bạn được. Bạn dùng Yêu cầu báo giá hoặc Chat với xưởng để chốt, xưởng sẽ xác nhận lịch.', 'I cannot book for you. Please use Request quote or Chat with the workshop to confirm; the workshop will confirm the schedule.') }
  }
  return null
}
