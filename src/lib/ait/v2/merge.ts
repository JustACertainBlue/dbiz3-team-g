// AI matching v2 — multi-turn merge (step 3, approved 16/12). Takes the saved state and one parsed message and returns
// the new state, the kind of turn, and whether a new search runs. Pure: no I/O, no model call.
import type { AitConversationState } from '../conversation-state'
import { emptyConversationState } from '../conversation-state'
import { findPickupLocationByName } from '@/lib/ai/pickup-locations'
import { addDays } from '@/lib/booking/clock'
import { hanoiTodayInfo } from '@/lib/ai/tour-date'
import type { ParsedTurn } from './parse'
import { hasValues } from './parse'
import { fold, hasPhrase } from './normalize'
import * as L from './lexicon'
import { INTENT_NEEDS } from '../intent-profile'

export type TurnKind = 'blocked' | 'question' | 'new_request' | 'answer' | 'modify' | 'more' | 'unclear'
export type QuestionKind = 'why' | 'what_understood' | 'knowledge' | 'card' | 'platform' | 'hours' | 'safety' | 'other'
export type AskField = 'craft' | 'group_size' | 'date' | 'budget' | 'origin'

export interface MergeResult {
  state: AitConversationState
  kind: TurnKind
  question?: QuestionKind
  blocked?: 'out_of_scope' | 'injection'
  /** A new search runs (cards are shown). */
  search: boolean
  /** Criteria this turn changed (the page shows cards already seen again when this is not empty). */
  changed: string[]
  /** The bare number could not be placed (step 1 Q6: ask). */
  unplacedNumber?: number
  /** A day of month that has passed this month was moved to next month (step 1 Q5: say so). */
  dateMovedToNextMonth?: boolean
  /** The criterion the user just skipped (not asked again this turn). */
  skipped?: AskField
}

export interface VillageRef { village_id: string; name: string }

const clone = (state: AitConversationState): AitConversationState => JSON.parse(JSON.stringify(state))
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** True when the saved state already has search criteria. */
export function hasCriteria(state: AitConversationState): boolean {
  return Boolean(state.crafts?.length || state.villages?.length || state.group_size || state.budget_per_person || state.budget_amount_raw
    || state.date || state.origin || state.audience || state.experience_types?.length)
}

/** Village ids for village names (the state keeps names; the search filters by id). */
export function villageIds(names: string[], catalog: VillageRef[]): string[] {
  return names.flatMap(name => catalog.filter(row => fold(row.name) === fold(name) || fold(row.name).endsWith(fold(name))).map(row => row.village_id))
}

function relax(state: AitConversationState, field: string) {
  if (!state.relaxed_fields.includes(field)) state.relaxed_fields.push(field)
}
function unrelax(state: AitConversationState, field: string) {
  state.relaxed_fields = state.relaxed_fields.filter(item => item !== field)
}

/** The per-person budget from what was said; a total is divided by the group size (kept when the group changes). */
function settleBudget(state: AitConversationState) {
  if (state.budget_scope === 'total' && state.budget_amount_raw) {
    if (state.group_size) state.budget_per_person = Math.round(state.budget_amount_raw / state.group_size)
    else delete state.budget_per_person
  }
}

function setCrafts(state: AitConversationState, crafts: string[]) {
  state.crafts = [...new Set(crafts)]
  if (state.crafts.length) state.craft = state.crafts[0]
  else delete state.craft
}

/** Values of the criteria "quay lại / như cũ" can restore. */
function snapshot(state: AitConversationState): NonNullable<AitConversationState['previous_values']> {
  return {
    crafts: state.crafts ? [...state.crafts] : undefined,
    villages: state.villages ? [...state.villages] : undefined,
    group_size: state.group_size,
    budget_per_person: state.budget_per_person,
    date: state.date,
    origin: state.origin,
    audience: state.audience,
    ranking: state.ranking_preferences ? { ...state.ranking_preferences } : undefined,
  }
}

/** Criteria names that differ between two states (same names the page and the contract read). */
export function changedCriteria(before: AitConversationState, after: AitConversationState): string[] {
  const changed: string[] = []
  if (!same([...(before.crafts ?? [])].sort(), [...(after.crafts ?? [])].sort())) changed.push('craft')
  if (!same(before.villages, after.villages)) changed.push('village')
  if (!same(before.group_size, after.group_size)) changed.push('group_size')
  if (!same(before.budget_per_person, after.budget_per_person)) changed.push('budget')
  if (!same(before.date, after.date)) changed.push('date')
  if (!same(before.origin, after.origin)) changed.push('origin')
  if (!same(before.ranking_preferences, after.ranking_preferences)) changed.push('ranking')
  if (!same(before.audience, after.audience) || !same(before.experience_types, after.experience_types)) changed.push('audience')
  if (!same(before.exclusions, after.exclusions)) changed.push('exclusions')
  return changed
}

function questionKind(p: ParsedTurn): QuestionKind {
  if (p.cues.whatUnderstood) return 'what_understood'
  if (p.cues.platform) return 'platform'
  if (p.cues.why) return 'why'
  if (p.cues.cardQuestion) return 'card'
  if (p.cues.knowledge) return 'knowledge'
  return 'other'
}

/** Which criterion the user just skipped: it was asked, and the message gave other values but not that one. */
function skippedField(current: AitConversationState, p: ParsedTurn): AskField | undefined {
  const asked = current.pending_field
  if (!asked || asked === 'confirm_group_size' || !hasValues(p)) return undefined
  const answered = asked === 'craft' ? p.crafts.length > 0 || p.villages.length > 0 || p.anyCraft
    : asked === 'group_size' ? p.groupSize !== undefined
      : asked === 'date' ? Boolean(p.date || p.dateAny || p.dateShiftDays !== undefined)
        : asked === 'budget' ? Boolean(p.budget || p.budgetAny || p.clearBudget)
          : Boolean(p.origin || p.originNone)
  return answered ? undefined : asked
}

/** Places a bare number by context (step 1 Q6). */
function placeBareNumber(state: AitConversationState, p: ParsedTurn, value: number): 'group_size' | 'budget' | 'date' | undefined {
  const n = p.normalized
  if (/\b(?:nang|tang|ha|giam)\b/.test(n) && (state.budget_per_person || state.budget_amount_raw)) return 'budget'
  if (state.pending_field === 'group_size' || state.pending_field === 'confirm_group_size') return 'group_size'
  if (state.pending_field === 'budget') return 'budget'
  if (state.pending_field === 'date' && value >= 1 && value <= 31) return 'date'
  return undefined
}

function dayOfMonth(day: number, now: Date): { date: string; moved: boolean } {
  const today = hanoiTodayInfo(now).isoDate
  const [y, m] = today.split('-').map(Number)
  const pad = (v: number) => String(v).padStart(2, '0')
  const thisMonth = `${y}-${pad(m)}-${pad(day)}`
  if (thisMonth >= today) return { date: thisMonth, moved: false }
  const next = m === 12 ? `${y + 1}-01-${pad(day)}` : `${y}-${pad(m + 1)}-${pad(day)}`
  return { date: next, moved: true }
}

export function mergeTurn(currentIn: AitConversationState, p: ParsedTurn, now: Date, villageCatalog: VillageRef[]): MergeResult {
  const current = clone(currentIn)
  const had = hasCriteria(current)

  // 1. Out of scope / injection: keep state, no search.
  if (p.cues.injection) return { state: current, kind: 'blocked', blocked: 'injection', search: false, changed: [] }
  if (p.cues.outOfScope && !p.crafts.length && !p.villages.length && p.groupSize === undefined && !p.budget) return { state: current, kind: 'blocked', blocked: 'out_of_scope', search: false, changed: [] }

  // jade 22/12: "trẻ em khâu nón có nguy hiểm không" and "đi buổi tối được không" are questions to answer, even when they
  // name a craft or an audience; nothing is searched and nothing is saved from them.
  const askedOnly = (p.cues.question || p.cues.priceWhy) && p.groupSize === undefined && (!p.budget || p.cues.priceWhy) && !p.date && !p.origin
    && !p.cues.moreOptions && !p.cues.change && !p.cues.add && !p.cues.remove && !p.cues.newRequest
  if (askedOnly && p.cues.priceWhy) return { state: current, kind: 'question', question: 'knowledge', search: false, changed: [] }
  if (askedOnly && p.cues.safety) return { state: current, kind: 'question', question: 'safety', search: false, changed: [] }
  if (askedOnly && p.cues.timeOfDay && !p.crafts.length && !p.villages.length) return { state: current, kind: 'question', question: 'hours', search: false, changed: [] }

  // 2. A question with no new criterion value: answer from state, no search ("chỗ khác"/"gần hơn" are not questions).
  if ((p.cues.question || p.cues.why || p.cues.whatUnderstood || p.cues.platform || p.cues.knowledge || p.cues.cardQuestion)
    && !p.cues.moreOptions && !p.cues.search && !hasValues(p)) {
    return { state: current, kind: 'question', question: questionKind(p), search: false, changed: [] }
  }
  // A platform question that names nothing to search ("hủy booking có mất phí không?") is a question too.
  if (p.cues.platform && !p.crafts.length && p.groupSize === undefined && !p.budget && !p.date) {
    return { state: current, kind: 'question', question: 'platform', search: false, changed: [] }
  }
  // A question about a card or the craft's place that also names the craft ("Gốm Bát Tràng có gì đặc biệt?").
  if (had && (p.cues.knowledge || p.cues.cardQuestion || p.cues.why) && p.cues.question && !p.cues.moreOptions && !p.cues.change
    && !p.cues.add && !p.cues.remove && p.groupSize === undefined && !p.budget && !p.date && !p.origin
    && p.crafts.every(craft => current.crafts?.includes(craft))) {
    return { state: current, kind: 'question', question: questionKind(p), search: false, changed: [] }
  }

  // 3. New request: start from a clean state.
  const fullDifferent = had && !p.cues.change && !p.cues.add && !p.cues.remove && !p.cues.back && !p.cues.selfCorrect
    && p.crafts.length > 0 && p.groupSize !== undefined && p.groupSize !== current.group_size
    && (!same([...p.crafts].sort(), [...(current.crafts ?? [])].sort()) || p.cues.search)
  const isNew = p.cues.newRequest || fullDifferent
  const base = isNew ? { ...emptyConversationState(), turn_count: current.turn_count } : current
  const state = clone(base)
  const before = clone(base)
  let kind: TurnKind = isNew ? 'new_request' : 'modify'
  let unplacedNumber: number | undefined
  let dateMovedToNextMonth = false
  const skipped = isNew ? undefined : skippedField(current, p)

  // 5. Answer to the question just asked: a bare value or an agreement (checked before modify).
  if (!isNew && !hasValues(p) && (p.bareNumber !== undefined || p.cues.agree)) {
    kind = 'answer'
    if (p.cues.agree && state.pending_field === 'confirm_group_size') {
      state.group_size_guessed = false
    } else if (p.bareNumber !== undefined) {
      const where = placeBareNumber(state, p, p.bareNumber)
      if (where === 'group_size') {
        state.previous_values = snapshot(state)
        state.group_size = p.bareNumber
        state.group_size_guessed = false
        settleBudget(state)
      } else if (where === 'budget') {
        state.previous_values = snapshot(state)
        const amount = p.bareNumber < 10_000 ? p.bareNumber * 1000 : p.bareNumber
        state.budget_per_person = amount
        state.budget_amount = amount
        state.budget_scope = 'per_person'
        delete state.budget_amount_raw
        unrelax(state, 'budget_per_person')
      } else if (where === 'date') {
        state.previous_values = snapshot(state)
        const day = dayOfMonth(p.bareNumber, now)
        state.date = day.date
        dateMovedToNextMonth = day.moved
        unrelax(state, 'date')
      } else {
        unplacedNumber = p.bareNumber
      }
    }
  } else if (!isNew && !hasValues(p) && p.cues.back && current.previous_values) {
    // "quay lại / như cũ" alone: restore what the last change replaced.
    const prev = current.previous_values
    state.previous_values = snapshot(state)
    if (prev.crafts) setCrafts(state, prev.crafts)
    if (prev.villages) state.villages = prev.villages; else delete state.villages
    if (prev.group_size !== undefined) state.group_size = prev.group_size
    if (prev.budget_per_person !== undefined) state.budget_per_person = prev.budget_per_person
    if (prev.date !== undefined) state.date = prev.date
    if (prev.origin !== undefined) state.origin = prev.origin
  } else if (!isNew && !hasValues(p) && p.cues.moreOptions) {
    kind = 'more'
  } else if (!hasValues(p)) {
    kind = isNew ? 'new_request' : 'unclear'
  } else {
    applyValues(state, p, now, villageCatalog)
    if (!same(snapshot(before), snapshot(state))) state.previous_values = snapshot(before)
  }

  // A guessed group size is confirmed once: any turn after the confirmation question settles it (no objection = yes).
  if (current.pending_field === 'confirm_group_size' && state.group_size_guessed && p.groupSize === undefined) state.group_size_guessed = false
  // The 2nd turn after the guess: the confirmation was asked, so it is never asked again.
  if (p.groupSizeGuessed && p.groupSize !== undefined) state.group_size_guessed = true

  settleBudget(state)
  const changed = changedCriteria(before, state)
  const search = kind === 'more' || kind === 'new_request' || kind === 'modify' || (kind === 'answer' && changed.length > 0)
  return {
    state,
    kind,
    search: search && hasCriteria(state),
    changed: isNew ? changedCriteria(emptyConversationState(), state) : changed,
    ...(unplacedNumber !== undefined ? { unplacedNumber } : {}),
    ...(dateMovedToNextMonth ? { dateMovedToNextMonth } : {}),
    ...(skipped ? { skipped } : {}),
  }
}

/** Applies every criterion the message names, per the step 3 table. */
function applyValues(state: AitConversationState, p: ParsedTurn, _now: Date, _catalog: VillageRef[]) {
  const n = p.normalized
  // Craft ---------------------------------------------------------------------------------------------------------
  if (p.clearCrafts || p.anyCraft && !p.crafts.length) {
    setCrafts(state, [])
    delete state.villages
    relax(state, 'craft')
  }
  if (p.removeCrafts.length) {
    setCrafts(state, (state.crafts ?? []).filter(craft => !p.removeCrafts.includes(craft)))
    state.exclusions.crafts = [...new Set([...state.exclusions.crafts, ...p.removeCrafts])]
  }
  if (p.unsupportedCraft && !p.crafts.length) {
    state.craft = p.unsupportedCraft
    state.crafts = [p.unsupportedCraft]
    state.craft_no_data = true
  }
  if (p.crafts.length) {
    const prev = state.crafts ?? []
    const next = p.cues.add && !p.cues.change ? [...prev, ...p.crafts] : p.crafts
    setCrafts(state, next)
    state.craft_no_data = false
    state.exclusions.crafts = state.exclusions.crafts.filter(craft => !p.crafts.includes(craft))
    unrelax(state, 'craft')
  }
  // Village -------------------------------------------------------------------------------------------------------
  if (p.removeVillages.length) {
    // Excluded villages are kept by name, like the named ones; the profile turns both into village ids.
    state.exclusions.villages = [...new Set([...state.exclusions.villages, ...p.removeVillages])]
    if (state.villages) {
      state.villages = state.villages.filter(name => !p.removeVillages.includes(name))
      if (!state.villages.length) delete state.villages
    }
  }
  if (p.villages.length) {
    state.villages = p.cues.add && state.villages ? [...new Set([...state.villages, ...p.villages])] : [...p.villages]
    state.exclusions.villages = state.exclusions.villages.filter(name => !p.villages.includes(name))
  } else if (p.crafts.length && state.villages?.length) {
    // A new craft that is not the named village's craft drops the village (the village and its craft go together).
    const keep = state.villages.filter(name => {
      const entry = L.VILLAGES.find(v => v.name === name)
      return entry && (state.crafts ?? []).includes(entry.craft)
    })
    if (keep.length) state.villages = keep; else delete state.villages
  }
  // Group size ------------------------------------------------------------------------------------------------------
  if (p.groupSize !== undefined) {
    state.group_size = p.groupSize
    state.group_size_guessed = Boolean(p.groupSizeGuessed)
    unrelax(state, 'group_size')
  } else if (p.bareNumber !== undefined) {
    const where = placeBareNumber(state, p, p.bareNumber)
    if (where === 'budget') {
      const amount = p.bareNumber < 10_000 ? p.bareNumber * 1000 : p.bareNumber
      state.budget_per_person = amount
      state.budget_amount = amount
      state.budget_scope = 'per_person'
      delete state.budget_amount_raw
    } else if (where === 'group_size') state.group_size = p.bareNumber
  }
  // Budget ----------------------------------------------------------------------------------------------------------
  if (p.budget) {
    const total = p.budget.scope === 'total'
    state.budget_scope = total ? 'total' : 'per_person'
    state.budget_amount = p.budget.amount
    if (total) {
      state.budget_amount_raw = p.budget.amount
      state.budget_basis = 'group_total'
    } else {
      delete state.budget_amount_raw
      state.budget_per_person = p.budget.amount
      state.budget_basis = 'per_person'
    }
    unrelax(state, 'budget_per_person')
  }
  if (p.budgetAny || p.clearBudget) {
    delete state.budget_per_person
    delete state.budget_amount
    delete state.budget_amount_raw
    delete state.budget_scope
    delete state.budget_basis
    relax(state, 'budget_per_person')
  }
  // Date ------------------------------------------------------------------------------------------------------------
  if (p.date) {
    state.date = p.date
    unrelax(state, 'date')
  } else if (p.dateShiftDays !== undefined && state.date) {
    state.date = addDays(state.date, p.dateShiftDays)
  }
  if (p.dateAny) {
    delete state.date
    relax(state, 'date')
  }
  // Pickup ----------------------------------------------------------------------------------------------------------
  if (p.origin) {
    state.origin = p.origin
    const loc = findPickupLocationByName(p.origin)
    if (loc) state.origin_coords = { lat: loc.lat, lng: loc.lng }
    else delete state.origin_coords
    unrelax(state, 'origin')
  }
  if (p.originNone) {
    delete state.origin
    delete state.origin_coords
    relax(state, 'origin')
  }
  // Audience --------------------------------------------------------------------------------------------------------
  if (p.audience) state.audience = p.audience
  if (p.purpose) state.purpose = p.purpose
  if (p.kinds?.length) {
    state.experience_types = p.kinds
    delete state.experience_types_defaulted
  } else if (p.audience && (!state.experience_types?.length || state.experience_types_defaulted)) {
    // The audience's usual activity kind; it only ranks cards higher, it never hides any.
    const kinds = INTENT_NEEDS[p.audience]?.default_kinds ?? []
    if (kinds.length) {
      state.experience_types = [...kinds]
      state.experience_types_defaulted = true
    }
  }
  if (/\bbo (?:loc )?(?:doi tuong|khach)\b/.test(n)) {
    delete state.audience
    delete state.purpose
    delete state.experience_types
  }
  // Ranking: on only when the user says it -------------------------------------------------------------------------
  if (p.nearest || p.cheapest) {
    state.ranking_preferences = {
      ...(state.ranking_preferences ?? {}),
      ...(p.nearest ? { nearest: true } : {}),
      ...(p.cheapest ? { cheapest: true } : {}),
    }
  }
  if (hasPhrase(n, ['bo uu tien', 'khong can gan', 'khong can re'])) delete state.ranking_preferences
}

/** The next criterion to ask about, in the approved order; never one that was given, dropped or just skipped. */
export function nextAsk(state: AitConversationState, skipped?: AskField): AskField | 'confirm_group_size' | undefined {
  if (state.group_size_guessed && state.group_size) return 'confirm_group_size'
  const dismissed = new Set<string>([...state.dismissed_questions, ...state.relaxed_fields])
  const open: Array<[AskField, boolean]> = [
    ['craft', !state.crafts?.length && !state.villages?.length && !dismissed.has('craft') && !state.exclusions.crafts.length],
    ['group_size', state.group_size === undefined && !dismissed.has('group_size')],
    ['date', state.date === undefined && !dismissed.has('date')],
    ['budget', state.budget_per_person === undefined && state.budget_amount_raw === undefined && !dismissed.has('budget_per_person')],
    ['origin', !state.origin && !dismissed.has('origin')],
  ]
  return open.find(([field, missing]) => missing && field !== skipped)?.[0]
}
