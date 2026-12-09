// T031 (H6b, Entry 154): BKG events no longer touch chat. The pair keeps its one Active Chat (FR-001) and no booking
// message or auto-created chat appears.
import { beforeEach, describe, expect, it } from 'vitest'
import { createChatHandoff } from '@/lib/demo/commercial-handoff-service'
import { createBooking } from '@/lib/booking/create-booking'
import { SEED_NOW } from '@/lib/booking/clock'
import { AGENCY, AGENCY_ID, DEMO_PROVIDER, EXPERIENCE, PROVIDER_ID, activePairChats, repo } from './iac-fixtures'

const body = {
  experience_id: EXPERIENCE, agency_id: AGENCY_ID, start_at: '2026-10-12T09:00:00+07:00', duration: 60, group_size: 10,
  agreed_price: 2000000, booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } },
}

describe('T031 | Booking sync and the pair Chat', () => {
  beforeEach(() => repo().reset())

  it('after a handoff, a new Booking leaves the same Chat with only its User Text', async () => {
    const handoff = await createChatHandoff(AGENCY, EXPERIENCE)
    await createBooking(DEMO_PROVIDER, { ...body }, { now: () => new Date(SEED_NOW) })
    const chats = activePairChats(AGENCY_ID, PROVIDER_ID)
    expect(chats.map(c => c.chat_session_id)).toEqual([handoff.chat_session_id])
    expect(repo().all('chat_messages').filter(m => m.chat_session_id === handoff.chat_session_id).map(m => m.message_kind)).toEqual(['User Text'])
  })

  it('without a Chat, the Booking creates no chat', async () => {
    const sessions = repo().all('chat_sessions').length // the seed already holds one unrelated Booking chat
    await createBooking(DEMO_PROVIDER, { ...body }, { now: () => new Date(SEED_NOW) })
    expect(activePairChats(AGENCY_ID, PROVIDER_ID)).toHaveLength(0)
    expect(repo().all('chat_sessions')).toHaveLength(sessions)
  })
})
