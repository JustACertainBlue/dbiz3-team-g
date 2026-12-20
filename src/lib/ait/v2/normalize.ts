// AI matching v2 — step 2 dictionary (jade 16/12): fold Vietnamese text so rules read accented, unaccented,
// abbreviated and mistyped input alike. Pure, no I/O.

/** Lower case, no diacritics, đ → d, punctuation kept as spaces, single spaces. */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/<[^>]*>/g, ' ')
    .replace(/[“”"'`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// Whole-word shorthand → the folded word the rules look for (step 2 dictionary, jade 16/12).
const SHORTHAND: Array<[RegExp, string]> = [
  [/\b(\d+)\s*ng\b/g, '$1 nguoi'],
  [/\bng\b/g, 'nguoi'],
  [/\bhs\b/g, 'hoc sinh'],
  [/\bsv\b/g, 'sinh vien'],
  [/\bmk\b/g, 'minh'],
  [/(?<!\d\s?)\b(?:ko|kh|k|hong|hok)\b/g, 'khong'],
  [/\b(?:dc|dk)\b/g, 'duoc'],
  [/\b(?:uk|um|oke|okay|okie)\b/g, 'ok'],
  [/\bcn\b/g, 'chu nhat'],
  [/\bt\s?([2-7])\b/g, 'thu $1'],
  [/\bthu hai\b/g, 'thu 2'], [/\bthu ba\b/g, 'thu 3'], [/\bthu tu\b/g, 'thu 4'],
  [/\bthu nam\b/g, 'thu 5'], [/\bthu sau\b/g, 'thu 6'], [/\bthu bay\b/g, 'thu 7'],
  [/\bcap 1\b/g, 'tieu hoc'], [/\bcap 2\b/g, 'thcs'], [/\bcap 3\b/g, 'thpt'],
]

/** Folded text with shorthand expanded. "tim cho 20 hs lam gom t7" → "tim cho 20 hoc sinh lam gom thu 7". */
export function normalize(text: string): string {
  let out = fold(text)
  for (const [pattern, replacement] of SHORTHAND) out = out.replace(pattern, replacement)
  return out.replace(/\s+/g, ' ').trim()
}

/** True when any of the folded phrases occurs as whole words in the normalized text. */
export function hasPhrase(normalized: string, phrases: readonly string[]): boolean {
  return phrases.some(phrase => new RegExp(`(?:^|[^a-z0-9])${escape(fold(phrase))}(?![a-z0-9])`).test(normalized))
}

/** Index of the last whole-word occurrence of any phrase, or -1. */
export function lastIndexOfPhrase(normalized: string, phrases: readonly string[]): number {
  let best = -1
  for (const phrase of phrases) {
    const re = new RegExp(`(?:^|[^a-z0-9])(${escape(fold(phrase))})(?![a-z0-9])`, 'g')
    for (const m of normalized.matchAll(re)) best = Math.max(best, (m.index ?? 0) + m[0].length - m[1].length)
  }
  return best
}

export function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
