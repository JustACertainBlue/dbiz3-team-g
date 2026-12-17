// Pure scoring for the parse eval: compares one turn's resulting state (and intent) to the golden expectation.
// Kept free of I/O so the unit test can check it without any model.

export type SlotOutcome = 'pass' | 'fail' | 'pending'

export interface TurnExpectation {
  intent?: string
  crafts?: string[]
  crafts_unsupported?: boolean
  group_size?: number
  budget_per_person?: number
  date?: string
  origin?: string
  nearest?: boolean
  cheapest?: boolean
  excluded_crafts?: string[]
  excluded_villages?: string[]
  audience?: string
  purpose?: string
  experience_types?: string[]
  /** Slots that must be empty after this turn (for resets). */
  absent?: string[]
}

export interface ObservedTurn {
  intent?: string
  unsupported_craft?: unknown
  state: Record<string, any>
}

/** Slots the state schema does not carry yet; scored as pending instead of failed. Empty since the intent profile
 * (audience, purpose, experience_types) was added; keep the mechanism for the next new slot. */
export const FUTURE_SLOTS: readonly string[] = []

const norm = (value: unknown) => String(value ?? '').trim().toLowerCase().normalize('NFC')
const sameSet = (a: unknown, b: string[]) => {
  if (!Array.isArray(a)) return b.length === 0
  const left = new Set(a.map(norm))
  const right = new Set(b.map(norm))
  return left.size === right.size && [...right].every(item => left.has(item))
}

function stateValue(state: Record<string, any>, slot: string): unknown {
  switch (slot) {
    case 'crafts': return state.crafts ?? (state.craft ? [state.craft] : [])
    case 'nearest': return state.ranking_preferences?.nearest === true
    case 'cheapest': return state.ranking_preferences?.cheapest === true
    case 'excluded_crafts': return state.exclusions?.crafts ?? []
    case 'excluded_villages': return state.exclusions?.villages ?? []
    default: return state[slot]
  }
}

const isEmpty = (value: unknown) => value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0) || value === false

export function scoreTurn(observed: ObservedTurn, expect: TurnExpectation): Record<string, SlotOutcome> {
  const result: Record<string, SlotOutcome> = {}
  const state = observed.state ?? {}
  for (const [slot, wanted] of Object.entries(expect)) {
    if (slot === 'absent') continue
    if (slot === 'intent') { result.intent = norm(observed.intent) === norm(wanted) ? 'pass' : 'fail'; continue }
    if (slot === 'crafts_unsupported') {
      const flagged = Boolean(observed.unsupported_craft) || state.craft_no_data === true
      result.crafts_unsupported = flagged === wanted ? 'pass' : 'fail'
      continue
    }
    const actual = stateValue(state, slot)
    if (FUTURE_SLOTS.includes(slot) && actual === undefined) { result[slot] = 'pending'; continue }
    if (Array.isArray(wanted)) result[slot] = sameSet(actual, wanted as string[]) ? 'pass' : 'fail'
    else if (typeof wanted === 'number') result[slot] = Number(actual) === wanted ? 'pass' : 'fail'
    else if (typeof wanted === 'boolean') result[slot] = Boolean(actual) === wanted ? 'pass' : 'fail'
    else result[slot] = norm(actual) === norm(wanted) ? 'pass' : 'fail'
  }
  for (const slot of expect.absent ?? []) {
    result[`absent:${slot}`] = isEmpty(stateValue(state, slot)) ? 'pass' : 'fail'
  }
  return result
}

export interface SlotTotals { pass: number; fail: number; pending: number }

export function tally(outcomes: Array<Record<string, SlotOutcome>>): Record<string, SlotTotals> {
  const totals: Record<string, SlotTotals> = {}
  for (const outcome of outcomes) {
    for (const [slot, value] of Object.entries(outcome)) {
      const key = slot.startsWith('absent:') ? 'reset' : slot
      totals[key] ??= { pass: 0, fail: 0, pending: 0 }
      totals[key][value] += 1
    }
  }
  return totals
}
