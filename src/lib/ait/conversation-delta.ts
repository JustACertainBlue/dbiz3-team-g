import { extractTourDate, isValidRelativeDateForSpan } from '@/lib/ai/tour-date'
import { isNationalityOrigin } from '@/lib/ai/grounding'
import { isNoPickupNeeded, resolveHanoiPickupLocation } from '@/lib/ai/pickup-locations'
import { parseBudgetRange, parseExplicitBudgetAmount } from '@/lib/ait/budget'
import { craftTypeForPreference, detectAllCraftPreferences, detectCraftPreference, normalizeCraftPreference } from '@/lib/matching/craft-taxonomy'
import {
  type AitConversationState,
  type ConversationSlotName,
  type PendingSlotName,
} from './conversation-state'
import type {
  ConversationDelta,
  ConversationDeltaOperation,
  ConversationDeltaSlot,
  RejectedConversationDelta,
  ValidatedConversationDelta,
} from './conversation-delta-schema'

export type {
  ConversationDelta,
  ConversationDeltaOperation,
  ConversationDeltaSlot,
  RejectedConversationDelta,
  ValidatedConversationDelta,
} from './conversation-delta-schema'

const slots: ConversationDeltaSlot[] = [
  'craft', 'group_size', 'budget_per_person', 'budget_basis', 'date', 'duration',
  'interests', 'origin', 'radius', 'nearest', 'cheapest', 'guide_language',
]

function normalizeText(text: string): string {
  return text.toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function isGrounded(rawSpan: string, userText: string): boolean {
  const normalizeSpan = (value: string) => normalizeText(value).replace(/\bnganh nghe\b/g, 'nghe').trim()
  const span = normalizeSpan(rawSpan)
  return span.length > 0 && normalizeSpan(userText).includes(span)
}

function hasCue(text: string, pattern: RegExp): boolean {
  return pattern.test(normalizeText(text))
}

function clearCue(slot: ConversationDeltaSlot): RegExp {
  const field = {
    craft: /(?:bo|xoa|huy|thoi)\s+(?:nghe|trai nghiem|yeu cau nghe|tieu chi nghe)/,
    group_size: /(?:bo|xoa|huy|thoi)\s+(?:so khach|so nguoi|quy mo doan)/,
    budget_per_person: /(?:bo|xoa|huy|thoi)\s+(?:ngan sach|gioi han gia|muc gia)/,
    budget_basis: /(?:bo|xoa|huy|thoi)\s+(?:ngan sach|gioi han gia|muc gia)/,
    date: /(?:bo|xoa|huy|thoi)\s+(?:ngay|thoi gian|lich di)/,
    duration: /(?:bo|xoa|huy|thoi)\s+(?:thoi luong|thoi gian)/,
    interests: /(?:bo|xoa|huy|thoi)\s+(?:uu tien|so thich|yeu cau phu)/,
    origin: /(?:bo|xoa|huy|thoi)\s+(?:diem xuat phat|diem don|dia diem xuat phat)/,
    radius: /(?:bo|xoa|huy|thoi)\s+(?:gioi han\s+)?(?:ban kinh|km|kilomet)/,
    nearest: /(?:bo|xoa|huy|thoi)\s+(?:uu tien gan nhat|gan nhat)/,
    cheapest: /(?:bo|xoa|huy|thoi)\s+(?:uu tien re nhat|re nhat)/,
    guide_language: /(?:bo|xoa|huy|thoi)\s+(?:yeu cau )?(?:huong dan|thuyet minh) tieng anh/,
  } satisfies Record<ConversationDeltaSlot, RegExp>
  return field[slot]
}

function relaxCue(text: string): boolean {
  return /(?:khong can|khong bat buoc|khong co cung duoc|linh hoat|tuy y|sao cung duoc)/i
    .test(normalizeText(text))
}

function hasPriorEvidence(slot: ConversationDeltaSlot, recentTurns: string[]): boolean {
  const evidence = {
    craft: /(?:nghe|trải nghiệm|g[oố]m|lụa|nón|mây tre)/iu,
    group_size: /(?:khach|nguoi|pax|doan)/iu,
    budget_per_person: /(?:ngan sach|kinh phi|chi phi|gia|dong|vnd|k\b)/iu,
    budget_basis: /(?:ngan sach|kinh phi|chi phi|gia|dong|vnd|k\b)/iu,
    date: /(?:ngay|thoi gian|khoi hanh|cuoi tuan|tuan sau|hom nay|thu\s+(?:hai|ba|tu|nam|sau|bay|[2-7])|chu\s+nhat|\d{1,2}\/\d{1,2})/iu,
    duration: /(?:nua ngay|mot ngay|hai ngay|cuoi tuan)/iu,
    interests: /(?:uu tien|so thich|trai nghiem|thu cong)/iu,
    origin: /(?:xuat phat|diem don|gan|tu khu vuc)/iu,
    radius: /(?:km|cay so|ban kinh)/iu,
    nearest: /(?:gan nhat|closest|nearest)/iu,
    cheapest: /(?:re nhat|gia thap nhat|cheapest)/iu,
    guide_language: /(?:huong dan tieng anh|thuyet minh tieng anh|english guide)/iu,
  } satisfies Record<ConversationDeltaSlot, RegExp>
  return recentTurns.some(turn => evidence[slot].test(normalizeText(turn)))
}

function validateSet(
  slot: ConversationDeltaSlot,
  operation: ConversationDeltaOperation,
  userText: string,
  groupSize: number | undefined,
  budgetBasis: unknown,
  now: Date,
  pendingSlot?: PendingSlotName,
): string | undefined {
  const { value, raw_span: rawSpan } = operation
  if (!isGrounded(rawSpan, userText)) return 'raw_span_not_in_latest_user_turn'

  switch (slot) {
    case 'craft':
      if (Array.isArray(value)) {
        return value.every(item => typeof item === 'string' && Boolean(craftTypeForPreference(item)))
          ? undefined
          : 'craft_not_in_catalog'
      }
      if (typeof value !== 'string' || !craftTypeForPreference(value)) return 'craft_not_in_catalog'
      if (detectCraftPreference(rawSpan) !== value) return 'craft_not_supported_by_raw_span'
      return
    case 'group_size': {
      if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) return 'group_size_must_be_positive_integer'
      const adultsAndChildren = rawSpan.match(/(\d+)\s*(?:người lớn|nguoi lon)\s*(\d+)\s*(?:trẻ em|tre em)\b/iu)
      if (adultsAndChildren) {
        return Number(adultsAndChildren[1]) + Number(adultsAndChildren[2]) === value
          ? undefined
          : 'group_size_not_supported_by_raw_span'
      }
      const parsed = rawSpan.match(/\b\d+\s*(?:khách|người|bạn|pax|people|guests?)\b/iu)
      if (parsed && Number(parsed[0].match(/\d+/)?.[0]) === value) return undefined
      if (pendingSlot === 'group_size') {
        const bare = rawSpan.trim().match(/^\d+$/)
        if (bare && Number(bare[0]) === value) return undefined
      }
      return 'group_size_not_supported_by_raw_span'
    }
    case 'budget_per_person': {
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 'budget_must_be_positive_number'
      let amount = parseBudgetRange(rawSpan)?.max ?? parseExplicitBudgetAmount(rawSpan)
      if (amount === undefined && pendingSlot === 'budget_per_person') {
        const trimmed = rawSpan.trim()
        if (/^\d[\d.,]*$/.test(trimmed)) {
          const numeric = Number(trimmed.replace(/[.,]/g, ''))
          if (Number.isFinite(numeric) && numeric >= 10000) amount = numeric
        }
      }
      if (amount === undefined) return 'budget_not_explicitly_stated'
      if (/\/\s*(?:người|khách|pax)|mỗi\s*(?:người|khách)|per\s+person/iu.test(rawSpan)) {
        return amount === value ? undefined : 'budget_value_does_not_match_raw_span'
      }
      if (budgetBasis === 'group_total') {
        if (!groupSize) return 'group_total_requires_group_size'
        return Math.round(amount / groupSize) === value ? undefined : 'budget_value_does_not_match_basis'
      }
      return amount === value ? undefined : 'budget_value_does_not_match_raw_span'
    }
    case 'budget_basis':
      if (value !== 'per_person' && value !== 'group_total') return 'invalid_budget_basis'
      if (/\/\s*(?:người|khách|pax)|mỗi\s*(?:người|khách)|per\s+person/iu.test(rawSpan)) {
        return undefined
      }
      if (value === 'group_total' && !/(?:cả đoàn|toàn đoàn|tổng đoàn|cho cả đoàn)/iu.test(rawSpan)) {
        return 'group_total_basis_not_stated'
      }
      if (value === 'per_person' && !/(?:\/\s*(?:người|khách|pax)|mỗi\s*(?:người|khách)|per person)/iu.test(rawSpan)) {
        return 'per_person_basis_not_stated'
      }
      return
    case 'date': {
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return 'invalid_date'
      const parsed = extractTourDate(rawSpan, now)
      if (parsed && parsed === value) return undefined
      return isValidRelativeDateForSpan(value, rawSpan, now) ? undefined : 'date_not_supported_by_raw_span'
    }
    case 'origin': {
      if (typeof value !== 'string' || value.trim().length === 0) return 'origin_must_be_non_empty_text'
      if (isNationalityOrigin(value)) return 'origin_is_nationality'
      const resolvedRaw = resolveHanoiPickupLocation(rawSpan)
      if (resolvedRaw) {
        const resolvedVal = resolveHanoiPickupLocation(value)
        if (normalizeText(rawSpan).includes(normalizeText(value))
          || normalizeText(resolvedRaw.address) === normalizeText(value)
          || resolvedVal?.address === resolvedRaw.address) {
          return undefined
        }
      }
      return normalizeText(rawSpan).includes(normalizeText(value))
        ? undefined
        : 'origin_value_not_supported_by_raw_span'
    }
    case 'duration': {
      if (typeof value !== 'string' || value.trim().length === 0) return `${slot}_must_be_non_empty_text`
      return normalizeText(rawSpan).includes(normalizeText(value))
        ? undefined
        : `${slot}_value_not_supported_by_raw_span`
    }
    case 'interests':
      return Array.isArray(value) && value.length > 0
        && value.every(item => typeof item === 'string' && normalizeText(rawSpan).includes(normalizeText(item)))
        ? undefined
        : 'interests_not_supported_by_raw_span'
    case 'radius': {
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 'radius_must_be_positive_number'
      if (/(?:xa hơn|trên|hơn|ít nhất|tối thiểu|ngoài|từ .+ đến .+|\d+-\d+)\s*\d*.*(?:km|cây số)/iu.test(rawSpan)) {
        return 'unsupported_distance_expression'
      }
      const radius = rawSpan.match(/(\d+(?:[.,]\d+)?)\s*(?:km|kilometers?|cây\s*số)(?![\p{L}])/iu)
      if (!radius) return 'radius_not_supported_by_raw_span'
      return Number(radius[1].replace(',', '.')) === value
        ? undefined
        : 'radius_value_does_not_match_raw_span'
    }
    case 'nearest':
    case 'cheapest':
      if (typeof value !== 'boolean') return `${slot}_must_be_boolean`
      return slot === 'nearest'
        ? /(?:gần nhất|gan nhat|nearest|closest)/iu.test(rawSpan) ? undefined : 'nearest_not_supported_by_raw_span'
        : /(?:rẻ nhất|re nhat|giá thấp nhất|cheapest|lowest price)/iu.test(rawSpan) ? undefined : 'cheapest_not_supported_by_raw_span'
    case 'guide_language':
      return 'guide_language_only_supports_relax'
  }
}

export function validateConversationDelta(
  raw: unknown,
  userText: string,
  recentUserTurns: string[],
  currentState?: AitConversationState,
  now: Date = new Date(),
): ValidatedConversationDelta {
  const accepted: ConversationDelta = {}
  const unsupported: ConversationDelta = {}
  const rejected: RejectedConversationDelta[] = []
  if (!isRecord(raw)) {
    return { accepted, unsupported, rejected: [{ slot: 'craft', reason: 'delta_must_be_object' }] }
  }

  const rawGroup = raw.group_size
  const groupSize = isRecord(rawGroup) && rawGroup.action === 'set' && typeof rawGroup.value === 'number'
    ? rawGroup.value
    : currentState?.group_size
  const rawBasis = raw.budget_basis
  const budgetBasis = isRecord(rawBasis) && rawBasis.action === 'set'
    ? rawBasis.value
    : currentState?.budget_basis

  for (const [key, unknownOperation] of Object.entries(raw)) {
    const slot = key as ConversationDeltaSlot
    if (!slots.includes(slot)) {
      rejected.push({ slot: 'craft', reason: `unknown_slot:${key}` })
      continue
    }
    if (!isRecord(unknownOperation)
      || !['set', 'clear', 'relax'].includes(String(unknownOperation.action))
      || typeof unknownOperation.raw_span !== 'string') {
      rejected.push({ slot, reason: 'malformed_operation' })
      continue
    }
    const operation = unknownOperation as unknown as ConversationDeltaOperation
    if (!isGrounded(operation.raw_span, userText)) {
      rejected.push({ slot, reason: 'raw_span_not_in_latest_user_turn' })
      continue
    }
    if (operation.action === 'set') {
      let acceptedOperation = operation
      if (slot === 'craft') {
        const values = Array.isArray(operation.value)
          ? operation.value
          : typeof operation.value === 'string' ? [operation.value] : []
        const previousCrafts = new Set(
          (currentState?.crafts?.length ? currentState.crafts : currentState?.craft ? [currentState.craft] : [])
            .map(normalizeCraftPreference)
            .filter((value): value is string => Boolean(value)),
        )
        const mentionedCrafts = new Set([
          ...detectAllCraftPreferences(userText),
          ...detectAllCraftPreferences(operation.raw_span),
        ])
        const additiveCue = /(?:^|[^a-z0-9])(?:them|kem|cong|cung|nua|va ca|add|also|plus)(?:[^a-z0-9]|$)/i.test(normalizeText(userText))
        const allPrevious = values.length > 0 && values.every(item => {
          const norm = normalizeCraftPreference(item)
          return Boolean(norm && previousCrafts.has(norm))
        })
        const effectiveValues = !additiveCue && values.length > 1 && !allPrevious
          ? values.filter(item => {
            const norm = normalizeCraftPreference(item)
            return !norm || !previousCrafts.has(norm) || mentionedCrafts.has(norm)
          })
          : values
        const normalized = effectiveValues.map(value => normalizeCraftPreference(value))
        const normalizedCrafts = normalized.filter((value): value is string => Boolean(value))
        const valuesAreGrounded = normalizedCrafts.length === effectiveValues.length
          && normalizedCrafts.every(value =>
            mentionedCrafts.has(value)
            || ((additiveCue || mentionedCrafts.size === 0) && previousCrafts.has(value)),
          )
        if (effectiveValues.length === 0 || valuesAreGrounded) {
          acceptedOperation = {
            ...operation,
            value: Array.isArray(operation.value) ? [...new Set(normalizedCrafts)] : normalizedCrafts[0],
          }
        } else if (effectiveValues.length === 1 && typeof effectiveValues[0] === 'string' && effectiveValues[0].trim().length > 0) {
          const unsupportedValue = normalizeText(operation.raw_span).includes(normalizeText(effectiveValues[0]))
            ? effectiveValues[0]
            : operation.raw_span.trim()
          unsupported.craft = { ...operation, value: unsupportedValue }
          continue
        } else {
          rejected.push({ slot, reason: 'craft_not_in_catalog' })
          continue
        }
      }
      if (slot === 'origin' && typeof acceptedOperation.value === 'string') {
        const resolvedPickup = resolveHanoiPickupLocation(acceptedOperation.raw_span)
          ?? resolveHanoiPickupLocation(acceptedOperation.value)
        if (resolvedPickup) {
          acceptedOperation = { ...acceptedOperation, value: resolvedPickup.address }
        }
      }
      if (slot === 'budget_basis'
        && /\/\s*(?:người|khách|pax)|mỗi\s*(?:người|khách)|per\s+person/iu.test(operation.raw_span)) {
        acceptedOperation = { ...operation, value: 'per_person' }
      }
      if (slot === 'budget_per_person' && typeof operation.value === 'number') {
        // A range ("100-200k") means up to the upper bound; models often send the lower bound or the middle.
        const range = parseBudgetRange(operation.raw_span)
        if (range) {
          const perPerson = /\/\s*(?:người|khách|pax)|mỗi\s*(?:người|khách)|per\s+person/iu.test(operation.raw_span)
            || budgetBasis !== 'group_total'
          const expected = perPerson ? range.max : groupSize ? Math.round(range.max / groupSize) : undefined
          if (expected) acceptedOperation = { ...operation, value: expected }
        }
      }
      const reason = validateSet(slot, acceptedOperation, userText, groupSize, budgetBasis, now, currentState?.pending_slot)
      if (reason) rejected.push({ slot, reason })
      else accepted[slot] = acceptedOperation
      continue
    }
    if (operation.action === 'clear') {
      if (!hasCue(userText, clearCue(slot))) {
        rejected.push({ slot, reason: 'clear_not_explicitly_requested' })
      } else {
        accepted[slot] = operation
      }
      continue
    }
    const aiPromptedSlot = currentState?.pending_slot === slot
    const originWaived = slot === 'origin' && isNoPickupNeeded(userText)
    if (!originWaived && (!relaxCue(userText) || (!aiPromptedSlot && !hasPriorEvidence(slot, recentUserTurns)))) {
      rejected.push({ slot, reason: 'no_matching_prior_user_request' })
    } else {
      accepted[slot] = operation
    }
  }

  return { accepted, unsupported, rejected }
}

function clearStateSlot(state: AitConversationState, slot: ConversationDeltaSlot): void {
  switch (slot) {
    case 'craft':
      delete state.craft
      delete state.crafts
      delete state.craft_no_data
      break
    case 'group_size': delete state.group_size; break
    case 'budget_per_person': delete state.budget_per_person; break
    case 'budget_basis': delete state.budget_basis; break
    case 'date': delete state.date; break
    case 'duration': delete state.date_or_duration; break
    case 'interests': delete state.interests; break
    case 'origin':
      delete state.origin
      delete state.origin_coords
      delete state.origin_clarification_asked
      break
    case 'radius': delete state.radius_km; break
    case 'nearest':
      if (state.ranking_preferences) delete state.ranking_preferences.nearest
      break
    case 'cheapest':
      if (state.ranking_preferences) delete state.ranking_preferences.cheapest
      break
    case 'guide_language': break
  }
}

export function applyConversationDelta(
  current: AitConversationState,
  validation: ValidatedConversationDelta,
  _now: Date,
): AitConversationState {
  const entries = Object.entries(validation.accepted) as Array<[ConversationDeltaSlot, ConversationDeltaOperation]>
  const unsupportedEntries = Object.entries(validation.unsupported) as Array<[ConversationDeltaSlot, ConversationDeltaOperation]>
  if (entries.length === 0 && unsupportedEntries.length === 0) return current

  const next: AitConversationState = {
    ...current,
    dismissed_questions: [...current.dismissed_questions],
    exclusions: {
      villages: [...current.exclusions.villages],
      crafts: [...current.exclusions.crafts],
    },
    ranking_preferences: current.ranking_preferences ? { ...current.ranking_preferences } : undefined,
    relaxed_fields: [...current.relaxed_fields],
    slots: { ...current.slots },
    turn_history: [...current.turn_history],
  }
  const metadataOnlyRelax = entries.every(([slot, operation]) =>
    slot === 'guide_language' && operation.action === 'relax'
  )
  const turn = current.turn_count + (metadataOnlyRelax ? 0 : 1)
  const changed: AitConversationState['slots'] = {}

  for (const [slot, operation] of entries) {
    if (operation.action === 'set') continue
    clearStateSlot(next, slot)
    delete next.slots[slot as ConversationSlotName]
    if (slot === 'budget_per_person') {
      delete next.budget_basis
      delete next.slots.budget_basis
    }
    if (operation.action === 'relax' && !next.relaxed_fields.includes(slot)) {
      next.relaxed_fields.push(slot)
    }
  }

  for (const [slot, operation] of entries) {
    if (operation.action !== 'set') continue
    const value = operation.value
    if (slot === 'budget_basis' && value !== 'group_total' && value !== 'per_person') continue
    switch (slot) {
      case 'craft':
        if (typeof value === 'string') {
          next.craft = value
          next.crafts = [value]
          next.craft_no_data = false
        } else if (Array.isArray(value) && value.every(item => typeof item === 'string')) {
          next.crafts = [...new Set(value)]
          if (next.crafts.length > 0) next.craft = next.crafts[0]
          else delete next.craft
          next.craft_no_data = false
        }
        break
      case 'group_size': if (typeof value === 'number') next.group_size = value; break
      case 'budget_per_person': if (typeof value === 'number') next.budget_per_person = value; break
      case 'budget_basis': if (value === 'group_total' || value === 'per_person') next.budget_basis = value; break
      case 'date': if (typeof value === 'string') next.date = value; break
      case 'duration': if (typeof value === 'string') next.date_or_duration = value; break
      case 'interests': if (Array.isArray(value)) next.interests = value; break
      case 'origin':
        if (typeof value === 'string') {
          const resolved = resolveHanoiPickupLocation(value) ?? resolveHanoiPickupLocation(operation.raw_span)
          if (resolved) {
            next.origin = resolved.address
            next.origin_coords = { lat: resolved.lat, lng: resolved.lng }
          } else {
            next.origin = value
            delete next.origin_coords
          }
          delete next.origin_clarification_asked
        }
        break
      case 'radius': if (typeof value === 'number') next.radius_km = Math.round(value * 10) / 10; break
      case 'nearest':
      case 'cheapest':
      case 'guide_language':
        break
    }
    if (slot === 'nearest' || slot === 'cheapest') {
      next.ranking_preferences = {
        ...next.ranking_preferences,
        [slot]: value as boolean,
      }
    }
    if (slot === 'guide_language') continue
    const stateSlot = slot as ConversationSlotName
    const storedValue = slot === 'radius' && typeof value === 'number'
      ? Math.round(value * 10) / 10
      : value
    const entry = {
      value: storedValue as string | number | boolean | string[],
      raw_span: operation.raw_span.trim(),
      created_turn: turn,
      source_turn: turn,
      source: 'explicit' as const,
    }
    next.slots[stateSlot] = entry
    changed[stateSlot] = entry
    next.relaxed_fields = next.relaxed_fields.filter(field => field !== slot)
  }

  for (const [slot, operation] of unsupportedEntries) {
    if (slot !== 'craft' || operation.action !== 'set' || typeof operation.value !== 'string') continue
    next.craft = operation.value
    next.crafts = [operation.value]
    next.craft_no_data = true
    const entry = {
      value: operation.value,
      raw_span: operation.raw_span.trim(),
      created_turn: turn,
      source_turn: turn,
      source: 'explicit' as const,
    }
    next.slots.craft = entry
    changed.craft = entry
  }

  if (validation.accepted.group_size?.action === 'set'
    && next.budget_basis === 'group_total'
    && next.slots.budget_per_person
    && typeof next.group_size === 'number') {
    const groupTotal = parseExplicitBudgetAmount(next.slots.budget_per_person.raw_span)
    if (groupTotal !== undefined) {
      const perPerson = Math.round(groupTotal / next.group_size)
      next.budget_per_person = perPerson
      next.slots.budget_per_person.value = perPerson
    }
  }

  next.turn_count = turn
  if (!metadataOnlyRelax) {
    next.turn_history = [...next.turn_history, { turn, slots: changed }].slice(-20)
  }
  return next
}
