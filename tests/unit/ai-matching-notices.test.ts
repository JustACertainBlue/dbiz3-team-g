import { describe, expect, it } from 'vitest'
import { matchingNotices } from '@/app/ai-matching/matching-view'
import { ADDITIONAL_SUGGESTION_INSTRUCTION } from '@/app/ai-matching/suggestion-prompt'

const INTERNAL_TERMS = /quota|lấp|thẻ|không thay bằng|không thêm hoạt động/i

describe('matchingNotices speaks to the Agency in plain words', () => {
  it('describes a craft shortfall with the real count and no internal terms', () => {
    const notices = matchingNotices(
      { craft_shortfalls: ['làm nón lá'] },
      [{ craft_label: 'làm nón lá' }, { craft_label: 'làm nón lá' }],
    )
    expect(notices).toEqual(['Với nghề làm nón lá, hiện có 2 lựa chọn phù hợp và mình đã đưa hết lên đây.'])
    expect(notices.join(' ')).not.toMatch(INTERNAL_TERMS)
  })

  it('leaves the shortfall out when the Agency asked about one selected experience', () => {
    expect(matchingNotices({ craft_shortfalls: ['làm nón lá'] }, [{ craft_label: 'làm nón lá' }], { selectedExperience: true })).toEqual([])
  })

  it('keeps missing-craft, nearest and same-day notes natural', () => {
    const notices = matchingNotices({
      missing_crafts: ['thêu tay', 'đúc đồng'],
      expanded_by_nearest: true,
      same_day_combination: 'unconfirmed',
    })
    expect(notices[0]).toBe('Hiện chưa có xưởng nào cho nghề thêu tay và đúc đồng phù hợp với yêu cầu của đoàn.')
    expect(notices).toHaveLength(3)
    expect(notices.join(' ')).not.toMatch(INTERNAL_TERMS)
  })

  it('returns nothing for a plain result', () => {
    expect(matchingNotices({ craft_shortfalls: [], missing_crafts: [] })).toEqual([])
  })
})

describe('selected-experience instruction', () => {
  it('asks for a positive description and forbids internal rule talk', () => {
    expect(ADDITIONAL_SUGGESTION_INSTRUCTION).toMatch(/instead of opening with a negative/i)
    expect(ADDITIONAL_SUGGESTION_INSTRUCTION).toMatch(/Never mention internal rules, card counts, quotas/i)
  })
})
