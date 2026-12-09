import { describe, expect, it } from 'vitest'
import { normalizeBudgetVnd } from '@/lib/ait/budget'
import { applyStructuredStateUpdate } from '@/lib/ait/conversation-delta'
import { emptyConversationState } from '@/lib/ait/conversation-state'
import { ALL_CATALOG_CRAFT_ENUMS } from '@/lib/matching/craft-taxonomy'

describe('pure VND budget normalization after structured LLM output', () => {
  it('defaults unspecified scope and per_person scope to per-guest budget', () => {
    expect(normalizeBudgetVnd(200000, 'unspecified', 10)).toEqual({ per_person: 200000, basis: 'per_person' })
    expect(normalizeBudgetVnd(250000, 'per_person', 8)).toEqual({ per_person: 250000, basis: 'per_person' })
  })

  it('divides total scope by group_size and waits when group_size is missing', () => {
    expect(normalizeBudgetVnd(2000000, 'total', 10)).toEqual({ per_person: 200000, basis: 'group_total' })
    expect(normalizeBudgetVnd(2000000, 'total', undefined)).toEqual({ basis: 'group_total' })
  })

  it('recomputes per-person budget when group_size arrives or changes after a total-scope budget', () => {
    const now = new Date('2026-12-08T02:00:00Z')
    const baseUpdate = {
      craft: { action: 'keep', crafts: [], unsupported_craft: null },
      group_size: { action: 'keep', value: null },
      date: { action: 'keep', expr: null },
      budget: { action: 'set', amount_vnd: 3000000, scope: 'total' },
      pickup: { status: 'keep', area: null, other_text: null },
      ranking_preference: { action: 'keep', value: 'none' },
      radius_km: { action: 'keep', value: null },
      excluded_crafts: [],
    }
    const turn1 = applyStructuredStateUpdate(emptyConversationState(), baseUpdate, now, ALL_CATALOG_CRAFT_ENUMS)
    expect(turn1.state.budget_per_person).toBeUndefined()
    expect(turn1.state.budget_amount_raw).toBe(3000000)

    const turn2 = applyStructuredStateUpdate(turn1.state, {
      ...baseUpdate,
      budget: { action: 'keep', amount_vnd: null, scope: 'unspecified' },
      group_size: { action: 'set', value: 15 },
    }, now, ALL_CATALOG_CRAFT_ENUMS)
    expect(turn2.state.group_size).toBe(15)
    expect(turn2.state.budget_per_person).toBe(200000)
  })
})
