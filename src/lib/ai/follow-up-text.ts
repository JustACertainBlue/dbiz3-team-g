import type { AitConversationState } from '@/lib/ait/conversation-state'
import { splitSentences } from './sentences'
import { logger } from '../log'

export type FollowUpField = 'group_size' | 'date' | 'budget' | 'area' | 'craft'

export interface FollowUpFields {
  missing: readonly FollowUpField[]
  known: readonly FollowUpField[]
}

interface FollowUpProfile {
  hard_constraints?: {
    group_size?: unknown
    min_group_size?: unknown
    max_budget_per_person?: unknown
    budget_per_person?: unknown
    target_date_or_range?: {
      start_date?: unknown
      date?: unknown
      end_date?: unknown
    } | null
    origin?: {
      origin_address?: unknown
      address?: unknown
    } | null
  }
  matching_attributes?: Array<{ type?: unknown }>
}

const FIELD_LABELS: Record<FollowUpField, string> = {
  group_size: 'số khách',
  date: 'ngày đi',
  budget: 'ngân sách',
  area: 'khu vực đón',
  craft: 'nghề hoặc trải nghiệm',
}

type FollowUpLanguage = 'Vietnamese' | 'English'

const FIELD_LABELS_EN: Record<FollowUpField, string> = {
  group_size: 'group size',
  date: 'travel date',
  budget: 'budget',
  area: 'pickup area',
  craft: 'craft or experience',
}

function normalizeText(text: string): string {
  return text.toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function followUpFieldsForProfile(
  profile: FollowUpProfile | null | undefined,
  state: AitConversationState,
): FollowUpFields {
  const hard = profile?.hard_constraints ?? {}
  const date = hard.target_date_or_range ?? {}
  const attributes = profile?.matching_attributes ?? []
  const hasProfileCraft = attributes.some(attribute => attribute.type === 'craft_preference')
  const relaxed = state.relaxed_fields.map(normalizeText)
  const groupRelaxed = relaxed.some(value => /group size|so khach|quy mo doan/.test(value))
  const dateRelaxed = relaxed.some(value => /date|ngay|thoi gian/.test(value))
  const budgetRelaxed = relaxed.some(value => /budget|ngan sach|kinh phi|chi phi/.test(value))
  const areaRelaxed = relaxed.some(value => /area|origin|pickup|khu vuc|diem don|xuat phat/.test(value))
  const craftRelaxed = relaxed.some(value => /craft|experience|nghe|trai nghiem/.test(value))
  const hasCraft = Boolean(state.craft || state.crafts?.length || state.craft_no_data
    || state.slots.craft || hasProfileCraft || craftRelaxed)
  const fields: Record<FollowUpField, boolean> = {
    group_size: groupRelaxed || typeof (hard.group_size ?? hard.min_group_size ?? state.group_size ?? state.slots.group_size?.value) === 'number',
    date: dateRelaxed || Boolean(date.start_date ?? date.date ?? date.end_date ?? state.date ?? state.slots.date?.value),
    budget: typeof (hard.max_budget_per_person ?? hard.budget_per_person
      ?? state.budget_per_person ?? state.slots.budget_per_person?.value ?? state.budget_amount) === 'number' || budgetRelaxed,
    area: Boolean(hard.origin?.origin_address ?? hard.origin?.address ?? state.origin) || areaRelaxed,
    craft: hasCraft,
  }
  const areaRelevant = Boolean(state.radius_km || state.ranking_preferences?.nearest
    || state.slots.radius || state.slots.nearest)
  const known = (Object.keys(fields) as FollowUpField[])
    .filter(field => fields[field])
  const missing = (Object.keys(fields) as FollowUpField[])
    .filter(field => !known.includes(field) && (field !== 'area' || areaRelevant))

  return { missing, known }
}

function mentionedFields(text: string): Set<FollowUpField> {
  const value = normalizeText(text)
  const fields = new Set<FollowUpField>()
  if (/(so khach|so nguoi|bao nhieu khach|bao nhieu nguoi|quy mo doan|group size|pax|guests?)/.test(value)) {
    fields.add('group_size')
  }
  if (/(ngay di|ngay nao|thoi gian|khi nao|date|when)/.test(value)) fields.add('date')
  if (/(ngan sach|kinh phi|chi phi|muc gia|budget|price|cost)/.test(value)) fields.add('budget')
  if (/(khu vuc|diem don|xuat phat|khoi hanh|dia diem|o dau|origin|pickup|where)/.test(value)) {
    fields.add('area')
  }
  if (/(nghe|craft|trai nghiem|lang nghe|gom|lua|may tre|non la|roi nuoc|workshop|hoat dong)/.test(value)) {
    fields.add('craft')
  }
  return fields
}

export function validateFollowUpText(
  text: string,
  fields: FollowUpFields,
  language: FollowUpLanguage = 'Vietnamese',
): boolean {
  const value = text.trim()
  if (!value || value.length > 240 || /[\r\n•]/.test(value)) return false
  const sentences = splitSentences(value).map(sentence => sentence.replace(/[.!?？]+$/u, '')).filter(sentence => sentence.trim())
  if (sentences.length < 1 || sentences.length > 2) return false

  const normalized = normalizeText(value)
  const hasExpectedLanguage = language === 'Vietnamese'
    ? /(?:ban|minh|cho|khach|ngay di|ngan sach|khu vuc|nghe|trai nghiem)/.test(normalized)
    : /(?:you|your|group|date|budget|area|craft|experience|please|share|tell)/.test(normalized)
  if (!hasExpectedLanguage) return false

  const mentioned = mentionedFields(value)
  if (!fields.missing.some(field => mentioned.has(field))) return false
  if (fields.known.some(field => mentioned.has(field))) return false
  if (/(workshop|tham gia|hoat dong|so sanh|buoc tiep|lich trinh|tour phu hop|goi y them)/.test(normalizeText(value))) {
    return false
  }
  return true
}

export function fallbackFollowUpText(
  fields: FollowUpFields,
  previousTexts: string[] = [],
  language: FollowUpLanguage = 'Vietnamese',
): string {
  if (fields.missing.length === 0) return ''
  const labels = fields.missing.map(field => language === 'Vietnamese' ? FIELD_LABELS[field] : FIELD_LABELS_EN[field])
  const joined = labels.length === 1
    ? labels[0]
    : language === 'Vietnamese'
      ? `${labels.slice(0, -1).join(', ')} và ${labels[labels.length - 1]}`
      : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`
  const candidates = language === 'Vietnamese'
    ? [
      `Nếu bạn cho mình biết ${joined}, mình sẽ lọc sát hơn.`,
      `Bạn có thể chia sẻ ${joined} để mình gợi ý sát hơn nhé.`,
      `Mình sẽ lọc chính xác hơn nếu biết ${joined}.`,
      `Mình cần ${joined} để chọn trải nghiệm phù hợp hơn cho đoàn.`,
      `Khi tiện, bạn gửi mình ${joined} nhé; mình sẽ lọc tiếp.`,
      `Để chọn sát hơn, bạn cho mình xin ${joined} nhé.`,
      `Bạn chia sẻ thêm ${joined} giúp mình nhé.`,
      `Mình có thể lọc các lựa chọn phù hợp hơn nếu bạn cho biết ${joined}.`,
    ]
    : [
      `Please share ${joined} so I can narrow down the matches.`,
      `Could you let me know ${joined}? That will help me refine the options.`,
      `I can make a closer match if you provide ${joined}.`,
      `I need ${joined} to find the most suitable experiences for your group.`,
      `When convenient, please send me ${joined} so I can refine the options.`,
      `To narrow the choices, could you share ${joined}?`,
      `Please tell me ${joined} to help me find a better fit.`,
      `I can find more suitable options once I know ${joined}.`,
    ]
  const previous = new Set(previousTexts.map(normalizeText))
  return candidates.find(candidate => !previous.has(normalizeText(candidate))) ?? candidates[0]
}

export async function resolveFollowUpText(
  fields: FollowUpFields,
  previousTexts: string[],
  generate: () => Promise<string>,
  language: FollowUpLanguage = 'Vietnamese',
): Promise<string> {
  if (fields.missing.length === 0) return ''
  try {
    const generated = (await generate()).trim()
    if (validateFollowUpText(generated, fields, language)
      && !previousTexts.some(previous => normalizeText(previous) === normalizeText(generated))) {
      return generated
    }
  } catch {
    logger.warn('[AIT] follow-up text generation failed; using a server-built sentence')
  }
  return fallbackFollowUpText(fields, previousTexts, language)
}
