import { describe, expect, it } from 'vitest'
import { deterministicBudgetOperation, parseBudgetRange } from '@/lib/ait/budget'
import { validateConversationDelta } from '@/lib/ait/conversation-delta'
import { emptyConversationState } from '@/lib/ait/conversation-state'
import { withDeterministicBudget } from '@/lib/ai/llm-service'

describe('budget ranges written the way Agencies write them', () => {
  it.each([
    ['ngân sách tầm 100-200k', 100000, 200000],
    ['có ngân sách là 100 đến 200k rồi mà', 100000, 200000],
    ['từ 100k tới 200k', 100000, 200000],
    ['100k – 200k một khách', 100000, 200000],
    ['khoảng 1-2 triệu', 1000000, 2000000],
    ['100.000-200.000 đ', 100000, 200000],
    ['200k-100k', 100000, 200000],
  ])('"%s"', (text, min, max) => {
    const range = parseBudgetRange(text)
    expect(range).toMatchObject({ min, max })
    expect(text).toContain(range!.span)
  })

  it('does not read group sizes or dates as money', () => {
    expect(parseBudgetRange('15-20 khách đi ngày 15/12')).toBeUndefined()
    expect(deterministicBudgetOperation('20 khách đi ngày 15/12')).toBeUndefined()
  })

  it('leaves a total for the whole group to the model', () => {
    expect(deterministicBudgetOperation('tổng ngân sách cả đoàn 5 triệu')).toBeUndefined()
  })

  it('uses a single amount only with a budget cue word', () => {
    expect(deterministicBudgetOperation('ngân sách dưới 200k')).toMatchObject({ value: 200000, fromRange: false })
    expect(deterministicBudgetOperation('xưởng 200k')).toBeUndefined()
  })
})

describe('the model cannot lose or distort a budget range', () => {
  const text = '20 khách đi ngày 15/12, ngân sách tầm 100-200k'

  it('normalizes a lower-bound or middle value from the model to the upper bound', () => {
    for (const wrong of [100000, 150000, 200000]) {
      const validation = validateConversationDelta(
        { budget_per_person: { action: 'set', value: wrong, raw_span: '100-200k' } },
        text, [], { ...emptyConversationState(), group_size: 20 },
      )
      expect(validation.rejected).toEqual([])
      expect(validation.accepted.budget_per_person?.value).toBe(200000)
    }
  })

  it('adds the budget when the model omitted it, and replaces a wrong value for a range', () => {
    const added = withDeterministicBudget({ group_size: { action: 'set', value: 20, raw_span: '20 khách' } }, text) as Record<string, any>
    expect(added.budget_per_person).toMatchObject({ value: 200000, raw_span: '100-200k' })
    expect(added.group_size).toBeDefined()
    const replaced = withDeterministicBudget({ budget_per_person: { action: 'set', value: 100000, raw_span: '100-200k' } }, text) as Record<string, any>
    expect(replaced.budget_per_person.value).toBe(200000)
    const validation = validateConversationDelta(added, text, [], { ...emptyConversationState(), group_size: 20 })
    expect(validation.rejected).toEqual([])
    expect(validation.accepted.budget_per_person?.value).toBe(200000)
  })

  it('keeps an explicit clear and does not touch a text without money', () => {
    const clear = { budget_per_person: { action: 'clear', raw_span: 'bỏ ngân sách' } }
    expect(withDeterministicBudget(clear, 'bỏ ngân sách 100-200k đi')).toBe(clear)
    const delta = { craft: { action: 'set', value: ['silk'], raw_span: 'lụa' } }
    expect(withDeterministicBudget(delta, '20 khách làm lụa')).toBe(delta)
  })
})
