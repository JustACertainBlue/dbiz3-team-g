import { describe, expect, it } from 'vitest'
import { buildSystemPrompt } from '@/lib/ai/prompt-templates'
import { buildTourTurnJsonSchema } from '@/lib/ait/conversation-delta-schema'
import { applyStructuredStateUpdate } from '@/lib/ait/conversation-delta'
import { emptyConversationState } from '@/lib/ait/conversation-state'
import { ALL_CATALOG_CRAFT_ENUMS } from '@/lib/matching/craft-taxonomy'

describe('LLM-structured intent routing and DB craft enum schema', () => {
  it('includes closed catalog crafts, pickup areas, and current Asia/Ho_Chi_Minh date in a compact system prompt (<8KB)', () => {
    const prompt = buildSystemPrompt(undefined, { now: new Date('2026-12-08T02:00:00Z') })
    expect(Buffer.byteLength(prompt, 'utf8')).toBeLessThan(8192)
    expect(prompt).toContain('2026-12-08')
    expect(prompt).toContain('pottery')
    expect(prompt).toContain('Ba Đình')
  })

  it('builds a strict json_schema with closed intent, craft, origin, ranking, and date_expr enums', () => {
    const schema = buildTourTurnJsonSchema(['pottery', 'silk']) as Record<string, any>
    expect(schema.required).toEqual(['intent', 'conversational_reply', 'state_update'])
    expect(schema.properties.intent.enum).toEqual([
      'tour_matching',
      'platform_guidance',
      'out_of_scope',
      'sensitive_or_unavailable',
    ])
    const craftProps = schema.properties.state_update.properties.craft.properties
    expect(craftProps.crafts.items.enum).toEqual(['pottery', 'silk'])
    expect(schema.properties.state_update.properties.ranking_preference.properties.value.enum).toEqual([
      'nearest',
      'cheapest',
      'none',
    ])
  })

  it('applies structured craft updates and marks unsupported crafts cleanly without keyword regexes', () => {
    const now = new Date('2026-12-08T02:00:00Z')
    const base = emptyConversationState()

    const pottery = applyStructuredStateUpdate(base, {
      craft: { action: 'set', crafts: ['pottery'], unsupported_craft: null },
      group_size: { action: 'keep', value: null },
      date: { action: 'keep', expr: null },
      budget: { action: 'keep', amount_vnd: null, scope: 'unspecified' },
      pickup: { status: 'keep', area: null, other_text: null },
      ranking_preference: { action: 'keep', value: 'none' },
      radius_km: { action: 'keep', value: null },
      excluded_crafts: [],
    }, now, ALL_CATALOG_CRAFT_ENUMS)
    expect(pottery.state.crafts).toEqual(['pottery'])
    expect(pottery.state.craft_no_data).toBe(false)

    const unsupported = applyStructuredStateUpdate(pottery.state, {
      craft: { action: 'set', crafts: [], unsupported_craft: 'tò he' },
      group_size: { action: 'keep', value: null },
      date: { action: 'keep', expr: null },
      budget: { action: 'keep', amount_vnd: null, scope: 'unspecified' },
      pickup: { status: 'keep', area: null, other_text: null },
      ranking_preference: { action: 'keep', value: 'none' },
      radius_km: { action: 'keep', value: null },
      excluded_crafts: [],
    }, now, ALL_CATALOG_CRAFT_ENUMS)
    expect(unsupported.state.crafts).toEqual(['tò he'])
    expect(unsupported.state.craft_no_data).toBe(true)
  })
})
