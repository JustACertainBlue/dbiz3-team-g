// Learning loop (jade 16/12): what an agency asks for in the AI matching chat feeds its preference profile, which the explore
// page ranks with. Only keys and numbers are kept, never the chat text or anything personal.
//
// Kept in agency_preference_profiles.matching_context.chat_learning: the last CHAT_SESSIONS_KEPT chat sessions that showed
// results, each with the keys it asked for and its budget per guest. From them:
// - chat weights: +CHAT_WEIGHT_STEP per session that asked for a key (a session counts once however often it repeats),
//   halved every 30 days (time-decay.ts, BR-013), at most 1;
// - the usual budget: the median budget of the last BUDGET_SESSIONS sessions, written to
//   tour_preference_profile.hard_constraints.max_budget_per_person, which the chat's priceCaps() reads (v2 step 4 Q1);
// - the "cheap" budget: the same median over sessions that asked for cheap ("rẻ") and named a budget, written to
//   hard_constraints.cheap_budget_per_person (TC-UI-44: "rẻ → 200k cũng được" makes 200k this agency's "rẻ").
// preference_weights (what explore ranks with) gets the change since the last write (matching_context.chat_applied);
// explore adds the chat weights to its baseline when it recalculates, so a later explore event does not wipe them.
// The chat sessions are internal signals: publicPreferenceProfile() never shows them to the agency (BR-015).
import { demoRepository } from '../db/application-store'
import { normalizeCraftPreference } from '../matching/craft-taxonomy'
import { SOFT_CATEGORY, type SoftKind } from '../ait/v2/soft'
import { calculateDecayWeight } from '../decay/time-decay'

// 0.2 = a strong explore signal (request a quote): saying "thích gốm" to the AI is as clear as asking a workshop for a price.
export const CHAT_WEIGHT_STEP = 0.2
export const CHAT_SESSIONS_KEPT = 20
export const BUDGET_SESSIONS = 5

export interface ChatSessionEntry { session_id: string; keys: string[]; budget?: number; cheap_budget?: number; at: string }
export interface ChatLearning { sessions: ChatSessionEntry[] }

/** The parts of the chat state the loop reads (AitConversationState has them). */
export interface ChatStateLike {
  crafts?: string[]
  craft?: string
  budget_per_person?: number
  soft_prefs?: { kinds?: string[]; price_level?: string }
  ranking_preferences?: { cheapest?: boolean }
}

const wantsCheap = (state: ChatStateLike) => state.soft_prefs?.price_level === 'cheap' || state.ranking_preferences?.cheapest === true

/** Explore keys the state asks for: `craft:<preference>` and `category:<activity type>`. */
export function chatKeys(state: ChatStateLike): string[] {
  const keys = new Set<string>()
  for (const craft of state.crafts?.length ? state.crafts : state.craft ? [state.craft] : []) {
    const key = normalizeCraftPreference(craft)
    if (key) keys.add(`craft:${key}`)
  }
  for (const kind of state.soft_prefs?.kinds ?? []) {
    const category = SOFT_CATEGORY[kind as SoftKind]
    if (category) keys.add(`category:${category}`)
  }
  return [...keys].sort()
}

function validBudget(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 10_000 && value <= 20_000_000 ? Math.round(value) : undefined
}

export function readChatLearning(value: unknown): ChatLearning {
  const sessions = (value as ChatLearning | undefined)?.sessions
  if (!Array.isArray(sessions)) return { sessions: [] }
  return {
    sessions: sessions.filter(item => item && typeof item.session_id === 'string' && Array.isArray(item.keys)).map(item => ({
      session_id: item.session_id,
      keys: item.keys.filter((key): key is string => typeof key === 'string'),
      ...(validBudget(item.budget) ? { budget: validBudget(item.budget) } : {}),
      ...(validBudget(item.cheap_budget) ? { cheap_budget: validBudget(item.cheap_budget) } : {}),
      at: typeof item.at === 'string' ? item.at : '',
    })),
  }
}

/** Adds this turn to its session (keys are unioned, the newest budget wins); the session moves to the end. */
export function recordChatTurn(learning: ChatLearning, sessionId: string, state: ChatStateLike, at: string): ChatLearning {
  const previous = learning.sessions.find(item => item.session_id === sessionId)
  const budget = validBudget(state.budget_per_person) ?? previous?.budget
  const cheapBudget = (wantsCheap(state) ? validBudget(state.budget_per_person) : undefined) ?? previous?.cheap_budget
  const entry: ChatSessionEntry = {
    session_id: sessionId,
    keys: [...new Set([...(previous?.keys ?? []), ...chatKeys(state)])].sort(),
    ...(budget ? { budget } : {}),
    ...(cheapBudget ? { cheap_budget: cheapBudget } : {}),
    at,
  }
  return { sessions: [...learning.sessions.filter(item => item.session_id !== sessionId), entry].slice(-CHAT_SESSIONS_KEPT) }
}

const MS_PER_DAY = 86_400_000
const round = (value: number) => Math.round(value * 1000) / 1000

/** Chat weights at `now`: each session adds CHAT_WEIGHT_STEP × ½^(age in days / 30); each key at most 1. */
export function chatWeights(learning: ChatLearning, now: Date = new Date()): Record<string, number> {
  const weights: Record<string, number> = {}
  for (const session of learning.sessions) {
    const time = Date.parse(session.at)
    const step = CHAT_WEIGHT_STEP * calculateDecayWeight(Number.isFinite(time) ? (now.getTime() - time) / MS_PER_DAY : 0)
    for (const key of session.keys) weights[key] = (weights[key] ?? 0) + step
  }
  for (const key of Object.keys(weights)) weights[key] = Math.min(1, round(weights[key]))
  return weights
}

function median(values: number[]): number | undefined {
  const budgets = values.slice(-BUDGET_SESSIONS).sort((a, b) => a - b)
  if (!budgets.length) return undefined
  const middle = Math.floor(budgets.length / 2)
  return budgets.length % 2 ? budgets[middle] : Math.round((budgets[middle - 1] + budgets[middle]) / 2)
}

export function usualBudgetFrom(learning: ChatLearning): number | undefined {
  return median(learning.sessions.map(item => item.budget).filter((value): value is number => typeof value === 'number'))
}

/** What this agency accepted when it asked for cheap: the median budget of its "rẻ" sessions. */
export function cheapBudgetFrom(learning: ChatLearning): number | undefined {
  return median(learning.sessions.map(item => item.cheap_budget).filter((value): value is number => typeof value === 'number'))
}

/** Chat weights stored in a profile row's matching_context (explore runtime reads them). */
export function chatWeightsFromContext(matchingContext: string | undefined, now: Date = new Date()): Record<string, number> {
  if (!matchingContext) return {}
  try { return chatWeights(readChatLearning(JSON.parse(matchingContext)?.chat_learning), now) } catch { return {} }
}

/** baseline + chat weights, each key at most 1. */
export function withChatWeights(baseline: Record<string, number>, chat: Record<string, number>): Record<string, number> {
  const result = { ...baseline }
  for (const [key, value] of Object.entries(chat)) result[key] = Math.min(1, Math.max(0, (result[key] ?? 0) + value))
  return result
}

function parseObject(value: string | undefined): Record<string, any> {
  if (!value) return {}
  try { const parsed = JSON.parse(value); return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {} } catch { return {} }
}

/** Records one AI matching turn that showed results. Nothing is written when the turn asks for no key and no budget. */
export async function learnFromMatchingTurn(params: { agencyId: string; sessionId: string; state: ChatStateLike }): Promise<void> {
  if (!chatKeys(params.state).length && !validBudget(params.state.budget_per_person)) return
  const now = new Date().toISOString()
  await demoRepository().transaction({ tables: { agency_preference_profiles: { where: { agency_id: params.agencyId } } } }, tables => {
    let row = tables.agency_preference_profiles[0]
    if (!row) {
      row = { agency_id: params.agencyId, preference_weights: '{}', baseline_preference_weights: '{}', affinity_tags: '{}', matching_context: '{}', updated_at: now }
      tables.agency_preference_profiles.push(row)
    }
    // Freeze the baseline first: explore falls back to preference_weights when it is empty, which would count chat twice.
    if (!row.baseline_preference_weights) row.baseline_preference_weights = row.preference_weights || '{}'
    const context = parseObject(row.matching_context)
    const before = readChatLearning(context.chat_learning)
    const after = recordChatTurn(before, params.sessionId, params.state, now)
    // What earlier writes added (decayed since), replaced by the chat weights of now.
    const applied = (context.chat_applied && typeof context.chat_applied === 'object' ? context.chat_applied : chatWeights(before, new Date(now))) as Record<string, number>
    const current = chatWeights(after, new Date(now))
    const weights = parseObject(row.preference_weights) as Record<string, number>
    for (const key of new Set([...Object.keys(applied), ...Object.keys(current)])) {
      const delta = (current[key] ?? 0) - (Number(applied[key]) || 0)
      if (delta) weights[key] = Math.min(1, Math.max(0, round((weights[key] ?? 0) + delta)))
    }
    const budget = usualBudgetFrom(after), cheap = cheapBudgetFrom(after)
    if (budget || cheap) {
      const tour = context.tour_preference_profile && typeof context.tour_preference_profile === 'object' ? context.tour_preference_profile : {}
      context.tour_preference_profile = { ...tour, hard_constraints: { ...(tour.hard_constraints ?? {}),
        ...(budget ? { max_budget_per_person: budget } : {}), ...(cheap ? { cheap_budget_per_person: cheap } : {}) } }
    }
    context.chat_learning = after
    context.chat_applied = current
    Object.assign(row, { matching_context: JSON.stringify(context), preference_weights: JSON.stringify(weights), affinity_tags: row.affinity_tags || '{}', updated_at: now })
  })
}
