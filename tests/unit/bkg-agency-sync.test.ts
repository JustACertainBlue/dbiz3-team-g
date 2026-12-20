import { beforeEach, describe, expect, it } from 'vitest'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { demoRepository } from '@/lib/demo/json-repository'
import { SEED_NOW } from '@/lib/booking/clock'
import { createBooking } from '@/lib/booking/create-booking'
import { updateBooking } from '@/lib/booking/update-booking'
import { changeBookingStatus } from '@/lib/booking/change-status'
import { markGroupArrival } from '@/lib/booking/mark-arrival'
import { bookingEventMessageId } from '@/lib/booking/booking-events'
import { parseBookingEvent } from '@/lib/booking/booking-event-card'

// T014 (rewritten in H6b, Entry 154; rewritten again in H19, Entry 168, deviation row 54): F-SCHED-08 sends ONE automatic chat
// message per booking event again, in the pair's Active chat, or in a new Active chat (source Booking) when there is none (Q1).
// It is counted as unread for the other side only. Old asserts → new ones are listed in build-log Entry 168.
const provider = DEMO_IDENTITIES.provider
const PROVIDER_ID = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'
const TRANG_AN = '02e568d8-d65e-54b1-a554-b411150d1dcb' // no Active Chat with PROVIDER_ID in the seed (one Closed)
const EBF = 'ebf4fcfa-1013-5ecd-b7c6-e0d8e9fa0277' // Active Chat with PROVIDER_ID
const BOOKED_EBF = '4bf17b30-9819-5c47-b745-06be7171087b'
const options = { now: () => new Date(SEED_NOW) }
const repo = () => demoRepository()
const activeChats = (agencyId: string) => repo().all('chat_sessions').filter(r => r.agency_id === agencyId && r.provider_id === PROVIDER_ID && r.status === 'Active')
const messagesFor = (bookingId: string) => repo().all('chat_messages').filter(r => r.booking_id === bookingId && r.message_kind === 'Booking Update')
const eventsFor = (bookingId: string) => messagesFor(bookingId).map(r => parseBookingEvent(r.text)?.event)

function body(agencyId: string, startAt: string, extra: Record<string, unknown> = {}) {
  return {
    experience_id: 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69', agency_id: agencyId, start_at: startAt,
    duration: 60, group_size: 10, agreed_price: 2000000,
    booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } },
    ...extra,
  }
}

describe('T014 | Booking events write one automatic chat message (F-SCHED-08, H19)', () => {
  beforeEach(() => repo().reset())

  it('create for a pair without an Active Chat opens one (source Booking) with the "created" message', async () => {
    const { booking_id } = await createBooking(provider, body(TRANG_AN, '2026-10-12T09:00:00+07:00'), options)
    expect(activeChats(TRANG_AN)).toHaveLength(1)
    expect(activeChats(TRANG_AN)[0].source).toBe('Booking')
    expect(eventsFor(booking_id)).toEqual(['created'])
  })

  it('two events and a second booking of the same pair share that one chat; the agency gets one unread per event', async () => {
    const first = await createBooking(provider, body(TRANG_AN, '2026-10-12T09:00:00+07:00'), options)
    const update = await updateBooking(provider, first.booking_id, { group_size: 11 }, options)
    const second = await createBooking(provider, body(TRANG_AN, '2026-10-12T11:00:00+07:00'), options)
    expect(update.agency_notification_message_id).toBe(bookingEventMessageId(first.booking_id, 'updated', update.audit_log_id!)) // #55
    expect(activeChats(TRANG_AN)).toHaveLength(1)
    const chat = activeChats(TRANG_AN)[0].chat_session_id
    expect([...messagesFor(first.booking_id), ...messagesFor(second.booking_id)].every(m => m.chat_session_id === chat)).toBe(true)
    const agencyUser = repo().find('agency_profiles', r => r.agency_id === TRANG_AN)!.user_id
    expect(repo().find('chat_participants', r => r.chat_session_id === chat && r.user_id === agencyUser)!.unread_count).toBe('3')
  })

  it('arrival writes "completed" into the existing Active Chat of the pair and moves its last_message_at', async () => {
    const chat = activeChats(EBF)[0]
    const result = await markGroupArrival(provider, BOOKED_EBF, { now: () => new Date('2026-10-05T09:00:00+07:00') })
    expect(result.transition_applied).toBe(true)
    expect(activeChats(EBF)).toHaveLength(1)
    expect(eventsFor(BOOKED_EBF)).toEqual(['completed'])
    expect(messagesFor(BOOKED_EBF)[0].chat_session_id).toBe(chat.chat_session_id)
    expect(activeChats(EBF)[0].last_message_at).toBe(messagesFor(BOOKED_EBF)[0].sent_at)
  })

  it('source_chat_session_id does not route the message: it goes to the pair\'s one Active Chat', async () => {
    const ebfChat = activeChats(EBF)[0].chat_session_id
    const a = await createBooking(provider, body(EBF, '2026-10-12T09:00:00+07:00', { source_chat_session_id: ebfChat }), options)
    const b = await createBooking(provider, body(EBF, '2026-10-12T11:00:00+07:00', { source_chat_session_id: '00000000-0000-4000-8000-000000000000' }), options)
    expect(messagesFor(a.booking_id)[0].chat_session_id).toBe(ebfChat)
    expect(messagesFor(b.booking_id)[0].chat_session_id).toBe(ebfChat)
  })

  it('#55: status change returns the id of its message', async () => {
    const { booking_id } = await createBooking(provider, body(TRANG_AN, '2026-10-12T09:00:00+07:00'), options)
    const confirm = await changeBookingStatus(provider, booking_id, { target_status: 'Booked' }, options)
    expect(confirm.agency_notification_message_id).toBe(bookingEventMessageId(booking_id, 'booked'))
    expect(eventsFor(booking_id)).toEqual(['created', 'booked'])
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
