// PRF128 Edit Provider Profile form helpers (slice A, US-4).
// The form shows only FR-004 inputs, filled from the API (no hard-coded demo values, decision Q1
// 2026-11-04), and Save sends only the fields the Provider changed.
import { craftLabel } from '@/lib/explore/vocabulary'
import { cleanExtraInfo, effectiveExtraInfo, type ExtraInfoItem } from './extra-info'
import { cleanFaq, effectiveFaq, sameFaq, type FaqItem } from './faq'

export const PROVIDER_CRAFT_TYPES = ['Ceramics', 'Silk/Textile', 'Woodcarving', 'Food/Culinary', 'Metalwork', 'Paper/Painting', 'Other'] as const

/** Select options: stored English value, Vietnamese label (same labels as the public workshop page). */
export const PROVIDER_CRAFT_OPTIONS = PROVIDER_CRAFT_TYPES.map(value => ({ value, label: craftLabel(value) }))

/** ISO 8601 weekday labels (spec-BKG #28: 1 = Monday … 7 = Sunday). */
export const WEEKDAY_LABELS: Record<number, string> = {
  1: 'Thứ Hai', 2: 'Thứ Ba', 3: 'Thứ Tư', 4: 'Thứ Năm', 5: 'Thứ Sáu', 6: 'Thứ Bảy', 7: 'Chủ nhật',
}

export interface OperatingHourRow {
  weekday: number
  local_start: string
  local_end: string
}

export const HIGHLIGHT_ROWS = 4
export interface HighlightRow { title: string; sub: string }

export interface ProviderEditForm {
  business_name: string
  craft_type: string
  business_registration: string
  location_address: string
  general_description: string
  /** Comma-separated in the form; sent as an array. */
  artisan_names: string
  phone_number: string
  business_email: string
  /** "Tên nghề" (design 08/12): typed when the craft group is "Nghề khác"; part of the versioned craft, so it goes to UBND with it. */
  craft_name: string
  /** "Thông tin thêm" (H11): public workshop facts (provider_profiles.extra_info, saved at once). Rows may be blank in the form. */
  extra_info: ExtraInfoItem[]
  /** "Câu hỏi thường gặp" (H15): provider_profiles.faq, saved at once. Opens with the generated questions while NULL. Rows may be blank in the form. */
  faq: FaqItem[]
  /** Digits as typed; '' = not set. */
  founded_year: string
  /** Always HIGHLIGHT_ROWS rows; blank rows are not saved. */
  highlights: HighlightRow[]
  operating_hours: OperatingHourRow[]
}

/** The profile fields the form reads (owner view of GET /api/prf/provider/:id). */
export interface ProviderProfileForForm {
  provider_name?: string
  craft_type?: string
  business_registration_number?: string
  location_address?: string
  general_description?: string
  artisan_names?: string[]
  contact?: { phone_number?: string; business_email?: string }
  parking_note?: string | null
  /** H11: null = never edited (the old parking_note then shows as the first row), [] = emptied. */
  extra_info?: ExtraInfoItem[] | null
  /** H15: null = never saved (faq_default, what the public page shows, then fills the form), [] = emptied. */
  faq?: FaqItem[] | null
  faq_default?: FaqItem[]
  craft_name?: string | null
  founded_year?: string | number | null
  /** villages.editorial_craft: what the public page shows as the craft. */
  highlights?: Array<{ title: string; sub?: string }> | null
  village_editorial_craft?: string
  /** Facts the public page gathers from the workshop's experiences (read only here). */
  from_experiences?: { capacity?: number; guide_languages: string[]; suitable_for: string[] }
}

/** F-SCHED-01 `operating_hours` (spec-BKG #78): ISO weekday keys, each an array of ranges. */
export type OperatingHoursByWeekday = Record<string | number, Array<{ local_start: string; local_end: string }>>

const hhmm = (value: string) => value.slice(0, 5)

export function operatingHoursToRows(hours: OperatingHoursByWeekday | null | undefined): OperatingHourRow[] {
  if (!hours) return []
  return Object.entries(hours)
    .flatMap(([weekday, ranges]) => (ranges ?? []).map(range => ({
      weekday: Number(weekday), local_start: hhmm(range.local_start), local_end: hhmm(range.local_end),
    })))
    .sort((a, b) => a.weekday - b.weekday || a.local_start.localeCompare(b.local_start))
}

export function profileToForm(profile: ProviderProfileForForm, hours: OperatingHoursByWeekday | null | undefined): ProviderEditForm {
  return {
    business_name: profile.provider_name ?? '',
    craft_type: profile.craft_type ?? '',
    craft_name: profile.craft_name ?? '',
    business_registration: profile.business_registration_number ?? '',
    location_address: profile.location_address ?? '',
    general_description: profile.general_description ?? '',
    artisan_names: (profile.artisan_names ?? []).join(', '),
    phone_number: profile.contact?.phone_number ?? '',
    business_email: profile.contact?.business_email ?? '',
    extra_info: effectiveExtraInfo(profile.extra_info, 'Đỗ xe', profile.parking_note),
    faq: effectiveFaq(profile.faq, profile.faq_default ?? []),
    founded_year: profile.founded_year ? String(profile.founded_year) : '',
    highlights: Array.from({ length: HIGHLIGHT_ROWS }, (_, index) => ({ title: profile.highlights?.[index]?.title ?? '', sub: profile.highlights?.[index]?.sub ?? '' })),
    operating_hours: operatingHoursToRows(hours),
  }
}

/** Rows to save: trimmed, blank titles dropped, "sub" only when typed. */
const savedHighlights = (rows: HighlightRow[]) => rows
  .map(row => ({ title: row.title.trim(), sub: row.sub.trim() }))
  .filter(row => row.title)
  .map(row => row.sub ? { title: row.title, sub: row.sub } : { title: row.title })

/** '' when fine; a row with a description but no title cannot be saved. */
export function highlightsError(rows: HighlightRow[]): string {
  return rows.some(row => !row.title.trim() && row.sub.trim()) ? 'Mỗi điểm nổi bật cần có tiêu đề.' : ''
}

/** experience_visibility of the PATCH: only the switches that changed; undefined when none did. */
export function buildVisibilityPatch(initial: Record<string, boolean>, current: Record<string, boolean>): Array<{ experience_id: string; show_on_profile: boolean }> | undefined {
  const changed = Object.keys(current).filter(id => current[id] !== initial[id]).map(id => ({ experience_id: id, show_on_profile: current[id] }))
  return changed.length ? changed : undefined
}

const splitNames = (value: string) => value.split(',').map(name => name.trim()).filter(Boolean)
const sameHours = (a: OperatingHourRow[], b: OperatingHourRow[]) =>
  a.length === b.length && a.every((row, index) =>
    row.weekday === b[index].weekday && row.local_start === b[index].local_start && row.local_end === b[index].local_end)

const TEXT_FIELDS = ['business_name', 'craft_type', 'craft_name', 'business_registration', 'location_address', 'general_description', 'phone_number', 'business_email'] as const

/** PATCH body with only the changed fields; an unchanged form gives {}. */
export function buildProviderPatch(initial: ProviderEditForm, current: ProviderEditForm): Record<string, unknown> {
  const patch: Record<string, unknown> = {}
  for (const field of TEXT_FIELDS) {
    if (current[field] !== initial[field]) patch[field] = current[field]
  }
  const extra = cleanExtraInfo(current.extra_info)
  if (JSON.stringify(extra) !== JSON.stringify(cleanExtraInfo(initial.extra_info))) patch.extra_info = extra
  // H15: only a changed block is written (also []); an untouched generated list or another field alone never carries faq, so NULL stays NULL.
  if (!sameFaq(current.faq, initial.faq)) patch.faq = cleanFaq(current.faq)
  if (current.founded_year !== initial.founded_year) patch.founded_year = current.founded_year.trim() === '' ? null : Number(current.founded_year)
  const highlights = savedHighlights(current.highlights)
  if (JSON.stringify(highlights) !== JSON.stringify(savedHighlights(initial.highlights))) patch.highlights = highlights.length ? highlights : null
  const names = splitNames(current.artisan_names)
  if (names.join('\n') !== splitNames(initial.artisan_names).join('\n')) patch.artisan_names = names
  if (!sameHours(initial.operating_hours, current.operating_hours)) {
    patch.operating_hours = current.operating_hours.map(row => ({ ...row, is_closed: false }))
  }
  return patch
}

// Design 07/12 "Giờ nhận đoàn": one row per weekday (switch + from/to). The data allows several ranges per day: the form shows
// the first one and keeps the others untouched (Khánh Linh 08/12); closing a day ("Nghỉ") removes all of its ranges.
export const DEFAULT_OPEN = { local_start: '08:00', local_end: '17:00' }
const byDayThenTime = (a: OperatingHourRow, b: OperatingHourRow) => a.weekday - b.weekday || a.local_start.localeCompare(b.local_start)

export const dayRow = (rows: readonly OperatingHourRow[], weekday: number): OperatingHourRow | undefined => rows.find(row => row.weekday === weekday)

export function setDayOpen(rows: readonly OperatingHourRow[], weekday: number, open: boolean, previous: readonly OperatingHourRow[] = []): OperatingHourRow[] {
  const has = rows.some(row => row.weekday === weekday)
  // EX-07: a day closed and opened again in the same form gets back the hours it had when the form was opened, so its
  // slots still fit; a day that was closed before opens with 08:00-17:00.
  if (open) {
    if (has) return [...rows]
    const before = previous.filter(row => row.weekday === weekday)
    return [...rows, ...(before.length ? before.map(row => ({ ...row })) : [{ weekday, ...DEFAULT_OPEN }])].sort(byDayThenTime)
  }
  return rows.filter(row => row.weekday !== weekday)
}

export function setDayTime(rows: readonly OperatingHourRow[], weekday: number, field: 'local_start' | 'local_end', value: string): OperatingHourRow[] {
  const first = rows.find(row => row.weekday === weekday)
  return rows.map(row => row === first ? { ...row, [field]: value } : row)
}

/** "Có N thay đổi chưa lưu": changed form fields plus one for each of photos, certificate and experience switches. */
export function countChanges(initial: ProviderEditForm, current: ProviderEditForm, extra: { media?: boolean; certificate?: boolean; visibility?: boolean }): number {
  return Object.keys(buildProviderPatch(initial, current)).length + [extra.media, extra.certificate, extra.visibility].filter(Boolean).length
}
