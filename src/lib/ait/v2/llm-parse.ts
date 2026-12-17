// AI matching v2 — milestone 5: the model reads only the messages the rules could not (cap 4 s). Every value it returns
// must quote words from the message; a value whose quote is not in the message is dropped, so the model can never add a
// criterion the customer did not say. On any failure the caller keeps its rule result (keep state and ask).
import { createHash } from 'node:crypto'
import { ConversationalAiService } from '@/lib/ai/llm-service'
import { AUDIENCES, type Audience } from '../intent-profile'
import type { AitConversationState } from '../conversation-state'
import type { ParsedTurn } from './parse'
import { parseTurn } from './parse'
import { fold, hasPhrase, normalize } from './normalize'
import * as L from './lexicon'
import { softFromModel, type SoftPrefs } from './soft'

export const LLM_PARSE_PROMPT_VERSION = 'v2-parse-soft-2026-12-16'

const CRAFTS = L.CRAFT_PHRASES.map(entry => entry.craft)
const PICKUPS = L.PICKUP_ALIASES.map(entry => entry.name)

const SYSTEM = `Bạn đọc tin nhắn của công ty lữ hành đang tìm tour trải nghiệm làng nghề Hà Nội và trả về JSON, không viết gì khác.
Chỉ lấy giá trị có trong tin nhắn. Mỗi giá trị phải kèm "quote": cụm từ chép nguyên văn từ tin nhắn. Không chắc thì bỏ trống.
JSON:
{"intent":"search|question|out_of_scope",
 "crafts":[{"value":"${CRAFTS.join('|')}","quote":"..."}],
 "remove_crafts":[{"value":"...","quote":"..."}],
 "group_size":{"value":0,"quote":"..."}|null,
 "budget":{"amount_vnd":0,"scope":"per_person|total","quote":"..."}|null,
 "date":{"iso":"YYYY-MM-DD","quote":"..."}|null,
 "pickup":{"value":"${PICKUPS.join('|')}","quote":"..."}|null,
 "audience":{"value":"${AUDIENCES.join('|')}","quote":"..."}|null,
 "soft":{
  "price_level":{"value":"cheap|moderate","quote":"..."}|null,
  "kinds":[{"value":"hands_on|sightseeing|combo|show","quote":"..."}],
  "avoid_kinds":[{"value":"hands_on|sightseeing|combo|show","quote":"..."}],
  "storytelling":{"value":true,"quote":"..."}|null,
  "take_home":{"value":true,"quote":"..."}|null,
  "max_minutes":{"value":90,"quote":"..."}|null,
  "photo":{"value":true,"quote":"..."}|null,
  "culture":{"value":true,"quote":"..."}|null}}
"soft" là mong muốn mềm (chỉ để xếp hạng): price_level cheap = tiết kiệm/eo hẹp, moderate = vừa phải/sương sương/không quá đắt;
kinds: hands_on = tự tay làm, sightseeing = đi tham quan xưởng, combo = tham quan + làm, show = xem biểu diễn/nghe nghệ nhân kể;
avoid_kinds: kiểu khách không muốn (vd "không cần tự làm" → hands_on; "không đứng lâu, không leo trèo" → sightseeing vì phải đi bộ nhiều);
storytelling = muốn nghe kể chuyện nghề/hiểu văn hoá; take_home = muốn có sản phẩm mang về; max_minutes: "nửa ngày" = 120, "nhẹ nhàng/ngắn" = 90;
photo = muốn chụp ảnh; culture = muốn tìm hiểu/đắm chìm văn hoá. Không có thì để null hoặc [].`

interface Quoted<T> { value?: T; quote?: unknown }

/** True when the quote is really in the message (accents and case ignored). */
export function quoted(message: string, quote: unknown): boolean {
  if (typeof quote !== 'string' || quote.trim().length < 2) return false
  return fold(message).includes(fold(quote))
}

function json(text: string): Record<string, unknown> | null {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    const value = JSON.parse(text.slice(start, end + 1))
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
  } catch {
    return null
  }
}

/** True when the quote says the craft itself (not only a village of it). */
function namesCraft(quote: unknown, craft: string): boolean {
  const phrases = L.CRAFT_PHRASES.find(entry => entry.craft === craft)?.phrases ?? []
  return typeof quote === 'string' && hasPhrase(normalize(quote), phrases)
}

/** True when the quoted place follows words that say the group goes there ("ăn trưa ở", "về kịp", "quay về"). */
function placeIsNotOrigin(message: string, quote: unknown): boolean {
  if (typeof quote !== 'string') return false
  const n = normalize(message)
  const at = n.indexOf(normalize(quote))
  if (at < 0) return false
  return hasPhrase(n.slice(Math.max(0, at - 22), at), L.NOT_ORIGIN_BEFORE)
}

/** Adds the quoted values the model found to the rule result; rules win where they already found a value. */
export function applyModelValues(p: ParsedTurn, raw: Record<string, unknown>, message: string): { parsed: ParsedTurn; accepted: number; dropped: number } {
  const next: ParsedTurn = { ...p, crafts: [...p.crafts], removeCrafts: [...p.removeCrafts], cues: { ...p.cues } }
  let accepted = 0
  let dropped = 0
  const take = <T>(item: Quoted<T> | null | undefined, ok: (value: T) => boolean): T | undefined => {
    if (!item || typeof item !== 'object' || item.value === undefined || item.value === null) return undefined
    if (!quoted(message, item.quote) || !ok(item.value)) { dropped += 1; return undefined }
    accepted += 1
    return item.value
  }
  for (const item of Array.isArray(raw.crafts) ? raw.crafts as Quoted<string>[] : []) {
    const craft = take(item, value => typeof value === 'string' && CRAFTS.includes(value))
    if (craft && !next.crafts.includes(craft)) next.crafts.push(craft)
  }
  for (const item of Array.isArray(raw.remove_crafts) ? raw.remove_crafts as Quoted<string>[] : []) {
    // Removing a craft needs the craft's own words: "không muốn đi Bát Tràng" leaves the village, not pottery.
    const craft = take(item, value => typeof value === 'string' && CRAFTS.includes(value) && namesCraft(item.quote, value))
    if (craft && !next.removeCrafts.includes(craft)) next.removeCrafts.push(craft)
  }
  if (next.groupSize === undefined) {
    const size = take(raw.group_size as Quoted<number>, value => Number.isInteger(value) && value > 0 && value <= 500)
    if (size !== undefined) next.groupSize = size
  }
  if (!next.budget && raw.budget && typeof raw.budget === 'object') {
    const budget = raw.budget as { amount_vnd?: unknown; scope?: unknown; quote?: unknown }
    const amount = take({ value: budget.amount_vnd as number, quote: budget.quote }, value => typeof value === 'number' && value >= 10_000 && value <= 100_000_000)
    if (amount !== undefined) next.budget = { amount, scope: budget.scope === 'total' ? 'total' : 'per_person' }
  }
  if (!next.date && raw.date && typeof raw.date === 'object') {
    const date = raw.date as { iso?: unknown; quote?: unknown }
    const iso = take({ value: date.iso as string, quote: date.quote }, value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value))
    if (iso) next.date = iso
  }
  if (!next.origin) {
    // Same guard as the rules: a place after "ăn trưa ở", "về kịp" is where the group goes, not where it is picked up
    // (real run 17/12, PARSE-infer-11: "về kịp ăn trưa ở phố cổ" became pickup Phố cổ).
    const pickupItem = raw.pickup as Quoted<string> | null | undefined
    const pickup = take(pickupItem, value => typeof value === 'string' && PICKUPS.includes(value) && !placeIsNotOrigin(message, pickupItem?.quote))
    if (pickup) next.origin = pickup
  }
  if (!next.audience) {
    const audience = take(raw.audience as Quoted<string>, value => typeof value === 'string' && (AUDIENCES as readonly string[]).includes(value))
    if (audience) next.audience = audience as Audience
  }
  if (raw.intent === 'question') next.cues.question = true
  if (raw.intent === 'out_of_scope' && !accepted) next.cues.outOfScope = true
  return { parsed: next, accepted, dropped }
}

/**
 * The same message with the same known state reads the same way: a usable model answer is kept for 30 minutes
 * (at most 500, in memory only, keyed by a hash so the text itself is not a key). Saves a call and its latency on
 * repeated messages, which demos and graders send often.
 */
const PARSE_CACHE_TTL_MS = 30 * 60_000
const PARSE_CACHE_MAX = 500
const parseCache = new Map<string, { at: number; value: { text: string; modelUsed: string } }>()
// Off in tests (each test fakes its own model answer) unless a test turns it on with AIT_V2_PARSE_CACHE=1; off anywhere with 0.
const cacheOn = () => process.env.AIT_V2_PARSE_CACHE === '1' || (process.env.AIT_V2_PARSE_CACHE !== '0' && process.env.NODE_ENV !== 'test')
const cacheKey = (input: string) => createHash('sha256').update(`${LLM_PARSE_PROMPT_VERSION}\n${input}`).digest('hex')
function cachedParse(key: string): { text: string; modelUsed: string } | null {
  if (!cacheOn()) return null
  const hit = parseCache.get(key)
  if (!hit) return null
  if (Date.now() - hit.at > PARSE_CACHE_TTL_MS) { parseCache.delete(key); return null }
  return { text: hit.value.text, modelUsed: `${hit.value.modelUsed} (cache)` }
}
function rememberParse(key: string, value: { text: string; modelUsed: string }) {
  if (!cacheOn() || value.modelUsed.endsWith('(cache)')) return
  if (parseCache.size >= PARSE_CACHE_MAX) parseCache.delete(parseCache.keys().next().value as string)
  parseCache.set(key, { at: Date.now(), value })
}
/** Tests only. */
export function clearParseCache() { parseCache.clear() }

/** Asks the model to read a message the rules did not understand. Null when the model is off, slow or wrong. */
export async function modelParse(
  message: string, state: AitConversationState, now: Date, capMs = 4000,
): Promise<{ parsed: ParsedTurn; accepted: number; dropped: number; model: string; soft: SoftPrefs } | null> {
  if (!ConversationalAiService.isConfigured()) return null
  const attempt = Number(process.env.AIT_V2_PARSE_MS) > 0 ? Number(process.env.AIT_V2_PARSE_MS) : capMs
  const known = {
    today: now.toISOString().slice(0, 10),
    crafts: state.crafts ?? [],
    group_size: state.group_size ?? null,
    date: state.date ?? null,
  }
  const input = JSON.stringify({ known, message })
  const key = cacheKey(input)
  let result = cachedParse(key)
  if (!result) {
    // A hard cap for the whole call: past it the turn goes on with the rule result.
    let timer: ReturnType<typeof setTimeout> | undefined
    result = await Promise.race([
      // Groq and Gemini are asked at the same time, so each may use almost the whole cap.
      ConversationalAiService.runJsonCall(SYSTEM, input, { timeout_ms: Math.round(attempt * 0.95), deadline_at: Date.now() + attempt, max_tokens: 600 }, 'parse'),
      new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), attempt) }),
    ]).finally(() => clearTimeout(timer))
    if (!result) return null
  }
  const raw = json(result.text)
  if (!raw) return null
  rememberParse(key, result)
  const values = applyModelValues(parseTurn(message, now), raw, message)
  const soft = softFromModel(raw.soft, message)
  return { ...values, accepted: values.accepted + soft.accepted, dropped: values.dropped + soft.dropped, model: result.modelUsed, soft: soft.soft }
}
