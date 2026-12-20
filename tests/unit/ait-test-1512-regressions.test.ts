// The test session of 15/12: each case below went wrong there.
import { describe, expect, it } from 'vitest'
import { extractTourDate } from '@/lib/ai/tour-date'
import { applyStructuredStateUpdate } from '@/lib/ait/conversation-delta'
import { emptyConversationState } from '@/lib/ait/conversation-state'
import { quickRefinement } from '@/lib/ait/quick-refinement'
import { deltaReply } from '@/lib/ait/turn-delta'
import { isQuestionOnly, saysNewRequest } from '@/lib/ai/llm-turn'
import { hasUnknownAmount } from '@/lib/ai/postcheck'
import { requirementReason } from '@/lib/matching/recommendation-service'
import { withArrivedReasons } from '@/app/ai-matching/matching-view'
import { recommendationCardView } from '@/app/ai-matching/card-view'
import { ALL_CATALOG_CRAFT_ENUMS } from '@/lib/matching/craft-taxonomy'

const tue15 = new Date('2026-12-15T03:00:00Z')

describe('dates are read from the customer words', () => {
  it('resolves the three phrases that went wrong', () => {
    expect(extractTourDate('thứ 7 tuần sau', tue15)).toBe('2026-12-26')
    expect(extractTourDate('ngày mai', tue15)).toBe('2026-12-16')
    expect(extractTourDate('cuối tuần này', tue15)).toBe('2026-12-19')
    expect(extractTourDate('thứ 7 tuần tới', tue15)).toBe('2026-12-26')
  })
  it('does not read the place name Mai Khê as tomorrow', () => {
    expect(extractTourDate('đi Mai Khê', tue15)).toBeUndefined()
  })
  it('lets the phrase win over a wrong model date', () => {
    const state = { ...emptyConversationState(), crafts: ['pottery'], craft: 'pottery' }
    const wrong = { date: { action: 'set', expr: { kind: 'absolute', date: '2026-12-27' } } }
    const out = applyStructuredStateUpdate(state, wrong, tue15, ALL_CATALOG_CRAFT_ENUMS, { latestUserText: 'thứ 7 tuần sau nhé' })
    expect(out.state.date).toBe('2026-12-26')
  })
})

describe('the model cannot invent a ranking wish', () => {
  it('ignores "nearest" when the customer did not ask for it', () => {
    const out = applyStructuredStateUpdate(emptyConversationState(), { ranking_preference: { action: 'set', value: 'nearest' } }, tue15, ALL_CATALOG_CRAFT_ENUMS, { latestUserText: 'đoàn 30 học sinh tiểu học muốn làm gốm' })
    expect(out.state.ranking_preferences).toBeUndefined()
  })
  it('keeps "nearest" when the customer said it', () => {
    const out = applyStructuredStateUpdate(emptyConversationState(), { ranking_preference: { action: 'set', value: 'nearest' } }, tue15, ALL_CATALOG_CRAFT_ENUMS, { latestUserText: 'chỗ nào gần nhất?' })
    expect(out.state.ranking_preferences).toEqual({ nearest: true })
  })
})

describe('context is kept', () => {
  it('switching language or asking a question is not a new request', () => {
    expect(saysNewRequest('Can you show me in English?')).toBe(false)
    expect(saysNewRequest('Sao gợi ý xưởng đầu tiên?')).toBe(false)
    expect(saysNewRequest('làm lại cho đoàn khác nhé')).toBe(true)
  })
  it('a question about the shown cards does not search again', () => {
    expect(isQuestionOnly('Sao gợi ý xưởng đầu tiên?')).toBe(true)
    expect(isQuestionOnly('Gốm Bát Tràng có gì đặc biệt?')).toBe(true)
    expect(isQuestionOnly('còn chỗ nào khác không?')).toBe(false)
  })
})

describe('refinements', () => {
  it('reads budget / group size / date-only messages without the model', () => {
    expect(quickRefinement('dưới 300k thôi', tue15)).toEqual({ budget: { action: 'set', amount_vnd: 300000, scope: 'per_person' } })
    expect(quickRefinement('đổi sang 30 người', tue15)).toEqual({ group_size: { action: 'set', value: 30 } })
    expect(quickRefinement('thứ 7 tuần sau nhé', tue15)).toEqual({})
    expect(quickRefinement('gốm dưới 300k', tue15)).toBeNull()
    expect(quickRefinement('Sao gợi ý xưởng đầu tiên?', tue15)).toBeNull()
  })
  it('answers a price change by naming only the price', () => {
    const before = { ...emptyConversationState(), crafts: ['pottery'], craft: 'pottery', group_size: 30 }
    const after = { ...before, budget_per_person: 300000 }
    expect(deltaReply(before, after)).toBe('Mình đã cập nhật: ngân sách tối đa 300.000 ₫/người.')
  })
})

describe('no invented numbers, no internal scores', () => {
  it('drops a sentence with an amount the customer never gave', () => {
    expect(hasUnknownAmount('Có xưởng giá 40k phù hợp.', 50000)).toBe(true)
    expect(hasUnknownAmount('Trong ngân sách 50k của bạn.', 50000)).toBe(false)
  })
})

describe('why it fits', () => {
  const profile = {
    hard_constraints: { group_size: 30, max_budget_per_person: 300000 },
    matching_attributes: [{ type: 'craft_preference', value: 'pottery' }],
  }
  const item = { experience_id: 'e1', craft_type: 'Ceramics', price_per_person: 250000, max_participants: 40, duration_minutes: 90 }
  it('ties the card to what was asked, without the model', () => {
    const reason = requirementReason(item, profile, { audience: 'primary_students' })
    expect(reason).toContain('gốm bạn tìm')
    expect(reason).toContain('trong ngân sách 300.000 ₫')
    expect(reason).toContain('đủ cho đoàn 30 người')
    expect(reason).toContain('vừa sức học sinh tiểu học')
    expect(reason).not.toMatch(/gần|km/)
  })
  it('a model reason replaces the instant one instead of piling up', () => {
    const waiting = recommendationCardView({ experience_id: 'e1', provider_id: 'p1', explanation: '', fit_reason: 'Đúng nghề gốm bạn tìm.' })
    expect(waiting.why).toBe('Đúng nghề gốm bạn tìm.')
    const [card] = withArrivedReasons([{ experience_id: 'e1', explanation: '', fit_reason: 'Đúng nghề gốm bạn tìm.' }], { e1: 'Học sinh được tự nặn gốm.' })!
    expect(recommendationCardView({ ...card, provider_id: 'p1' }).why).toBe('Học sinh được tự nặn gốm.')
  })
})

describe('card details', () => {
  it('shows no empty bullet', () => {
    const view = recommendationCardView({ experience_id: 'e1', provider_id: 'p1', card: { tags: [], distance: '', highlights: ['Nặn gốm', ' - ', '', '•'] } as any })
    expect(view.highlights).toEqual(['Nặn gốm'])
  })
})
