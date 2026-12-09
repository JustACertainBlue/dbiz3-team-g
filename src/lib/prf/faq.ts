// Xưởng H15 (design 09/12 09-cau-hoi-thuong-gap): "Câu hỏi thường gặp" of the workshop profile and of an experience: a list of {q, a}.
// Stored as jsonb text in provider_profiles.faq / experiences.faq.
//   NULL (never saved)  -> the public page shows the generated questions (faq-auto.ts) and the form opens filled with exactly those
//   a list              -> ONLY the owner's questions, in the array order
//   "[]"                -> the owner deleted every row: the section and its tab are hidden. Saving never writes NULL (Khánh Linh 09/12)
// The same rules run in the form (row errors) and on the server (validateFaq).

export interface FaqItem { q: string; a: string }

export const FAQ_MAX_ROWS = 10
export const FAQ_Q_MAX = 120
export const FAQ_A_MAX = 600
export const FAQ_FACT_MAX = 300

export const PROVIDER_FAQ_SUGGESTIONS = ['Có wifi không?', 'Xưởng có bán sản phẩm không?', 'Đi từ trung tâm Hà Nội mất bao lâu?', 'Có phục vụ ăn trưa không?'] as const
export const EXPERIENCE_FAQ_SUGGESTIONS = ['Hoạt động kéo dài bao lâu?', 'Có cần đặt trước bao lâu?', 'Trời mưa có diễn ra không?', 'Có hướng dẫn tiếng Anh không?'] as const

export const FAQ_TEXT = {
  missingQuestion: 'Nhập câu hỏi',
  missingAnswer: 'Nhập câu trả lời',
  duplicate: 'Câu hỏi này đã có',
  tooMany: 'Tối đa 10 câu hỏi',
} as const

export class FaqError extends Error { readonly statusCode = 400 }

/** Same question = same text without case and edge spaces. */
export const faqKey = (question: string) => question.trim().toLocaleLowerCase('vi')

const text = (value: unknown) => typeof value === 'string' ? value : ''

/** The stored list; null when the column is NULL / blank / not a list (the generated questions then apply). Items without a question or answer are dropped. */
export function parseFaq(value: unknown): FaqItem[] | null {
  let data: unknown = value
  if (typeof value === 'string') {
    if (!value.trim()) return null
    try { data = JSON.parse(value) } catch { return null }
  }
  if (!Array.isArray(data)) return null
  return data.flatMap(item => {
    if (!item || typeof item !== 'object') return []
    const q = text((item as Record<string, unknown>).q).trim(), a = text((item as Record<string, unknown>).a).trim()
    return q && a ? [{ q, a }] : []
  })
}

/** What the public page shows: the owner's list, or (only while the column is NULL) the generated questions. */
export const effectiveFaq = (stored: unknown, generated: readonly FaqItem[]): FaqItem[] => parseFaq(stored) ?? [...generated]

/** Rows as they are saved: trimmed, a row empty in both boxes dropped. */
export const cleanFaq = (rows: readonly FaqItem[]): FaqItem[] =>
  rows.map(row => ({ q: row.q.trim(), a: row.a.trim() })).filter(row => row.q || row.a)

/** Two lists are the same when their cleaned forms are equal (blank rows and edge spaces do not count). */
export const sameFaq = (a: readonly FaqItem[], b: readonly FaqItem[]) => JSON.stringify(cleanFaq(a)) === JSON.stringify(cleanFaq(b))

export interface FaqRowError { q?: string; a?: string }

/** One entry per row of the form. A row empty in both boxes has no error (it is dropped on save); the later of two equal questions is the duplicate. */
export function faqRowErrors(rows: readonly FaqItem[]): FaqRowError[] {
  const seen = new Set<string>()
  return rows.map(row => {
    const q = row.q.trim(), a = row.a.trim()
    if (!q && !a) return {}
    if (!q) return { q: FAQ_TEXT.missingQuestion }
    if (!a) return { a: FAQ_TEXT.missingAnswer }
    const key = faqKey(q)
    if (seen.has(key)) return { q: FAQ_TEXT.duplicate }
    seen.add(key)
    return {}
  })
}

/** First message of a list that cannot be saved; '' when it can. */
export const faqError = (rows: readonly FaqItem[]): string => {
  for (const error of faqRowErrors(rows)) if (error.q || error.a) return error.q ?? error.a ?? ''
  return ''
}

/** Server side: the cleaned list, or a 400 with the wording of the form. */
export function validateFaq(input: unknown): FaqItem[] {
  if (!Array.isArray(input)) throw new FaqError('Câu hỏi thường gặp phải là một danh sách')
  if (input.length > FAQ_MAX_ROWS) throw new FaqError(FAQ_TEXT.tooMany)
  const rows = input.map(item => {
    if (!item || typeof item !== 'object' || typeof (item as Record<string, unknown>).q !== 'string' || typeof (item as Record<string, unknown>).a !== 'string')
      throw new FaqError('Mỗi mục cần có câu hỏi và câu trả lời')
    return { q: (item as FaqItem).q, a: (item as FaqItem).a }
  })
  for (const row of rows) {
    if (row.q.trim().length > FAQ_Q_MAX) throw new FaqError(`Câu hỏi tối đa ${FAQ_Q_MAX} ký tự`)
    if (row.a.trim().length > FAQ_A_MAX) throw new FaqError(`Câu trả lời tối đa ${FAQ_A_MAX} ký tự`)
  }
  const message = faqError(rows)
  if (message) throw new FaqError(message)
  return cleanFaq(rows)
}

/** For the AI: quoted "Hỏi: … | Đáp: …" lines, one line each, 300 characters at most. Never joined into a sentence. */
export const faqFacts = (items: readonly FaqItem[]): string[] =>
  items.map(item => `Hỏi: ${item.q} | Đáp: ${item.a}`.replace(/\s+/g, ' ').trim().slice(0, FAQ_FACT_MAX))
