// AI matching v2 — step 4 (jade 16/12, "Flash hiểu ý, Hydrogen viết"): soft ideas from vague messages.
// A soft idea only re-orders the cards, it never hides a workshop. Only an excluded craft and the capacity stay hard.
// Every idea the model reads must quote words from the message; the few common phrases below are the fallback when no
// model answers. Pure: no I/O.
import { fold, hasPhrase, normalize } from './normalize'
import type { ParsedTurn } from './parse'

export const SOFT_KINDS = ['hands_on', 'sightseeing', 'combo', 'show'] as const
export type SoftKind = typeof SOFT_KINDS[number]
export const SOFT_CATEGORY: Record<SoftKind, string> = {
  hands_on: 'Workshop/Hands-on',
  sightseeing: 'Sightseeing',
  combo: 'Combo',
  show: 'Cultural Show',
}

export interface SoftPrefs {
  /** cheap ("tiết kiệm", "eo hẹp"), moderate ("sương sương", "đừng đắt quá"). */
  price_level?: 'cheap' | 'moderate'
  kinds?: SoftKind[]
  /** Kinds the words rule out ("không cần tự làm", "không đứng lâu"): ranked last, never hidden. */
  avoid_kinds?: SoftKind[]
  storytelling?: boolean
  take_home?: boolean
  /** "nửa ngày" → 120, "nhẹ nhàng"/"ngắn" → 90. */
  max_minutes?: number
  photo?: boolean
  culture?: boolean
  /** The words each idea came from (shown to the writer, never logged). */
  quotes: string[]
}

/** Step 4 Q1 defaults (jade 16/12): cheap ≤150k, moderate ≤250k. Adjusted by the agency's own usual budget. */
export const PRICE_CAPS = { cheap: 150_000, moderate: 250_000 }

export function hasSoft(soft: SoftPrefs | undefined): soft is SoftPrefs {
  return Boolean(soft && (soft.price_level || soft.kinds?.length || soft.avoid_kinds?.length || soft.storytelling || soft.take_home
    || soft.max_minutes || soft.photo || soft.culture))
}

/** Price caps for this agency: its usual budget (from earlier searches) becomes "moderate", and "cheap" stays below it. */
export function priceCaps(usualBudget?: number, cheapBudget?: number): { cheap: number; moderate: number } {
  const usable = (value?: number): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 80_000 && value <= 2_000_000
  const caps = usable(usualBudget)
    ? { moderate: Math.round(usualBudget), cheap: Math.min(PRICE_CAPS.cheap, Math.round(usualBudget * 0.7)) }
    : { ...PRICE_CAPS }
  // TC-UI-44: what this agency accepted before when it asked for "rẻ" (learning loop) is its own "rẻ".
  if (usable(cheapBudget)) return { cheap: Math.round(cheapBudget), moderate: Math.max(caps.moderate, Math.round(cheapBudget)) }
  return caps
}

// Fallback phrases (folded) for when no model answers. The model reads everything else.
const CHEAP = ['tiet kiem', 'eo hep', 'gia re', 're re', 'it tien', 'binh dan', 'khong co nhieu tien', 'khong giau', 're di', 're thoi', 're mot chut', 're 1 chut', 'cho re']
const MODERATE = ['suong suong', 'dung dat qua', 'khong qua dat', 'vua phai', 'vua tui tien', 'khong dat lam', 'khong qua giau', 'chi phi vua']
const HANDS_ON = ['tu tay', 'tu lam', 'thuc hanh', 'lam chung', 'hoc lam', 'trai nghiem tu tay']
const WATCH_ONLY = ['khong can tu lam', 'chi xem', 'chi muon xem', 'xem thoi', 'ngoi xem']
const SEATED = ['khong dung lau', 'khong leo treo', 'ngoi mot cho', 'it di lai', 'di lai kho', 'di lai hoi kho', 'ngoi la chinh', 'chu yeu ngoi', 'khong di nhieu', 'khong muon di nhieu']
const STORY = ['ke chuyen', 'nghe ke', 'cau chuyen', 'lich su nghe', 'nghe nhan that']
const TAKE_HOME = ['mang ve', 'ky niem', 'qua luu niem', 'do luu niem']
const HALF_DAY = ['nua ngay', 'buoi sang thoi', 'buoi chieu thoi', 've som']
const SHORT = ['nhe nhang', 'ngan thoi', 'nhanh gon', 'it thoi gian']
const PHOTO = ['chup anh', 'song ao', 'check in', 'quay phim', 'dep dep']
const CULTURE = ['van hoa', 'dam chim', 'ban dia', 'truyen thong']
/** Words that say what the customer wishes for: the message goes to the model even when it is short. */
const DESIRE = ['thich', 'muon', 'phu hop', 'tim hieu', 'can hoat dong']
/** Wishes that are soft by themselves: the model reads them even when the rules found criteria. */
const SOFT_WISH = ['dam chim', 'nhe nhang', 'doc la', 'hay hay', 'vui vui', 'dep dep', 'suong suong', 'ke chuyen', 'mang ve', 'chup anh', 'khong khi']
/** "cho t xem mấy cái hay hay": a request to see something without any criterion. */
const BROWSE = ['cho t xem', 'cho toi xem', 'cho minh xem', 'cho em xem', 'goi y cho', 'goi y giup', 'co gi hay', 'cai gi hay', 'hay hay', 'hoat dong nao', 'co gi vui', 'vui vui', 'doc la']

function said(n: string, phrases: string[]): string | undefined {
  return phrases.find(phrase => hasPhrase(n, [phrase]))
}

/** Soft ideas from the common phrases above. */
export function softFromRules(text: string): SoftPrefs {
  const n = normalize(text)
  const soft: SoftPrefs = { quotes: [] }
  const note = (phrase: string | undefined) => { if (phrase) soft.quotes.push(phrase); return Boolean(phrase) }
  if (note(said(n, CHEAP))) soft.price_level = 'cheap'
  else if (note(said(n, MODERATE))) soft.price_level = 'moderate'
  const watchOnly = note(said(n, WATCH_ONLY))
  const seated = note(said(n, SEATED))
  if (watchOnly) { soft.kinds = ['show', 'sightseeing']; soft.avoid_kinds = ['hands_on'] }
  else if (seated) { soft.kinds = ['hands_on', 'show']; soft.avoid_kinds = ['sightseeing'] }
  else if (note(said(n, HANDS_ON))) soft.kinds = ['hands_on']
  if (note(said(n, STORY))) soft.storytelling = true
  if (note(said(n, TAKE_HOME))) { soft.take_home = true; if (!soft.kinds) soft.kinds = ['hands_on'] }
  if (note(said(n, HALF_DAY))) soft.max_minutes = 120
  else if (seated || note(said(n, SHORT))) soft.max_minutes = 90
  if (note(said(n, PHOTO))) { soft.photo = true; if (!soft.kinds) soft.kinds = ['sightseeing', 'combo'] }
  if (note(said(n, CULTURE))) { soft.culture = true; soft.storytelling = true; if (!soft.kinds) soft.kinds = ['combo', 'show', 'hands_on'] }
  return soft
}

export function isBrowse(text: string): boolean {
  return Boolean(said(normalize(text), BROWSE))
}

/** Criteria the rules read from one message (crafts, villages, group, budget, date, pickup, audience). */
function ruleCriteria(p: ParsedTurn): number {
  return [p.crafts.length > 0, p.villages.length > 0, p.groupSize !== undefined, Boolean(p.budget), Boolean(p.date), Boolean(p.origin), Boolean(p.audience)]
    .filter(Boolean).length
}

/** Step 4: the model reads the message when it is long and the rules read little, or when it says what the customer wishes for. */
export function wantsModel(text: string, p: ParsedTurn): boolean {
  const words = text.trim().split(/\s+/).filter(Boolean).length
  const criteria = ruleCriteria(p)
  if (words >= 12 && criteria < 2) return true
  if (words < 4) return false
  const n = normalize(text)
  // "muốn", "thích" alone are everyday words ("mình muốn làm gốm cho 10 khách"): only when the rules read little.
  return Boolean(said(n, SOFT_WISH)) || (criteria < 2 && Boolean(said(n, DESIRE)))
}

interface QuotedIdea { value?: unknown; quote?: unknown }

/** Soft ideas from the model; an idea whose quote is not in the message is dropped. */
export function softFromModel(raw: unknown, message: string): { soft: SoftPrefs; accepted: number; dropped: number } {
  const soft: SoftPrefs = { quotes: [] }
  let accepted = 0
  let dropped = 0
  if (!raw || typeof raw !== 'object') return { soft, accepted, dropped }
  const r = raw as Record<string, unknown>
  const folded = fold(message)
  const ok = (item: unknown): item is QuotedIdea => {
    if (!item || typeof item !== 'object') return false
    const quote = (item as QuotedIdea).quote
    if (typeof quote !== 'string' || quote.trim().length < 2 || !folded.includes(fold(quote))) { dropped += 1; return false }
    accepted += 1
    soft.quotes.push(quote.trim())
    return true
  }
  const price = r.price_level as QuotedIdea | undefined
  if (price && (price.value === 'cheap' || price.value === 'moderate') && ok(price)) soft.price_level = price.value
  const kinds = (list: unknown) => (Array.isArray(list) ? list : []).flatMap(item => {
    const value = (item as QuotedIdea)?.value
    return typeof value === 'string' && (SOFT_KINDS as readonly string[]).includes(value) && ok(item) ? [value as SoftKind] : []
  })
  const wanted = kinds(r.kinds)
  const avoided = kinds(r.avoid_kinds).filter(kind => !wanted.includes(kind))
  if (wanted.length) soft.kinds = [...new Set(wanted)]
  if (avoided.length) soft.avoid_kinds = [...new Set(avoided)]
  for (const flag of ['storytelling', 'take_home', 'photo', 'culture'] as const) {
    const item = r[flag] as QuotedIdea | undefined
    if (item && item.value === true && ok(item)) soft[flag] = true
  }
  const minutes = r.max_minutes as QuotedIdea | undefined
  if (minutes && typeof minutes.value === 'number' && minutes.value >= 30 && minutes.value <= 480 && ok(minutes)) soft.max_minutes = Math.round(minutes.value)
  return { soft, accepted, dropped }
}

/** A saved value read back: only known fields of the right type. */
export function cleanSoft(raw: unknown): SoftPrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const kinds = (list: unknown) => [...new Set((Array.isArray(list) ? list : []).filter((kind): kind is SoftKind => typeof kind === 'string' && (SOFT_KINDS as readonly string[]).includes(kind)))]
  const out: SoftPrefs = { quotes: (Array.isArray(r.quotes) ? r.quotes : []).filter((q): q is string => typeof q === 'string').slice(0, 12) }
  if (r.price_level === 'cheap' || r.price_level === 'moderate') out.price_level = r.price_level
  if (kinds(r.kinds).length) out.kinds = kinds(r.kinds)
  if (kinds(r.avoid_kinds).length) out.avoid_kinds = kinds(r.avoid_kinds)
  for (const flag of ['storytelling', 'take_home', 'photo', 'culture'] as const) if (r[flag] === true) out[flag] = true
  if (typeof r.max_minutes === 'number' && r.max_minutes >= 30 && r.max_minutes <= 480) out.max_minutes = Math.round(r.max_minutes)
  return out
}

/** Rules and model ideas together; the model wins where both read the same idea. */
export function combineSoft(...parts: Array<SoftPrefs | undefined>): SoftPrefs {
  const out: SoftPrefs = { quotes: [] }
  for (const part of parts) {
    if (!part) continue
    if (part.price_level) out.price_level = part.price_level
    if (part.kinds?.length) out.kinds = [...part.kinds]
    if (part.avoid_kinds?.length) out.avoid_kinds = [...part.avoid_kinds]
    for (const flag of ['storytelling', 'take_home', 'photo', 'culture'] as const) if (part[flag]) out[flag] = true
    if (part.max_minutes) out.max_minutes = part.max_minutes
    out.quotes.push(...part.quotes)
  }
  if (out.kinds && out.avoid_kinds) out.avoid_kinds = out.avoid_kinds.filter(kind => !out.kinds!.includes(kind))
  if (!out.avoid_kinds?.length) delete out.avoid_kinds
  out.quotes = [...new Set(out.quotes)].slice(0, 12)
  return out
}

/** The soft part of the search profile (ranking_preferences.soft). */
export interface SoftRanking {
  max_price?: number
  categories?: string[]
  avoid_categories?: string[]
  storytelling?: boolean
  take_home?: boolean
  max_minutes?: number
  /** No craft was named: the first three cards come from three different crafts. */
  diverse_crafts?: boolean
  /** "tiết kiệm", "eo hẹp": among equally good workshops the cheaper goes first. */
  cheap_first?: boolean
}

export function softRanking(soft: SoftPrefs | undefined, caps: { cheap: number; moderate: number }, diverse: boolean): SoftRanking | undefined {
  const out: SoftRanking = {}
  if (soft?.price_level) out.max_price = caps[soft.price_level]
  if (soft?.price_level === 'cheap') out.cheap_first = true
  if (soft?.kinds?.length) out.categories = soft.kinds.map(kind => SOFT_CATEGORY[kind])
  if (soft?.avoid_kinds?.length) out.avoid_categories = soft.avoid_kinds.map(kind => SOFT_CATEGORY[kind])
  if (soft?.storytelling) out.storytelling = true
  if (soft?.take_home) out.take_home = true
  if (soft?.max_minutes) out.max_minutes = soft.max_minutes
  if (diverse) out.diverse_crafts = true
  return Object.keys(out).length ? out : undefined
}

const STORY_TEXT = /kể|tích trò|hỏi nghệ nhân|nghệ nhân giới thiệu|nghe giới thiệu|người (?:dẫn|hướng dẫn) giới thiệu|nghe nghệ nhân/iu
const TAKE_HOME_TEXT = /mang về|giữ lại|làm kỷ niệm|sản phẩm của mình/iu

/** How many soft ideas a workshop meets (an avoided kind counts against it). */
export function softScore(candidate: Record<string, any>, soft: SoftRanking): number {
  let score = 0
  const category = String(candidate.category ?? candidate.experience_type ?? '')
  const text = `${candidate.description ?? ''} ${candidate.name ?? candidate.experience_name ?? ''}`
  const price = Number(candidate.effective_price_per_person ?? candidate.price_per_person)
  const minutes = Number(candidate.duration_minutes)
  if (soft.max_price !== undefined && Number.isFinite(price) && price <= soft.max_price) score += 2
  if (soft.categories?.includes(category)) score += 3
  if (soft.avoid_categories?.includes(category)) score -= 3
  if (soft.storytelling && STORY_TEXT.test(text)) score += 1
  if (soft.take_home && (TAKE_HOME_TEXT.test(text) || category === 'Workshop/Hands-on' || category === 'Combo')) score += 1
  if (soft.max_minutes !== undefined && Number.isFinite(minutes) && minutes <= soft.max_minutes) score += 1
  return score
}
