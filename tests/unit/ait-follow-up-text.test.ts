import { describe, expect, it } from 'vitest'
import {
  fallbackFollowUpText,
  followUpFieldsForProfile,
  resolveFollowUpText,
  validateFollowUpText,
} from '@/lib/ai/follow-up-text'
import { emptyConversationState } from '@/lib/ait/conversation-state'

describe('AIT follow-up text', () => {
  it('does not request more information when group size, date, budget and craft are known', () => {
    const state = {
      ...emptyConversationState(),
      group_size: 15,
      date: '2026-12-12',
      budget_per_person: 300000,
      craft: 'pottery',
      crafts: ['pottery'],
    }

    expect(followUpFieldsForProfile({
      hard_constraints: {
        group_size: 15,
        target_date_or_range: { start_date: '2026-12-12' },
        max_budget_per_person: 300000,
      },
    }, state)).toEqual({ missing: [], known: ['group_size', 'date', 'budget', 'craft'] })
  })

  it('builds text only from missing group size and date, not the known budget or craft', () => {
    const result = followUpFieldsForProfile({
      hard_constraints: { max_budget_per_person: 300000 },
    }, {
      ...emptyConversationState(),
      budget_per_person: 300000,
      craft: 'pottery',
      crafts: ['pottery'],
    })

    expect(result.missing).toEqual(['group_size', 'date'])
    expect(validateFollowUpText('Nếu bạn cho mình biết số khách và ngày đi, mình sẽ lọc sát hơn.', result))
      .toBe(true)
    expect(validateFollowUpText('Bạn có muốn tham gia workshop nặn gốm không?', result))
      .toBe(false)
  })

  it('rejects a response that mentions a known field or asks about a workshop', () => {
    const fields = {
      missing: ['date'] as const,
      known: ['group_size', 'budget', 'craft'] as const,
    }
    expect(validateFollowUpText('Bạn đi ngày nào và có bao nhiêu khách?', fields)).toBe(false)
    expect(validateFollowUpText('Bạn muốn tham gia workshop nào vào ngày đi?', fields)).toBe(false)
  })

  it('rejects English follow-up copy for a Vietnamese turn and uses Vietnamese fallback', async () => {
    const fields = {
      missing: ['group_size', 'date'] as const,
      known: ['budget', 'craft'] as const,
    }

    expect(validateFollowUpText('Please share group size and travel date.', fields)).toBe(false)
    await expect(resolveFollowUpText(fields, [], async () =>
      'Please share group size and travel date.', 'Vietnamese'))
      .resolves.toMatch(/số khách.*ngày đi/i)
  })

  it('uses a non-repeating fallback when the LLM text is invalid or unavailable', () => {
    const fields = {
      missing: ['group_size', 'date'] as const,
      known: ['budget', 'craft'] as const,
    }
    const previous = ['Nếu bạn cho mình biết số khách và ngày đi, mình sẽ lọc sát hơn.']

    const fallback = fallbackFollowUpText(fields, previous)
    expect(fallback).toContain('số khách')
    expect(fallback).toContain('ngày đi')
    expect(fallback).not.toContain('ngân sách')
    expect(fallback).not.toBe(previous[0])
  })

  it('rejects invalid LLM text and falls back when generation fails', async () => {
    const fields = {
      missing: ['group_size', 'date'] as const,
      known: ['budget', 'craft'] as const,
    }

    await expect(resolveFollowUpText(fields, [], async () =>
      'Bạn có muốn tham gia workshop gốm và chia sẻ ngân sách không?'))
      .resolves.toBe(fallbackFollowUpText(fields))
    await expect(resolveFollowUpText(fields, [], async () => {
      throw new Error('optional generation unavailable')
    })).resolves.toBe(fallbackFollowUpText(fields))
  })
})
