import type { ZodIssue } from 'zod'

// Shared by the server (validators.ts, experience-service.ts) and the form, so both use the same limits and the same words.
// Only a type comes from zod: safe in the browser bundle.

/** Length of the Experience description on Create. */
export const DESCRIPTION_MIN = 10
export const DESCRIPTION_MAX = 3000

/** Field names as the experience form writes them. */
const LABELS: Record<string, string> = {
  name: 'Tên trải nghiệm', description: 'Mô tả', categories: 'Loại hoạt động', category_other: 'Loại hoạt động khác',
  duration_minutes: 'Thời lượng mỗi ca', price_per_person: 'Giá mỗi khách', max_participants: 'Số khách tối đa mỗi ca',
  notice_period_hours: 'Số giờ đặt trước', experience_location_address: 'Địa điểm tổ chức', cancellation_policy: 'Chính sách huỷ',
  group_discounts: 'Giảm giá theo đoàn', special_rates: 'Giá đặc biệt', images: 'Ảnh trải nghiệm',
}
const FALLBACK = 'Thông tin trải nghiệm chưa hợp lệ, bạn kiểm tra lại nhé.'

const count = (value: number | bigint) => Number(value).toLocaleString('vi-VN')
const tooShort = (label: string, min: number | bigint) => `${label} cần ít nhất ${count(min)} ký tự.`
const tooLong = (label: string, max: number | bigint) => `${label} tối đa ${count(max)} ký tự.`

/** What stops this description on Create, '' when nothing does. Same rule as ExperienceCreateSchema. */
export function descriptionProblem(description: string): string {
  if (description.length < DESCRIPTION_MIN) return tooShort(LABELS.description, DESCRIPTION_MIN)
  if (description.length > DESCRIPTION_MAX) return tooLong(LABELS.description, DESCRIPTION_MAX)
  return ''
}

function issueMessage(issue: ZodIssue): string {
  if (issue.code === 'custom' && issue.message) return issue.message // our own text (experience-images.ts), translated by user-message.ts
  const label = LABELS[String(issue.path[0])]
  if (!label) return FALLBACK
  if (issue.path.length > 1) return `${label} chưa hợp lệ.` // a row inside a list or the policy
  if (issue.code === 'invalid_type') {
    if (['undefined', 'null', 'nan'].includes(issue.received)) return `${label} chưa được điền.`
    if (issue.expected === 'integer') return `${label} phải là số nguyên.`
    if (issue.expected === 'number') return `${label} phải là số.`
  }
  if (issue.code === 'too_small') {
    if (issue.type === 'array') return `Cần ít nhất ${count(issue.minimum)} ảnh.` // images is the only list with a minimum
    if (issue.type === 'string') return issue.minimum === 1 ? `${label} chưa được điền.` : tooShort(label, issue.minimum)
    if (issue.type === 'number') return issue.inclusive ? `${label} không được nhỏ hơn ${count(issue.minimum)}.` : `${label} phải lớn hơn ${count(issue.minimum)}.`
  }
  if (issue.code === 'too_big' && issue.type === 'string') return tooLong(label, issue.maximum)
  return `${label} chưa hợp lệ.`
}

/** One Vietnamese sentence per problem, never the raw zod output. "; " is the separator user-message.ts splits on. */
export const experienceIssuesMessage = (issues: readonly ZodIssue[]): string => [...new Set(issues.map(issueMessage))].join('; ') || FALLBACK
