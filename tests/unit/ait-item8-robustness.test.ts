import { describe, expect, it } from 'vitest'
import { splitClauses, splitSentences } from '@/lib/ai/sentences'
import { sanitizeTourMatchingIntro } from '@/lib/ai/postcheck'
import { sanitizeUnsupportedFollowUpQuestions, emptyConversationState, mergeConversationState } from '@/lib/ait/conversation-state'
import { detectWaivers } from '@/lib/ai/llm-service'
import { craftSuggestionTargets, pastDateNotice } from '@/lib/ai/turn-guards'
import { preCheckTurn } from '@/lib/ai/turn-validators'
import { buildRelaxationSuggestions } from '@/lib/matching/recommendation-service'

// ROB-06: a dot or comma between digits is part of the number, never a sentence boundary.
describe('ROB-06 | numbers are not cut at "." or ","', () => {
  it('splitSentences keeps 1.500.000 whole and still splits real sentences', () => {
    expect(splitSentences('ngân sách 1.500.000')).toEqual(['ngân sách 1.500.000'])
    expect(splitSentences('Ngân sách 1.500.000 đồng. Đoàn 20 khách!').map(s => s.trim()))
      .toEqual(['Ngân sách 1.500.000 đồng.', 'Đoàn 20 khách!'])
  })
  it('splitClauses keeps 1.500.000 and 1,5 triệu whole', () => {
    expect(splitClauses('ngân sách 1.500.000, không cần ngày')).toEqual(['ngân sách 1.500.000', ' không cần ngày'])
    expect(splitClauses('khoảng 1,5 triệu')).toEqual(['khoảng 1,5 triệu'])
  })
  it('the tour-matching intro keeps the whole amount', () => {
    // The amount is the customer's own budget; an amount nobody gave is dropped (test session 15/12).
    const state = { ...emptyConversationState(), budget_per_person: 1_500_000 }
    expect(sanitizeTourMatchingIntro('Mình ghi nhận ngân sách 1.500.000 đồng mỗi khách.', state, true))
      .toBe('Mình ghi nhận ngân sách 1.500.000 đồng mỗi khách.')
  })
  it('removing an unsupported question does not cut the amount in the other sentences', () => {
    expect(sanitizeUnsupportedFollowUpQuestions('Ngân sách 1.500.000 đồng đã ghi nhận. Bạn có cần khách sạn không?'))
      .toContain('1.500.000')
  })
  it('a waiver clause next to an amount is still read', () => {
    expect(detectWaivers('ngân sách 1.500.000, không cần ngày cụ thể').date).toBe(true)
  })
})

// INP-07: system-written texts follow the language of the Agency's message.
describe('INP-07 | system-written texts follow the Agency language', () => {
  const now = new Date('2026-12-09T03:00:00Z')
  it('past date notice', () => {
    expect(pastDateNotice('group of 15 on 10/10/2026', now, false)).toBe('The date 10/10/2026 has already passed. Please choose a date from today onward.')
    expect(pastDateNotice('đoàn 15 ngày 10/10/2026', now)).toContain('đã qua')
  })
  it('pre-check notices', () => {
    expect(preCheckTurn('book it for me', false)?.reply).toMatch(/^I cannot book/)
    expect(preCheckTurn('0 khách')?.reply).toContain('Số khách không hợp lệ')
  })
  it('the relaxation prompt', async () => {
    const en = await buildRelaxationSuggestions([], {}, { language: 'English' })
    expect(en.conversation_prompt).toMatch(/^No verified workshop fits/)
    expect(en.conversation_prompt).not.toMatch(/\d+\/100|score/i)
    const cap = await buildRelaxationSuggestions([], { group_size: 200 }, { largest_group_size: 16, language: 'English' })
    expect(cap.conversation_prompt).toContain('largest group')
  })
})

// SOFT-06: a craft with no data is answered alone, never with the previous craft's candidates.
describe('SOFT-06 | a craft with no data does not keep the previous craft', () => {
  it('"thử làm tò he" after pottery: the targets are tò he only', () => {
    let state = mergeConversationState(emptyConversationState(), 'làm gốm', { craft_preference: 'pottery' }, new Date())
    expect(craftSuggestionTargets(state)).toEqual(['pottery'])
    state = mergeConversationState(state, 'thử làm tò he nữa', {}, new Date())
    expect(state.craft_no_data).toBe(true)
    expect(state.crafts).toEqual(['tò he'])
    expect(craftSuggestionTargets(state)).toEqual(['tò he'])
  })
  it('water puppetry, then a craft with no data', () => {
    let state = mergeConversationState(emptyConversationState(), 'muốn xem múa rối nước', { craft_preference: 'water puppetry' }, new Date())
    expect(craftSuggestionTargets(state)).toEqual(['water puppetry'])
    state = mergeConversationState(state, 'thử làm tò he', {}, new Date())
    expect(craftSuggestionTargets(state)).toEqual(['tò he'])
  })
  it('a supported craft afterwards clears the no-data flag', () => {
    let state = mergeConversationState(emptyConversationState(), 'làm tò he', {}, new Date())
    state = mergeConversationState(state, 'đổi sang làm gốm', { craft_preference: 'pottery' }, new Date())
    expect(state.craft_no_data).toBe(false)
    expect(craftSuggestionTargets(state)).toEqual(['pottery'])
  })
})
