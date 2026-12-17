import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import { createMatchingSession } from '@/lib/matching/session-service'
import { runLlmTurn, newRequestState } from '@/lib/ai/llm-turn'
import { loadConversationState, saveConversationState } from '@/lib/ai/conversation-store'
import { emptyConversationState } from '@/lib/ait/conversation-state'
import { buildSystemPrompt } from '@/lib/ai/prompt-templates'
import { EMPTY_STATE_UPDATE, installFakeModel, restoreRealClients } from '../helpers/ait-fake-clients'

// Long conversations: a new, different group starts from clean criteria; a correction of the same group keeps the rest.
describe('AIT new request in a long conversation', () => {
  beforeEach(() => demoRepository().reset())
  afterEach(() => restoreRealClients())

  const previous = () => ({
    ...emptyConversationState(), crafts: ['pottery'], craft: 'pottery', group_size: 20, date: '2027-01-05',
    origin: 'Tây Hồ', audience: 'corporate' as const, shown_experience_ids: ['x1'], last_shown_experience_ids: ['x1'], turn_count: 4,
  })

  it('"đoàn khác" clears the old date, pickup, audience and shown cards, and tells the page', async () => {
    const session = await createMatchingSession('agency-001')
    await saveConversationState(session.session_id, previous())
    installFakeModel({
      intent: 'tour_matching',
      new_request: true,
      state_update: { ...EMPTY_STATE_UPDATE, craft: { action: 'set', crafts: ['embroidery'], unsupported_craft: null }, group_size: { action: 'set', value: 8 } },
    })
    const turn = await runLlmTurn(session.session_id, [{ sender: 'Agency', text: 'Làm lại từ đầu nhé, đoàn khác: 8 người muốn thêu' } as any])
    const state = await loadConversationState(session.session_id)
    expect(state).toMatchObject({ crafts: ['embroidery'], group_size: 8 })
    expect(state.date).toBeUndefined()
    expect(state.origin).toBeUndefined()
    expect(state.audience).toBeUndefined()
    expect(state.shown_experience_ids).toEqual([])
    expect(turn.extraction.new_request).toBe(true)
  })

  it('a correction of the same group keeps every other criterion', async () => {
    const session = await createMatchingSession('agency-001')
    await saveConversationState(session.session_id, previous())
    installFakeModel({ intent: 'tour_matching', state_update: { ...EMPTY_STATE_UPDATE, group_size: { action: 'set', value: 25 } } })
    const turn = await runLlmTurn(session.session_id, [{ sender: 'Agency', text: 'À thực ra 25 người thôi' } as any])
    expect(await loadConversationState(session.session_id)).toMatchObject({ crafts: ['pottery'], group_size: 25, date: '2027-01-05', origin: 'Tây Hồ', audience: 'corporate' })
    expect(turn.extraction.new_request).toBeUndefined()
  })

  it('newRequestState keeps only the turn count, and the prompt explains new_request', () => {
    expect(newRequestState(previous())).toEqual({ ...emptyConversationState(), turn_count: 4 })
    expect(buildSystemPrompt()).toContain('A correction of the same group ("thực ra 25 người") is NOT a new request.')
  })
})
