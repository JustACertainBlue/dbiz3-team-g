// T006 (H6b, Entry 154; H19, Entry 168): end to end, a Booking after Close never touches the Closed Chat; its message opens a new
// Active chat of the pair (source Booking, decision Q1), and a later Explore handoff reuses that one (FR-001: one Active per pair).
import { beforeEach, describe, expect, it } from 'vitest'
import { closeChat } from '@/lib/iac/chat-service'
import { createChatHandoff } from '@/lib/demo/commercial-handoff-service'
import { createBooking } from '@/lib/booking/create-booking'
import { SEED_NOW } from '@/lib/booking/clock'
import { AGENCY, AGENCY_ID, DEMO_PROVIDER, EXPERIENCE, PROVIDER, PROVIDER_ID, activePairChats, repo } from '../unit/iac-fixtures'

const body = (sourceChat: string) => ({
  experience_id: EXPERIENCE, agency_id: AGENCY_ID, start_at: '2026-10-12T09:00:00+07:00', duration: 60, group_size: 10,
  agreed_price: 2000000, source_chat_session_id: sourceChat,
  booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } },
})

describe('T006 | Close then Booking (C8)', () => {
  beforeEach(() => repo().reset())

  it('the Closed Chat is untouched; the booking message opens a new Active chat, which Explore later reuses', async () => {
    const handoff = await createChatHandoff(AGENCY, EXPERIENCE)
    await closeChat(PROVIDER, handoff.chat_session_id, { closeReason: 'Chuyển sang đặt chỗ' })
    const closedRow = JSON.stringify(repo().find('chat_sessions', c => c.chat_session_id === handoff.chat_session_id))
    const closedMessages = JSON.stringify(repo().all('chat_messages').filter(m => m.chat_session_id === handoff.chat_session_id))

    const updatesBefore = repo().all('chat_messages').filter(m => m.message_kind === 'Booking Update').length // seed has one
    const created = await createBooking(DEMO_PROVIDER, body(handoff.chat_session_id), { now: () => new Date(SEED_NOW) }) as { booking_id?: string; booking?: { booking_id: string } }
    expect(repo().all('chat_messages').filter(m => m.message_kind === 'Booking Update')).toHaveLength(updatesBefore + 1)
    const [fresh] = activePairChats(AGENCY_ID, PROVIDER_ID)
    expect(fresh).toMatchObject({ source: 'Booking', status: 'Active' })
    expect(created).toBeDefined()

    expect(JSON.stringify(repo().find('chat_sessions', c => c.chat_session_id === handoff.chat_session_id))).toBe(closedRow)
    expect(JSON.stringify(repo().all('chat_messages').filter(m => m.chat_session_id === handoff.chat_session_id))).toBe(closedMessages)

    const again = await createChatHandoff(AGENCY, EXPERIENCE)
    expect(again).toMatchObject({ is_new_session: false, chat_session_id: fresh.chat_session_id })
    expect(again.chat_session_id).not.toBe(handoff.chat_session_id)
    expect(activePairChats(AGENCY_ID, PROVIDER_ID)).toHaveLength(1)
  })
})
