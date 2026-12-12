import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { scoreTurn, tally } from '../eval/parse-eval-score'
import { emptyConversationState } from '@/lib/ait/conversation-state'
import { ALL_CATALOG_CRAFT_ENUMS } from '@/lib/matching/craft-taxonomy'
import { HANOI_PICKUP_NAMES } from '@/lib/ai/pickup-locations'

describe('parse eval scoring', () => {
  it('passes matching slots, fails wrong ones and marks future slots pending', () => {
    const state = { ...emptyConversationState(), crafts: ['pottery'], group_size: 20, ranking_preferences: { nearest: true } }
    const outcome = scoreTurn({ intent: 'tour_matching', state }, {
      intent: 'tour_matching', crafts: ['pottery'], group_size: 25, nearest: true, audience: 'primary_students',
    })
    expect(outcome).toEqual({ intent: 'pass', crafts: 'pass', group_size: 'fail', nearest: 'pass', audience: 'pending' })
  })

  it('checks resets through absent slots and tallies them as reset', () => {
    const state = { ...emptyConversationState(), date: '2026-12-20' }
    const outcome = scoreTurn({ state }, { absent: ['date', 'group_size'] })
    expect(outcome).toEqual({ 'absent:date': 'fail', 'absent:group_size': 'pass' })
    expect(tally([outcome]).reset).toEqual({ pass: 1, fail: 1, pending: 0 })
  })

  it('golden set is well formed: unique ids, known crafts and pickup names, 15 multi-turn scenarios', () => {
    const golden = JSON.parse(readFileSync(join(__dirname, '../eval/parse-golden.json'), 'utf8'))
    const ids = golden.cases.map((c: any) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(golden.cases.length).toBeGreaterThanOrEqual(60)
    expect(golden.cases.filter((c: any) => c.tags.includes('multi_turn')).length).toBe(15)
    for (const item of golden.cases) {
      for (const turn of item.turns) {
        for (const craft of [...(turn.expect.crafts ?? []), ...(turn.expect.excluded_crafts ?? [])]) expect(ALL_CATALOG_CRAFT_ENUMS).toContain(craft)
        if (turn.expect.origin) expect(HANOI_PICKUP_NAMES).toContain(turn.expect.origin)
        if (turn.expect.date) expect(turn.expect.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      }
    }
  })
})
