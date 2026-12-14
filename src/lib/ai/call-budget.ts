// Time limits for one model call. timeout_ms caps a single attempt; deadline_at (Date.now() ms) caps the whole
// provider chain, so a slow first provider cannot use up the time the fallbacks need, and a turn never hangs for
// minutes on free models. Both are optional; without them a client keeps its own default timeout.
export interface CallBudget {
  timeout_ms?: number
  deadline_at?: number
}

/** Below this an attempt is not worth starting. */
export const MIN_ATTEMPT_MS = 400

export function attemptTimeoutMs(defaultMs: number, budget?: CallBudget, now = Date.now()): number {
  let ms = defaultMs
  if (budget?.timeout_ms && budget.timeout_ms > 0) ms = Math.min(ms, budget.timeout_ms)
  if (budget?.deadline_at) ms = Math.min(ms, budget.deadline_at - now)
  return Math.floor(ms)
}

export function budgetExhausted(defaultMs: number, budget?: CallBudget, now = Date.now()): boolean {
  return attemptTimeoutMs(defaultMs, budget, now) < MIN_ATTEMPT_MS
}

function envMs(name: string, fallback: number): number {
  const value = Number(process.env[name])
  return Number.isFinite(value) && value > 0 ? value : fallback
}

/** Parse call (LLM #1): one attempt at most 8 s, the whole chain at most 15 s; with the 6 s schema retry that stays inside the route's 22 s. Output is small JSON. */
export function parseBudget(now = Date.now()): CallBudget & { max_tokens: number } {
  return { timeout_ms: envMs('AIT_PARSE_ATTEMPT_MS', 8000), deadline_at: now + envMs('AIT_PARSE_BUDGET_MS', 15000), max_tokens: envMs('AIT_PARSE_MAX_TOKENS', 900) }
}

/** Reason call (LLM #2): runs after the cards are on screen; one attempt at most 8 s, chain at most 15 s. */
export function reasonsBudget(now = Date.now()): CallBudget & { max_tokens: number } {
  return { timeout_ms: envMs('AIT_REASONS_ATTEMPT_MS', 8000), deadline_at: now + envMs('AIT_REASONS_BUDGET_MS', 15000), max_tokens: envMs('AIT_REASONS_MAX_TOKENS', 1500) }
}
