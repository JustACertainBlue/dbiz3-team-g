import { beforeEach, describe, expect, it } from 'vitest'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { demoRepository } from '@/lib/demo/json-repository'
import { createBooking } from '@/lib/booking/create-booking'
import { changeBookingStatus } from '@/lib/booking/change-status'
import { getChatHistory } from '@/lib/iac/chat-service'
import { PROVIDER } from './iac-fixtures'

// Issue #66, interface BKG → IAC (rewritten in H6b, build-log Entry 154): booking events no longer write chat messages,
// so there is no Booking Update sent_at to order. What is kept: a booking event never moves the chat's last_message_at,
// and old Booking Update rows (any sent_at format) stay hidden and never disturb the order of the messages people see.
const provider = DEMO_IDENTITIES.provider
const EBF = 'ebf4fcfa-1013-5ecd-b7c6-e0d8e9fa0277' // Agency with an Active Chat with the demo Provider
const at = (iso: string) => ({ now: () => new Date(iso) })

const repo = () => demoRepository()
const updatesFor = (bookingId: string) => repo().all('chat_messages')
  .filter(r => r.booking_id === bookingId && r.message_kind === 'Booking Update')

function body(startAt: string) {
  return {
    experience_id: 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69', agency_id: EBF, start_at: startAt,
    duration: 60, group_size: 10, agreed_price: 2000000,
    booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } },
  }
}

describe('Issue #66 | BKG → IAC ordering after H6b', () => {
  beforeEach(() => repo().reset())

  it('create, confirm and cancel at the same instant write no message and keep last_message_at', async () => {
    const chatsBefore = JSON.stringify(repo().all('chat_sessions'))
    const instant = at('2026-09-29T17:00:00.500Z')
    const { booking_id } = await createBooking(provider, body('2026-10-12T11:00:00+07:00'), instant)
    await changeBookingStatus(provider, booking_id, { target_status: 'Cancelled', cancellation_reason: 'Khách đổi lịch' }, instant)
    expect(updatesFor(booking_id)).toHaveLength(0)
    expect(JSON.stringify(repo().all('chat_sessions'))).toBe(chatsBefore)
  })

  it('a refused status change writes nothing and the next accepted one still writes no message', async () => {
    const { booking_id } = await createBooking(provider, body('2026-10-12T13:00:00+07:00'), at('2026-09-29T17:00:00.100Z'))
    await expect(changeBookingStatus(provider, booking_id, { target_status: 'Cancelled' }, at('2026-09-29T17:00:00.200Z')))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
    await changeBookingStatus(provider, booking_id, { target_status: 'Booked' }, at('2026-09-29T17:00:00.300Z'))
    expect(updatesFor(booking_id)).toHaveLength(0)
  })

  it('BR-014 (legacy rows): old Booking Update rows in +07:00 or UTC format are hidden; visible messages keep instant order', async () => {
    const chatId = repo().all('chat_sessions').find(r => r.agency_id === EBF && r.status === 'Active')!.chat_session_id
    const row = (id: string, kind: string, text: string, sent_at: string) => repo().insert('chat_messages', {
      message_id: id, chat_session_id: chatId, sender_user_id: kind === 'User Text' ? provider.userId! : '', text,
      message_kind: kind, experience_id: '', quote_request_id: '', booking_id: '', sent_at,
    })
    row('legacy-0000', 'Booking Update', 'Legacy: 07:00:01 local', '2099-09-30T00:00:01+07:00')
    row('text-late', 'User Text', 'late', '2099-09-29T17:00:00.500Z')
    row('legacy-zzzz', 'Booking Update', 'Legacy: earlier instant', '2099-09-29T23:59:59+07:00')
    row('text-early', 'User Text', 'early', '2099-09-29T16:59:59+00:00')
    const texts = (await getChatHistory(PROVIDER, chatId)).message_history.map(m => m.text).filter(t => t === 'early' || t === 'late' || t.startsWith('Legacy'))
    expect(texts).toEqual(['early', 'late'])
  })
})
