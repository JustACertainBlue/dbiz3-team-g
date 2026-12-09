import { beforeEach, describe, expect, it } from 'vitest'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { demoRepository } from '@/lib/demo/json-repository'
import { SEED_NOW } from '@/lib/booking/clock'
import { createBooking } from '@/lib/booking/create-booking'
import { updateBooking } from '@/lib/booking/update-booking'
import { changeBookingStatus } from '@/lib/booking/change-status'
import { markGroupArrival } from '@/lib/booking/mark-arrival'

// T014 (rewritten in H6b, build-log Entry 154, deviation row 44): F-SCHED-08 no longer sends chat messages. Every booking
// event leaves the chat tables untouched: no Booking Update message, no auto-opened chat, no unread_count change.
const provider = DEMO_IDENTITIES.provider
const PROVIDER_ID = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'
const TRANG_AN = '02e568d8-d65e-54b1-a554-b411150d1dcb' // no Chat with PROVIDER_ID in the seed
const EBF = 'ebf4fcfa-1013-5ecd-b7c6-e0d8e9fa0277' // Active Chat with PROVIDER_ID
const BOOKED_EBF = '4bf17b30-9819-5c47-b745-06be7171087b'
const options = { now: () => new Date(SEED_NOW) }
const repo = () => demoRepository()
const activeChats = (agencyId: string) => repo().all('chat_sessions').filter(r => r.agency_id === agencyId && r.provider_id === PROVIDER_ID && r.status === 'Active')
const messagesFor = (bookingId: string) => repo().all('chat_messages').filter(r => r.booking_id === bookingId && r.message_kind === 'Booking Update')

function body(agencyId: string, startAt: string, extra: Record<string, unknown> = {}) {
  return {
    experience_id: 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69', agency_id: agencyId, start_at: startAt,
    duration: 60, group_size: 10, agreed_price: 2000000,
    booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } },
    ...extra,
  }
}

const chatState = () => JSON.stringify([repo().all('chat_sessions'), repo().all('chat_participants'), repo().all('chat_messages')])

describe('T014 | Booking events write nothing to Chat (F-SCHED-08, H6b)', () => {
  beforeEach(() => repo().reset())

  it('create for a pair without an Active Chat opens no chat, adds no participant and no message', async () => {
    const before = chatState()
    const { booking_id } = await createBooking(provider, body(TRANG_AN, '2026-10-12T09:00:00+07:00'), options)
    expect(activeChats(TRANG_AN)).toHaveLength(0)
    expect(messagesFor(booking_id)).toHaveLength(0)
    expect(chatState()).toBe(before)
  })

  it('two events and a second booking of the same pair leave chats and unread counts as they were', async () => {
    const before = chatState()
    const first = await createBooking(provider, body(TRANG_AN, '2026-10-12T09:00:00+07:00'), options)
    const update = await updateBooking(provider, first.booking_id, { group_size: 11 }, options)
    await createBooking(provider, body(TRANG_AN, '2026-10-12T11:00:00+07:00'), options)
    expect(update.agency_notification_message_id).toBe('') // #55: field kept, no message exists
    expect(chatState()).toBe(before)
  })

  it('an existing Active Chat of the pair is not touched by arrival (no message, no last_message_at bump)', async () => {
    const before = chatState()
    const result = await markGroupArrival(provider, BOOKED_EBF, { now: () => new Date('2026-10-05T09:00:00+07:00') })
    expect(result.transition_applied).toBe(true)
    expect(activeChats(EBF)).toHaveLength(1)
    expect(messagesFor(BOOKED_EBF)).toHaveLength(0)
    expect(chatState()).toBe(before)
  })

  it('source_chat_session_id changes nothing in chat either (no routing of a message any more)', async () => {
    const ebfChat = activeChats(EBF)[0].chat_session_id
    const before = chatState()
    await createBooking(provider, body(EBF, '2026-10-12T09:00:00+07:00', { source_chat_session_id: ebfChat }), options)
    await createBooking(provider, body(EBF, '2026-10-12T11:00:00+07:00', { source_chat_session_id: '00000000-0000-4000-8000-000000000000' }), options)
    expect(chatState()).toBe(before)
  })

  it('#55: status change returns an empty agency_notification_message_id and writes no message', async () => {
    const { booking_id } = await createBooking(provider, body(TRANG_AN, '2026-10-12T09:00:00+07:00'), options)
    const confirm = await changeBookingStatus(provider, booking_id, { target_status: 'Booked' }, options)
    expect(confirm.agency_notification_message_id).toBe('')
    expect(messagesFor(booking_id)).toHaveLength(0)
  })

  it('BR-012: rejected and no-op actions send no message', async () => {
    const { booking_id } = await createBooking(provider, body(TRANG_AN, '2026-10-12T09:00:00+07:00'), options)
    const messages = repo().all('chat_messages').length
    await expect(createBooking(provider, body(TRANG_AN, '2026-10-12T09:00:00+07:00'), options)).rejects.toMatchObject({ code: 'SLOT_UNAVAILABLE' })
    await updateBooking(provider, booking_id, { group_size: 10 }, options) // #52 no-op
    await expect(changeBookingStatus(provider, booking_id, { target_status: 'Cancelled' }, options)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
    expect(repo().all('chat_messages')).toHaveLength(messages)
  })
})
