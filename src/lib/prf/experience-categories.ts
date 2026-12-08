// Xưởng H4: an Experience has one or more activity types (the five stored values) and an optional free-text "Khác".
// ONE place reads and writes them: rows reach the app as strings (JSON text from a PostgreSQL text[] through legacyRow, a PostgreSQL
// array literal in the JSON fixture runtime), so every reader goes through readCategories() and every writer through categoriesLiteral().
export const EXPERIENCE_CATEGORIES = ['Workshop/Hands-on', 'Sightseeing', 'Culinary/Tasting', 'Cultural Show', 'Combo'] as const
export type ExperienceCategory = typeof EXPERIENCE_CATEGORIES[number]
export const CATEGORY_OTHER_MAX = 60

export const INVALID_CATEGORY_MESSAGE = `Invalid category: use one of ${EXPERIENCE_CATEGORIES.join(', ')}`
export const NO_CATEGORY_MESSAGE = 'Choose at least one activity type'
export const DUPLICATE_CATEGORY_MESSAGE = 'An activity type is listed twice'
export const BLANK_OTHER_MESSAGE = 'The other activity type is empty'
export const LONG_OTHER_MESSAGE = `The other activity type is at most ${CATEGORY_OTHER_MAX} characters`

const known = new Set<string>(EXPERIENCE_CATEGORIES)

/** Parse a stored value: an array, JSON text '["a","b"]' or a PostgreSQL literal '{a,"b c"}'. Never throws; unknown input gives []. */
export function parseCategoryList(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string')
  if (typeof value !== 'string') return []
  const text = value.trim()
  if (text.startsWith('[')) {
    try { const parsed = JSON.parse(text); return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [] } catch { return [] }
  }
  if (text.startsWith('{') && text.endsWith('}')) {
    const inner = text.slice(1, -1)
    if (!inner) return []
    return [...inner.matchAll(/"((?:[^"\\]|\\.)*)"|([^,]+)/g)].map(match => (match[1] ?? match[2]).replace(/\\(.)/g, '$1').trim()).filter(Boolean)
  }
  return text ? [text] : []
}

/** The activity types of a stored row: `categories` when it holds known values, else the old single `category`. */
export function readCategories(row: { categories?: unknown; category?: unknown }): string[] {
  const list = [...new Set(parseCategoryList(row.categories).filter(item => known.has(item)))]
  if (list.length) return list
  return typeof row.category === 'string' && row.category ? [row.category] : []
}

/** The text typed in "Khác", or '' (stored NULL reads as ''). */
export function readCategoryOther(row: { category_other?: unknown }): string {
  return typeof row.category_other === 'string' ? row.category_other.trim() : ''
}

/** PostgreSQL array literal for a text[] column; the JSON runtime keeps the same text. */
export function categoriesLiteral(list: readonly string[]): string {
  return `{${list.map(item => `"${item.replace(/(["\\])/g, '\\$1')}"`).join(',')}}`
}

/** Single-line text: line breaks and runs of spaces become one space. */
export function singleLine(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim()
}

export interface CategoryInput { categories?: unknown; category?: unknown; category_other?: unknown }
export type CategoryResult = { ok: true; categories?: string[]; category_other?: string } | { ok: false; message: string }

/**
 * Validate what a client sent. `categories` wins over the legacy single `category`. `category_other`: undefined = untouched,
 * null = none, '' or blanks = refused (the "Khác" chip is on but nothing was typed), longer than 60 = refused.
 * `required` is true on create: at least one type must be present.
 */
export function checkCategoryInput(input: CategoryInput, required: boolean): CategoryResult {
  const result: { ok: true; categories?: string[]; category_other?: string } = { ok: true }
  const supplied = input.categories !== undefined ? input.categories : input.category !== undefined ? [input.category] : undefined
  if (supplied === undefined) { if (required) return { ok: false, message: NO_CATEGORY_MESSAGE } }
  else {
    if (!Array.isArray(supplied)) return { ok: false, message: INVALID_CATEGORY_MESSAGE }
    if (supplied.length === 0) return { ok: false, message: NO_CATEGORY_MESSAGE }
    if (supplied.some(item => typeof item !== 'string' || !known.has(item))) return { ok: false, message: INVALID_CATEGORY_MESSAGE }
    if (new Set(supplied).size !== supplied.length) return { ok: false, message: DUPLICATE_CATEGORY_MESSAGE }
    result.categories = supplied as string[]
  }
  const other = input.category_other
  if (other === null) result.category_other = ''
  else if (other !== undefined) {
    if (typeof other !== 'string') return { ok: false, message: BLANK_OTHER_MESSAGE }
    const text = singleLine(other)
    if (!text) return { ok: false, message: BLANK_OTHER_MESSAGE }
    if (text.length > CATEGORY_OTHER_MAX) return { ok: false, message: LONG_OTHER_MESSAGE }
    result.category_other = text
  }
  return result
}

/** True when two stored rows share at least one activity type (Explore "same type", AI Matching fit). */
export function sharesCategory(a: readonly string[], b: readonly string[]): boolean {
  return a.some(item => b.includes(item))
}
