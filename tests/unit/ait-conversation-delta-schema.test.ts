import { describe, expect, it } from 'vitest'
import { buildTourTurnJsonSchema } from '@/lib/ait/conversation-delta-schema'

describe('AIT structured state schema', () => {
  it('uses explicit pickup statuses instead of origin clear/waive actions', () => {
    const schema = buildTourTurnJsonSchema(['pottery']) as {
      properties: {
        state_update: {
          properties: Record<string, {
            properties?: Record<string, { enum?: string[] }>
          }>
        }
      }
    }
    const stateUpdate = schema.properties.state_update.properties

    expect(stateUpdate.origin).toBeUndefined()
    expect(stateUpdate.pickup?.properties?.status?.enum).toEqual([
      'keep',
      'specified',
      'not_needed',
      'unknown',
      'removed',
    ])
  })

  it('uses distinct remove/flexible actions and one none value for ranking', () => {
    const schema = buildTourTurnJsonSchema(['pottery']) as {
      properties: {
        state_update: {
          properties: Record<string, {
            properties?: Record<string, { enum?: string[] }>
          }>
        }
      }
    }
    const slots = schema.properties.state_update.properties

    expect(slots.craft?.properties?.action?.enum).toEqual(['keep', 'set', 'remove', 'flexible'])
    expect(slots.ranking_preference?.properties?.action?.enum).toEqual(['keep', 'set'])
    expect(slots.ranking_preference?.properties?.value?.enum).toEqual(['nearest', 'cheapest', 'none'])
  })
})
