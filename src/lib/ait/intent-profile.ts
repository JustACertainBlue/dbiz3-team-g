// Who the trip is for, why, and what kind of activity they want. The parse model fills these (explicit or inferred);
// this module validates them against closed enums and an evidence check, and maps them to what matching and the
// reason writer understand. Pure, no I/O.
import type { ExperienceCategory } from '@/lib/prf/experience-categories'

export const AUDIENCES = [
  'primary_students', 'secondary_students', 'university_students', 'families_with_kids',
  'seniors', 'corporate', 'foreign_tourists', 'general',
] as const
export type Audience = typeof AUDIENCES[number]

export const PURPOSES = ['education', 'team_building', 'leisure', 'photography', 'souvenir'] as const
export type Purpose = typeof PURPOSES[number]

export const EXPERIENCE_KINDS = ['hands_on', 'tour_only', 'tasting'] as const
export type ExperienceKind = typeof EXPERIENCE_KINDS[number]

/** Experience categories (as workshops tag them) that satisfy each wanted kind. */
export const KIND_CATEGORIES: Record<ExperienceKind, ExperienceCategory[]> = {
  hands_on: ['Workshop/Hands-on', 'Combo'],
  tour_only: ['Sightseeing', 'Cultural Show', 'Combo'],
  tasting: ['Culinary/Tasting', 'Combo'],
}

/** What each audience usually needs. Used when the customer named the audience but not the activity kind, and to
 * tell the reason writer which facts are worth mentioning. Never invents facts about a workshop. */
export const INTENT_NEEDS: Record<Audience, { default_kinds: ExperienceKind[]; mention: string[]; label_vi: string; label_en: string }> = {
  primary_students: { default_kinds: ['hands_on'], mention: ['hands_on', 'duration', 'max_participants'], label_vi: 'học sinh tiểu học', label_en: 'primary school pupils' },
  secondary_students: { default_kinds: ['hands_on'], mention: ['hands_on', 'max_participants'], label_vi: 'học sinh THCS/THPT', label_en: 'secondary school students' },
  university_students: { default_kinds: [], mention: ['craft_story', 'hands_on'], label_vi: 'sinh viên', label_en: 'university students' },
  families_with_kids: { default_kinds: ['hands_on'], mention: ['hands_on', 'duration'], label_vi: 'gia đình có trẻ nhỏ', label_en: 'families with children' },
  seniors: { default_kinds: ['tour_only'], mention: ['duration', 'distance'], label_vi: 'khách lớn tuổi', label_en: 'senior travellers' },
  corporate: { default_kinds: ['hands_on'], mention: ['max_participants', 'hands_on'], label_vi: 'đoàn công ty', label_en: 'corporate groups' },
  foreign_tourists: { default_kinds: [], mention: ['languages', 'hands_on'], label_vi: 'khách nước ngoài', label_en: 'international visitors' },
  general: { default_kinds: [], mention: [], label_vi: 'khách lẻ', label_en: 'general visitors' },
}

export const PURPOSE_LABELS: Record<Purpose, { vi: string; en: string }> = {
  education: { vi: 'học tập, trải nghiệm thực tế', en: 'learning' },
  team_building: { vi: 'gắn kết tập thể', en: 'team building' },
  leisure: { vi: 'thư giãn, tham quan', en: 'leisure' },
  photography: { vi: 'chụp ảnh', en: 'photography' },
  souvenir: { vi: 'tự làm quà mang về', en: 'a handmade souvenir' },
}

export interface IntentProfileUpdate {
  action: 'keep' | 'set' | 'clear'
  audience: string | null
  purpose: string | null
  experience_kinds: string[]
  source: 'explicit' | 'inferred' | null
  evidence: string | null
}

export interface IntentProfile {
  audience?: Audience
  purpose?: Purpose
  experience_types?: ExperienceKind[]
  /** true when the kinds were filled from INTENT_NEEDS rather than said or inferred from the customer's words. */
  experience_types_defaulted?: boolean
}

const fold = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** The evidence must be words the customer actually wrote (accent-insensitive). A model that cannot quote the words it
 * inferred from has guessed, so the inference is dropped. */
export function evidenceSupported(evidence: string | null | undefined, userText: string): boolean {
  if (!evidence) return false
  const needle = fold(evidence)
  if (needle.length < 2) return false
  return fold(userText).includes(needle)
}

const pick = <T extends string>(value: unknown, allowed: readonly T[]): T | undefined =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value) ? value as T : undefined

/**
 * Applies the model's intent_profile to the current profile.
 * - keep: unchanged. clear: everything removed.
 * - set: fields given replace the old ones; a null field keeps the old value.
 * - inferred values need evidence found in the customer's own text; otherwise the update is ignored (with an error code).
 */
export function applyIntentProfileUpdate(
  current: IntentProfile,
  raw: unknown,
  userText: string | undefined,
): { profile: IntentProfile; errors: string[] } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { profile: current, errors: [] }
  const update = raw as Partial<IntentProfileUpdate>
  if (update.action === 'clear') return { profile: {}, errors: [] }
  if (update.action !== 'set') return { profile: current, errors: [] }
  if (update.source === 'inferred' && userText !== undefined && !evidenceSupported(update.evidence, userText)) {
    return { profile: current, errors: ['intent_profile_evidence_missing'] }
  }

  const next: IntentProfile = { ...current }
  const audience = pick(update.audience, AUDIENCES)
  const purpose = pick(update.purpose, PURPOSES)
  const kinds = Array.isArray(update.experience_kinds)
    ? [...new Set(update.experience_kinds.map(kind => pick(kind, EXPERIENCE_KINDS)).filter((kind): kind is ExperienceKind => Boolean(kind)))]
    : []
  if (audience) next.audience = audience
  if (purpose) next.purpose = purpose
  if (kinds.length > 0) {
    next.experience_types = kinds
    delete next.experience_types_defaulted
  } else if (audience && (!next.experience_types?.length || next.experience_types_defaulted)) {
    const defaults = INTENT_NEEDS[audience].default_kinds
    if (defaults.length > 0) {
      next.experience_types = [...defaults]
      next.experience_types_defaulted = true
    } else if (next.experience_types_defaulted) {
      delete next.experience_types
      delete next.experience_types_defaulted
    }
  }
  return { profile: next, errors: [] }
}

/** Experience categories matching should prefer for the wanted kinds. */
export function categoriesForKinds(kinds: readonly ExperienceKind[] | undefined): string[] {
  return [...new Set((kinds ?? []).flatMap(kind => KIND_CATEGORIES[kind] ?? []))]
}
