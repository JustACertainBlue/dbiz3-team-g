import { describe, expect, it } from 'vitest'
import { isNationalityOrigin, isOriginGroundedInUserText, isUsableOrigin } from '@/lib/ai/grounding'
import { applyStructuredStateUpdate } from '@/lib/ait/conversation-delta'
import { emptyConversationState } from '@/lib/ait/conversation-state'
import { ALL_CATALOG_CRAFT_ENUMS } from '@/lib/matching/craft-taxonomy'

describe('AI grounding and closed pickup enum validation', () => {
  it('a nationality or country is never a starting point', () => {
    for (const origin of ['Ý', 'Italy', 'Pháp', 'France', 'Nhật Bản', 'Hàn Quốc', 'Úc']) {
      expect(isNationalityOrigin(origin), origin).toBe(true)
      expect(isUsableOrigin(origin, `đoàn khách từ ${origin} muốn làm gốm`), origin).toBe(false)
    }
  })

  it('a Hanoi place the user wrote stays usable', () => {
    expect(isUsableOrigin('Hoàn Kiếm', 'xuất phát từ Hoàn Kiếm')).toBe(true)
    expect(isOriginGroundedInUserText('Vạn Phúc', 'gợi ý làng lụa')).toBe(false)
  })

  it('rejects any origin outside the closed Hanoi district enum (such as a nationality)', () => {
    const out = applyStructuredStateUpdate(emptyConversationState(), {
      craft: { action: 'keep', crafts: [], unsupported_craft: null },
      group_size: { action: 'set', value: 12 },
      date: { action: 'keep', expr: null },
      budget: { action: 'keep', amount_vnd: null, scope: 'unspecified' },
      pickup: { status: 'specified', area: 'Ý', other_text: null },
      ranking_preference: { action: 'keep', value: 'none' },
      radius_km: { action: 'keep', value: null },
      excluded_crafts: [],
    }, new Date('2026-11-25T03:00:00Z'), ALL_CATALOG_CRAFT_ENUMS)
    expect(out.state.origin).toBeUndefined()
    expect(out.errors).toContain('pickup_area_not_in_closed_list')
  })
})
