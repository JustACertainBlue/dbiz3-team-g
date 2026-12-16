// AI matching v2 — milestone 5: the model reads only the messages the rules could not (cap 4 s). Every value it returns
// must quote words from the message; a value whose quote is not in the message is dropped, so the model can never add a
// criterion the customer did not say. On any failure the caller keeps its rule result (keep state and ask).
import { ConversationalAiService } from '@/lib/ai/llm-service'
import { AUDIENCES, type Audience } from '../intent-profile'
import type { AitConversationState } from '../conversation-state'
import type { ParsedTurn } from './parse'
import { parseTurn } from './parse'
import { fold } from './normalize'
import * as L from './lexicon'

export const LLM_PARSE_PROMPT_VERSION = 'v2-parse-2026-12-16'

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
 "audience":{"value":"${AUDIENCES.join('|')}","quote":"..."}|null}`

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
    const craft = take(item, value => typeof value === 'string' && CRAFTS.includes(value))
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
    const pickup = take(raw.pickup as Quoted<string>, value => typeof value === 'string' && PICKUPS.includes(value))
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

/** Asks the model to read a message the rules did not understand. Null when the model is off, slow or wrong. */
export async function modelParse(message: string, state: AitConversationState, now: Date): Promise<{ parsed: ParsedTurn; accepted: number; dropped: number; model: string } | null> {
  if (!ConversationalAiService.isConfigured()) return null
  const attempt = Number(process.env.AIT_V2_PARSE_MS) > 0 ? Number(process.env.AIT_V2_PARSE_MS) : 4000
  const known = {
    today: now.toISOString().slice(0, 10),
    crafts: state.crafts ?? [],
    group_size: state.group_size ?? null,
    date: state.date ?? null,
  }
  const result = await ConversationalAiService.runJsonCall(SYSTEM, JSON.stringify({ known, message }), { timeout_ms: attempt, deadline_at: Date.now() + attempt, max_tokens: 400 })
  if (!result) return null
  const raw = json(result.text)
  if (!raw) return null
  return { ...applyModelValues(parseTurn(message, now), raw, message), model: result.modelUsed }
}
