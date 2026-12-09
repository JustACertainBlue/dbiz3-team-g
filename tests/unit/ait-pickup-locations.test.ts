import { describe, expect, it } from 'vitest'
import {
  HANOI_PICKUP_LOCATIONS,
  HANOI_PICKUP_NAMES,
  coordinatesForVillage,
  estimateDistanceKm,
  findPickupLocationByName,
} from '@/lib/ai/pickup-locations'
import { applyStructuredStateUpdate } from '@/lib/ait/conversation-delta'
import { emptyConversationState } from '@/lib/ait/conversation-state'
import { ALL_CATALOG_CRAFT_ENUMS } from '@/lib/matching/craft-taxonomy'

describe('Hanoi closed pickup list, coordinate lookup, and structured pickup updates', () => {
  it('provides closed district names and exact coordinate lookup for the LLM enum', () => {
    expect(HANOI_PICKUP_NAMES).toContain('Ba Đình')
    expect(HANOI_PICKUP_NAMES).toContain('Phố cổ')
    expect(HANOI_PICKUP_LOCATIONS.length).toBe(HANOI_PICKUP_NAMES.length)

    expect(findPickupLocationByName('Ba Đình')).toMatchObject({ address: 'Ba Đình' })
    expect(findPickupLocationByName('Phố cổ')).toMatchObject({ address: 'Phố cổ' })
    expect(findPickupLocationByName('ba dinh')).toBeUndefined()
  })

  it('stores coordinates and distinguishes unknown, not-needed, and removed pickup states', () => {
    const now = new Date('2026-12-08T02:00:00Z')
    const emptyUpdate = {
      craft: { action: 'keep', crafts: [], unsupported_craft: null },
      group_size: { action: 'keep', value: null },
      date: { action: 'keep', expr: null },
      budget: { action: 'keep', amount_vnd: null, scope: 'unspecified' },
      pickup: { status: 'keep', area: null, other_text: null },
      ranking_preference: { action: 'keep', value: 'none' },
      radius_km: { action: 'keep', value: null },
      excluded_crafts: [],
    }

    const baDinh = applyStructuredStateUpdate(emptyConversationState(), {
      ...emptyUpdate,
      pickup: { status: 'specified', area: 'Ba Đình', other_text: null },
    }, now, ALL_CATALOG_CRAFT_ENUMS)
    expect(baDinh.state.origin).toBe('Ba Đình')
    expect(baDinh.state.origin_coords?.lat).toBeCloseTo(21.0352, 2)

    const other = applyStructuredStateUpdate(baDinh.state, {
      ...emptyUpdate,
      pickup: { status: 'unknown', area: null, other_text: 'khu trung tâm' },
    }, now, ALL_CATALOG_CRAFT_ENUMS)
    expect(other.pickupAmbiguous).toBe(true)
    expect(other.state.origin).toBeUndefined()

    const waived = applyStructuredStateUpdate(baDinh.state, {
      ...emptyUpdate,
      pickup: { status: 'not_needed', area: null, other_text: null },
    }, now, ALL_CATALOG_CRAFT_ENUMS)
    expect(waived.state.origin).toBeUndefined()
    expect(waived.state.relaxed_fields).toContain('origin')

    const removed = applyStructuredStateUpdate(baDinh.state, {
      ...emptyUpdate,
      pickup: { status: 'removed', area: null, other_text: null },
    }, now, ALL_CATALOG_CRAFT_ENUMS)
    expect(removed.state.origin).toBeUndefined()
    expect(removed.state.relaxed_fields).not.toContain('origin')
  })

  it('rejects contradictory pickup status and location fields', () => {
    const outcome = applyStructuredStateUpdate(emptyConversationState(), {
      craft: { action: 'keep', crafts: [], unsupported_craft: null },
      group_size: { action: 'keep', value: null },
      date: { action: 'keep', expr: null },
      budget: { action: 'keep', amount_vnd: null, scope: 'unspecified' },
      pickup: { status: 'not_needed', area: 'Ba Đình', other_text: null },
      ranking_preference: { action: 'keep', value: 'none' },
      radius_km: { action: 'keep', value: null },
      excluded_crafts: [],
    }, new Date('2026-12-08T02:00:00Z'), ALL_CATALOG_CRAFT_ENUMS)

    expect(outcome.state.origin).toBeUndefined()
    expect(outcome.errors).toContain('pickup_not_needed_cannot_include_location')
  })

  it('computes distinct non-zero distances from Hanoi pickup points to villages', () => {
    const baDinh = findPickupLocationByName('Ba Đình')!
    const phoCo = findPickupLocationByName('Phố cổ')!
    const batTrang = coordinatesForVillage('Làng gốm Bát Tràng')!
    const vanPhuc = coordinatesForVillage('Làng lụa Vạn Phúc')!

    expect(estimateDistanceKm(phoCo, batTrang)).toBeLessThan(estimateDistanceKm(baDinh, batTrang))
    expect(estimateDistanceKm(baDinh, vanPhuc)).toBeGreaterThan(5)
  })
})
