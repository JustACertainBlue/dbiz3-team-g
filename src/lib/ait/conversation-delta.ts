import { findPickupLocationByName } from '@/lib/ai/pickup-locations'
import { extractTourDate, hanoiTodayInfo, resolveStructuredDate, type StructuredDateExpr } from '@/lib/ai/tour-date'
import { normalizeCraftPreference } from '@/lib/matching/craft-taxonomy'
import { normalizeBudgetVnd } from './budget'
import { type AitConversationState, normalizeConversationState } from './conversation-state'
import type { StructuredStateUpdate } from './conversation-delta-schema'
import { applyIntentProfileUpdate } from './intent-profile'

export interface StructuredUpdateOutcome {
  state: AitConversationState
  dateNotice?: string
  pickupAmbiguous?: boolean
  errors: string[]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value))

function addRelaxed(relaxed: string[], field: string): string[] {
  return relaxed.includes(field) ? relaxed : [...relaxed, field]
}

function removeRelaxed(relaxed: string[], field: string): string[] {
  return relaxed.filter(item => item !== field)
}

/** Compatibility shape validator for structured budget delta integrations. */
export function validateConversationDelta(
  delta: unknown,
  _rawText?: string,
  _allowedCrafts?: readonly string[],
  _state?: AitConversationState,
): { accepted: Record<string, any>; unsupported: Record<string, any>; rejected: Array<{ slot: string; reason: string }> } {
  const accepted: Record<string, any> = {}
  const unsupported: Record<string, any> = {}
  const rejected: Array<{ slot: string; reason: string }> = []
  if (!isRecord(delta)) return { accepted, unsupported, rejected }
  const budget = delta.budget
  if (isRecord(budget) && budget.action === 'set') {
    const value = budget.value
    if (
      isRecord(value)
      && typeof value.amount === 'number'
      && Number.isFinite(value.amount)
      && value.amount > 0
      && (value.scope === 'per_person' || value.scope === 'group_total')
    ) {
      accepted.budget = budget
    } else {
      rejected.push({ slot: 'budget', reason: 'invalid_budget_shape' })
    }
  }
  return { accepted, unsupported, rejected }
}

/**
 * Applies an LLM-produced structured state update using ONLY:
 * 1) closed schema/enum and range validation (no raw_span or regex text matching),
 * 2) pure date & budget resolution, and
 * 3) pickup coordinate lookup from the closed Hanoi district list.
 */
export function applyStructuredStateUpdate(
  current: AitConversationState,
  rawUpdate: unknown,
  now: Date,
  allowedCraftEnums: readonly string[],
  options: { userText?: string; latestUserText?: string } = {},
): StructuredUpdateOutcome {
  const next = normalizeConversationState(current)
  const errors: string[] = []
  if (!isRecord(rawUpdate)) {
    return { state: next, errors: ['state_update_not_object'] }
  }

  const update = rawUpdate as Partial<StructuredStateUpdate>
  const allowedCrafts = new Set(
    allowedCraftEnums
      .map(c => normalizeCraftPreference(c))
      .filter((c): c is string => Boolean(c)),
  )
  const turn = next.turn_count + 1
  let dateNotice: string | undefined
  let pickupAmbiguous = false

  // 0. Exclusions (closed craft enum)
  if (Array.isArray(update.excluded_crafts)) {
    const validExcluded = update.excluded_crafts
      .map(c => normalizeCraftPreference(c))
      .filter((c): c is string => Boolean(c && allowedCrafts.has(c)))
    next.exclusions.crafts = [...new Set([...next.exclusions.crafts, ...validExcluded])]
  }

  // 1. Craft
  if (isRecord(update.craft)) {
    const action = update.craft.action
    if (action === 'set') {
      const rawCrafts = Array.isArray(update.craft.crafts) ? update.craft.crafts : []
      const validCrafts = [...new Set(
        rawCrafts
          .map(c => normalizeCraftPreference(c))
          .filter((c): c is string => Boolean(c && allowedCrafts.has(c) && !next.exclusions.crafts.includes(c))),
      )]
      const unsupported = typeof update.craft.unsupported_craft === 'string'
        ? update.craft.unsupported_craft.trim()
        : ''

      if (validCrafts.length > 0) {
        next.crafts = validCrafts
        next.craft = validCrafts[0]
        next.craft_no_data = false
        next.relaxed_fields = removeRelaxed(next.relaxed_fields, 'craft')
      } else if (unsupported) {
        next.crafts = [unsupported]
        next.craft = unsupported
        next.craft_no_data = true
        next.relaxed_fields = removeRelaxed(next.relaxed_fields, 'craft')
      } else {
        errors.push('craft_set_missing_valid_enum_or_unsupported')
      }
    } else if (action === 'remove' || action === 'flexible') {
      delete next.craft
      delete next.crafts
      delete next.craft_no_data
      next.relaxed_fields = action === 'flexible'
        ? addRelaxed(next.relaxed_fields, 'craft')
        : removeRelaxed(next.relaxed_fields, 'craft')
    }
  }
  if (next.crafts && next.crafts.length > 0 && !next.craft_no_data && next.exclusions.crafts.length > 0) {
    next.crafts = next.crafts.filter(c => !next.exclusions.crafts.includes(c))
    if (next.crafts.length > 0) next.craft = next.crafts[0]
    else delete next.craft
  }

  // 2. Group size
  if (isRecord(update.group_size)) {
    const action = update.group_size.action
    if (action === 'set') {
      const value = update.group_size.value
      if (typeof value === 'number' && Number.isInteger(value) && value > 0) {
        next.group_size = value
        next.relaxed_fields = removeRelaxed(next.relaxed_fields, 'group_size')
      } else {
        errors.push('group_size_must_be_positive_integer')
      }
    } else if (action === 'remove' || action === 'flexible') {
      delete next.group_size
      next.relaxed_fields = action === 'flexible'
        ? addRelaxed(next.relaxed_fields, 'group_size')
        : removeRelaxed(next.relaxed_fields, 'group_size')
    }
  }

  // 3. Date. A date phrase in the customer's latest message ("ngày mai", "thứ 7 tuần sau", "cuối tuần này", "20/12") is
  // resolved in code and wins over the model's expression, which misreads relative days.
  const phraseDate = options.latestUserText ? extractTourDate(options.latestUserText, now) : undefined
  if (phraseDate && phraseDate >= hanoiTodayInfo(now).isoDate) {
    next.date = phraseDate
    next.relaxed_fields = removeRelaxed(next.relaxed_fields, 'date')
  } else if (isRecord(update.date)) {
    const action = update.date.action
    if (action === 'set') {
      const expr = update.date.expr as StructuredDateExpr | null | undefined
      if (expr && isRecord(expr) && typeof expr.kind === 'string') {
        const resolved = resolveStructuredDate(expr, now)
        if (resolved.error === undefined) {
          next.date = resolved.iso
          next.relaxed_fields = removeRelaxed(next.relaxed_fields, 'date')
        } else {
          delete next.date
          dateNotice = resolved.error === 'invalid_date'
            ? `Ngày ${resolved.display} không tồn tại. Bạn vui lòng nhập lại một ngày hợp lệ.`
            : `Ngày ${resolved.display} đã qua. Bạn vui lòng chọn một ngày từ hôm nay trở đi.`
          errors.push(`date_${resolved.error}`)
        }
      } else {
        errors.push('date_expr_missing')
      }
    } else if (action === 'remove' || action === 'flexible') {
      delete next.date
      next.relaxed_fields = action === 'flexible'
        ? addRelaxed(next.relaxed_fields, 'date')
        : removeRelaxed(next.relaxed_fields, 'date')
    }
  }

  // 4. Budget (numeric VND + scope)
  if (isRecord(update.budget)) {
    const action = update.budget.action
    if (action === 'set') {
      const amount = update.budget.amount_vnd
      const scope = update.budget.scope === 'per_person' || update.budget.scope === 'total'
        ? update.budget.scope
        : 'unspecified'
      if (typeof amount === 'number' && Number.isFinite(amount) && amount > 0) {
        next.budget_amount_raw = Math.round(amount)
        next.budget_amount = Math.round(amount)
        next.budget_scope = scope
        const normalized = normalizeBudgetVnd(amount, scope, next.group_size)
        next.budget_basis = normalized.basis
        if (normalized.per_person !== undefined) {
          next.budget_per_person = normalized.per_person
        } else {
          delete next.budget_per_person
        }
        next.relaxed_fields = removeRelaxed(next.relaxed_fields, 'budget_per_person')
      } else {
        errors.push('budget_must_be_positive_number')
      }
    } else if (action === 'remove' || action === 'flexible') {
      delete next.budget_per_person
      delete next.budget_amount
      delete next.budget_amount_raw
      delete next.budget_scope
      delete next.budget_basis
      next.relaxed_fields = action === 'flexible'
        ? addRelaxed(next.relaxed_fields, 'budget_per_person')
        : removeRelaxed(next.relaxed_fields, 'budget_per_person')
    }
  }

  // Recompute per-person budget if group_size changed after a group-total budget
  if (next.budget_scope === 'total' && next.budget_amount_raw && next.group_size) {
    const recomputed = normalizeBudgetVnd(next.budget_amount_raw, 'total', next.group_size)
    if (recomputed.per_person !== undefined) next.budget_per_person = recomputed.per_person
  }

  // 5. Pickup origin with explicit intent statuses.
  if (isRecord(update.pickup)) {
    const status = update.pickup.status
    if (status === 'specified') {
      const area = typeof update.pickup.area === 'string' ? update.pickup.area.trim() : ''
      if (update.pickup.other_text !== null) {
        errors.push('pickup_specified_cannot_include_other_text')
      } else {
        const loc = findPickupLocationByName(area)
        if (loc) {
          next.origin = loc.address
          next.origin_coords = { lat: loc.lat, lng: loc.lng }
          delete next.origin_clarification_asked
          next.relaxed_fields = removeRelaxed(next.relaxed_fields, 'origin')
        } else {
          errors.push('pickup_area_not_in_closed_list')
        }
      }
    } else if (status === 'unknown') {
      if (
        update.pickup.area !== null
        || typeof update.pickup.other_text !== 'string'
        || !update.pickup.other_text.trim()
      ) {
        errors.push('pickup_unknown_requires_other_text')
      } else {
        delete next.origin
        delete next.origin_coords
        pickupAmbiguous = true
        next.relaxed_fields = removeRelaxed(next.relaxed_fields, 'origin')
      }
    } else if (status === 'not_needed' || status === 'removed') {
      if (update.pickup.area !== null || update.pickup.other_text !== null) {
        errors.push(`pickup_${status}_cannot_include_location`)
      } else {
        delete next.origin
        delete next.origin_coords
        delete next.origin_clarification_asked
        next.relaxed_fields = status === 'not_needed'
          ? addRelaxed(next.relaxed_fields, 'origin')
          : removeRelaxed(next.relaxed_fields, 'origin')
      }
    } else if (
      status === 'keep'
      && (update.pickup.area !== null || update.pickup.other_text !== null)
    ) {
      errors.push('pickup_keep_cannot_include_location')
    }
  }

  // 6. Ranking preference (nearest | cheapest | none)
  if (isRecord(update.ranking_preference)) {
    const action = update.ranking_preference.action
    const value = update.ranking_preference.value
    // "Nearest" / "cheapest" re-order the whole list (nearest even pulls in other crafts), so they need the customer's
    // own words in the latest message; "ở Hà Nội" or a budget is not a ranking wish.
    const latest = options.latestUserText === undefined ? undefined : foldVi(options.latestUserText)
    const saysNearest = latest === undefined || /gan nhat|gan hon|gan day|cang gan|khong xa|do di xa|nearest|closest|close by|nearby/.test(latest)
    const saysCheapest = latest === undefined || /re nhat|re hon|re thoi|gia re|tiet kiem|gia thap|cheap|lowest price|budget option/.test(latest)
    if (action === 'set') {
      if (value === 'nearest') {
        if (saysNearest) next.ranking_preferences = { nearest: true }
        else errors.push('ranking_nearest_without_words')
      } else if (value === 'cheapest') {
        if (saysCheapest) next.ranking_preferences = { cheapest: true }
        else errors.push('ranking_cheapest_without_words')
      }
      else if (value === 'none') delete next.ranking_preferences
    }
  }

  // 7. Radius
  if (isRecord(update.radius_km)) {
    const action = update.radius_km.action
    const value = update.radius_km.value
    if (action === 'set') {
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        next.radius_km = Math.round(value * 10) / 10
      } else {
        errors.push('radius_must_be_positive_number')
      }
    } else if (action === 'remove') {
      delete next.radius_km
    }
  }

  // 8. Intent profile (audience / purpose / activity kinds). Inferred values need the customer's own words as evidence.
  if (update.intent_profile !== undefined) {
    const intent = applyIntentProfileUpdate({
      audience: next.audience,
      purpose: next.purpose,
      experience_types: next.experience_types,
      experience_types_defaulted: next.experience_types_defaulted,
    }, update.intent_profile, options.userText)
    errors.push(...intent.errors)
    delete next.audience
    delete next.purpose
    delete next.experience_types
    delete next.experience_types_defaulted
    if (intent.profile.audience) next.audience = intent.profile.audience
    if (intent.profile.purpose) next.purpose = intent.profile.purpose
    if (intent.profile.experience_types?.length) next.experience_types = intent.profile.experience_types
    if (intent.profile.experience_types_defaulted) next.experience_types_defaulted = true
  }

  next.turn_count = turn
  if (next.crafts && next.crafts.length > 0 && !next.craft_no_data) {
    next.turn_history = [
      ...next.turn_history,
      {
        turn,
        slots: {
          craft: {
            value: [...next.crafts],
            created_turn: turn,
            source_turn: turn,
            source: 'explicit' as const,
          },
        },
      },
    ].slice(-20)
  }
  return {
    state: normalizeConversationState(next),
    ...(dateNotice ? { dateNotice } : {}),
    ...(pickupAmbiguous ? { pickupAmbiguous: true } : {}),
    errors,
  }
}

function foldVi(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/\s+/g, ' ')
}
