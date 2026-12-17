import { afterEach, describe, expect, it } from 'vitest'
import { applyIntentProfileUpdate, evidenceSupported } from '@/lib/ait/intent-profile'
import { applyStructuredStateUpdate } from '@/lib/ait/conversation-delta'
import { applyConversationState, emptyConversationState, normalizeConversationState } from '@/lib/ait/conversation-state'
import { buildTourTurnJsonSchema } from '@/lib/ait/conversation-delta-schema'
import { ConversationalAiService } from '@/lib/ai/llm-service'
import { EMPTY_STATE_UPDATE, installFakeModel, restoreRealClients } from '../helpers/ait-fake-clients'

const NOW = new Date('2026-12-12T03:00:00Z')
const set = (fields: Record<string, unknown>) => ({ action: 'set', audience: null, purpose: null, experience_kinds: [], source: 'explicit', evidence: null, ...fields })

describe('intent profile', () => {
  afterEach(() => restoreRealClients())

  it('accepts inferred audience only with evidence the customer actually wrote (accent-insensitive)', () => {
    expect(evidenceSupported('đoàn học sinh tiểu học', 'Tôi muốn trải nghiệm dành cho doan hoc sinh tieu hoc')).toBe(true)
    expect(evidenceSupported('trẻ em', 'Đoàn 20 khách muốn làm gốm')).toBe(false)
    const guessed = applyIntentProfileUpdate({}, set({ audience: 'families_with_kids', source: 'inferred', evidence: 'trẻ em' }), 'Đoàn 20 khách muốn làm gốm')
    expect(guessed).toEqual({ profile: {}, errors: ['intent_profile_evidence_missing'] })
  })

  it('fills the activity kind from the audience when the customer did not say it, and lets a stated kind win', () => {
    const pupils = applyIntentProfileUpdate({}, set({ audience: 'primary_students' }), undefined).profile
    expect(pupils).toEqual({ audience: 'primary_students', experience_types: ['hands_on'], experience_types_defaulted: true })
    const watchOnly = applyIntentProfileUpdate(pupils, set({ experience_kinds: ['tour_only'] }), undefined).profile
    expect(watchOnly).toEqual({ audience: 'primary_students', experience_types: ['tour_only'] })
    expect(applyIntentProfileUpdate(watchOnly, { action: 'clear' }, undefined).profile).toEqual({})
    expect(applyIntentProfileUpdate(watchOnly, set({ audience: 'aliens' }), undefined).profile).toEqual(watchOnly)
  })

  it('stores the profile in state, keeps it across turns, and maps kinds to experience categories for matching', () => {
    const first = applyStructuredStateUpdate(emptyConversationState(), {
      ...EMPTY_STATE_UPDATE,
      group_size: { action: 'set', value: 40 },
      intent_profile: set({ audience: 'primary_students', purpose: 'education', source: 'inferred', evidence: 'học sinh tiểu học' }),
    }, NOW, ['pottery'], { userText: 'Đoàn học sinh tiểu học khoảng 40 em' })
    expect(first.errors).toEqual([])
    expect(first.state).toMatchObject({ audience: 'primary_students', purpose: 'education', experience_types: ['hands_on'], group_size: 40 })

    const second = applyStructuredStateUpdate(first.state, {
      ...EMPTY_STATE_UPDATE,
      craft: { action: 'set', crafts: ['pottery'], unsupported_craft: null },
    }, NOW, ['pottery'], { userText: 'Các em thích nặn đất' })
    expect(second.state).toMatchObject({ audience: 'primary_students', experience_types: ['hands_on'], crafts: ['pottery'] })
    expect(normalizeConversationState(JSON.parse(JSON.stringify(second.state)))).toMatchObject({ audience: 'primary_students', experience_types: ['hands_on'], experience_types_defaulted: true })
    expect(applyConversationState({}, second.state).experience_types).toEqual(['Workshop/Hands-on', 'Combo'])
  })

  it('offers intent_profile and referenced_card in the schema without making them required', () => {
    const schema = buildTourTurnJsonSchema(['pottery']) as any
    expect(schema.properties.referenced_card).toBeDefined()
    expect(schema.properties.state_update.properties.intent_profile.properties.audience.enum).toContain('primary_students')
    expect(schema.properties.state_update.required).not.toContain('intent_profile')
  })

  it('resolves "the second one" to the card shown second and gives the model the shown cards', async () => {
    const runChat = installFakeModel({ intent: 'tour_matching', referenced_card: 2, state_update: EMPTY_STATE_UPDATE })
    const state = { ...emptyConversationState(), crafts: ['pottery'], last_shown_experience_ids: ['exp-a', 'exp-b', 'exp-c'] }
    const result = await ConversationalAiService.processConversation([{ sender: 'Agency', text: 'Cái thứ hai ở xa không?' }], { now: () => NOW, state })
    expect(result.referenced_experience_id).toBe('exp-b')
    const stateMessage = runChat.mock.calls[0][0].find(message => message.content.startsWith('Current state JSON'))
    expect(JSON.parse(stateMessage!.content.replace('Current state JSON: ', '')).shown_cards).toHaveLength(3)

    installFakeModel({ intent: 'tour_matching', referenced_card: 9, state_update: EMPTY_STATE_UPDATE })
    const outOfRange = await ConversationalAiService.processConversation([{ sender: 'Agency', text: 'Cái thứ chín?' }], { now: () => NOW, state })
    expect(outOfRange.referenced_experience_id).toBeUndefined()
  })
})
