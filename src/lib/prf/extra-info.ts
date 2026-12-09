// Xưởng H11 (design 08/12): "Thông tin thêm" of the workshop profile and of an experience: a list of {label, value}.
// Stored as jsonb in provider_profiles.extra_info / experiences.extra_info. NULL = never edited, so the old column (parking_note,
// child_policy) still shows; "[]" = the owner removed every row, so nothing shows (Khánh Linh 09/12, Q2).
// The same rules run in the form (row errors) and on the server (validateExtraInfo).

export interface ExtraInfoItem { label: string; value: string }

export const EXTRA_INFO_MAX_ROWS = 10
export const EXTRA_INFO_LABEL_MAX = 40
export const EXTRA_INFO_VALUE_MAX = 300

export const PROVIDER_EXTRA_SUGGESTIONS = ['Đỗ xe', 'Nhà vệ sinh', 'Wifi', 'Chỗ ngồi chờ', 'Đường đi'] as const
export const EXPERIENCE_EXTRA_SUGGESTIONS = ['Trẻ em', 'Trang phục', 'Thời tiết', 'Ăn uống', 'Sức khoẻ'] as const

export const EXTRA_INFO_TEXT = {
  missingLabel: 'Nhập tên mục',
  missingValue: 'Nhập nội dung',
  duplicate: 'Tên mục này đã có',
  tooMany: 'Tối đa 10 mục',
} as const

export class ExtraInfoError extends Error { readonly statusCode = 400 }

/** Same name = same text without case and edge spaces. */
export const labelKey = (label: string) => label.trim().toLocaleLowerCase('vi')

const text = (value: unknown) => typeof value === 'string' ? value : ''

/** The stored list; null when the column is NULL / blank / not a list (the old column then applies). Items without a name or content are dropped. */
export function parseExtraInfo(value: unknown): ExtraInfoItem[] | null {
  let data: unknown = value
  if (typeof value === 'string') {
    if (!value.trim()) return null
    try { data = JSON.parse(value) } catch { return null }
  }
  if (!Array.isArray(data)) return null
  return data.flatMap(item => {
    if (!item || typeof item !== 'object') return []
    const label = text((item as Record<string, unknown>).label).trim(), val = text((item as Record<string, unknown>).value).trim()
    return label && val ? [{ label, value: val }] : []
  })
}

/** What the owner and the public see: the list, or (only while it is NULL) the old text as one row. */
export function effectiveExtraInfo(extra: unknown, legacyLabel: string, legacyValue: unknown): ExtraInfoItem[] {
  const list = parseExtraInfo(extra)
  if (list) return list
  const old = text(legacyValue).trim()
  return old ? [{ label: legacyLabel, value: old }] : []
}

/** Rows of a stored workshop / experience: the list, or only while it is NULL the old Đỗ xe / Trẻ em text. */
export const providerExtraInfo = (row: { extra_info?: unknown; parking_note?: unknown }) => effectiveExtraInfo(row.extra_info, 'Đỗ xe', row.parking_note)
export const experienceExtraInfo = (row: { extra_info?: unknown; child_policy?: unknown }) => effectiveExtraInfo(row.extra_info, 'Trẻ em', row.child_policy)
/** The value of the item with this name (case and edge spaces ignored), '' when there is none. */
export const extraInfoValue = (items: readonly ExtraInfoItem[], label: string) => items.find(item => labelKey(item.label) === labelKey(label))?.value ?? ''

/** Rows as they are saved: trimmed, a row empty in both boxes dropped. */
export const cleanExtraInfo = (rows: readonly ExtraInfoItem[]): ExtraInfoItem[] =>
  rows.map(row => ({ label: row.label.trim(), value: row.value.trim() })).filter(row => row.label || row.value)

export interface ExtraInfoRowError { label?: string; value?: string }

/** One entry per row of the form. A row empty in both boxes has no error (it is dropped on save); the later of two equal names is the duplicate. */
export function extraInfoRowErrors(rows: readonly ExtraInfoItem[]): ExtraInfoRowError[] {
  const seen = new Set<string>()
  return rows.map(row => {
    const label = row.label.trim(), value = row.value.trim()
    if (!label && !value) return {}
    if (!label) return { label: EXTRA_INFO_TEXT.missingLabel }
    if (!value) return { value: EXTRA_INFO_TEXT.missingValue }
    const key = labelKey(label)
    if (seen.has(key)) return { label: EXTRA_INFO_TEXT.duplicate }
    seen.add(key)
    return {}
  })
}

/** First message of a list that cannot be saved; '' when it can. */
export const extraInfoError = (rows: readonly ExtraInfoItem[]): string => {
  for (const error of extraInfoRowErrors(rows)) if (error.label || error.value) return error.label ?? error.value ?? ''
  return ''
}

/** Server side: the cleaned list, or a 400 with the wording of the form. */
export function validateExtraInfo(input: unknown): ExtraInfoItem[] {
  if (!Array.isArray(input)) throw new ExtraInfoError('Thông tin thêm phải là một danh sách')
  if (input.length > EXTRA_INFO_MAX_ROWS) throw new ExtraInfoError(EXTRA_INFO_TEXT.tooMany)
  const rows = input.map(item => {
    if (!item || typeof item !== 'object' || typeof (item as Record<string, unknown>).label !== 'string' || typeof (item as Record<string, unknown>).value !== 'string')
      throw new ExtraInfoError('Mỗi mục cần có tên và nội dung')
    return { label: (item as ExtraInfoItem).label, value: (item as ExtraInfoItem).value }
  })
  for (const row of rows) {
    if (row.label.trim().length > EXTRA_INFO_LABEL_MAX) throw new ExtraInfoError(`Tên mục tối đa ${EXTRA_INFO_LABEL_MAX} ký tự`)
    if (row.value.trim().length > EXTRA_INFO_VALUE_MAX) throw new ExtraInfoError(`Nội dung tối đa ${EXTRA_INFO_VALUE_MAX} ký tự`)
  }
  const message = extraInfoError(rows)
  if (message) throw new ExtraInfoError(message)
  return cleanExtraInfo(rows)
}

/** For the AI: quoted "tên: nội dung" lines on one line each, 300 characters at most. Never joined into a sentence. */
export const extraInfoFacts = (items: readonly ExtraInfoItem[]): string[] =>
  items.map(item => `${item.label}: ${item.value}`.replace(/\s+/g, ' ').trim().slice(0, EXTRA_INFO_VALUE_MAX))
