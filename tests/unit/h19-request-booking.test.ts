import { beforeEach, describe, expect, it } from 'vitest'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { demoRepository } from '@/lib/demo/json-repository'
import { createBooking, BookingError } from '@/lib/booking/create-booking'
import { encodeBookingRequest } from '@/lib/booking/request-card'
import { getChatHistory } from '@/lib/iac/chat-service'
import { addSlots } from '../helpers/slots'
import { AGENCY_ID, AGENCY_USER, PHU_VINH, PROVIDER, PROVIDER_ID, PROVIDER_USER, repo } from './iac-fixtures'

// H19 C: "Tạo đặt chỗ từ yêu cầu này". The server checks that the request belongs to the signed-in workshop, that the
// company and experience sent match the request, and that no booking was made from it yet; then it links the two
// (bookings.source_request_message_id, migration 20261212100000).
const provider = DEMO_IDENTITIES.provider
const EXPERIENCE = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69'
const now = () => new Date('2026-11-21T09:00:00+07:00')
const CHAT = 'h19-chat'
const REQUEST = 'h19-request'
const base = (extra: Record<string, unknown> = {}) => ({
  experience_id: EXPERIENCE, agency_id: AGENCY_ID, start_at: '2026-11-23T09:00:00+07:00', duration: 60, group_size: 10,
  booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } }, request_message_id: REQUEST, ...extra,
})

function seedRequest(providerId = PROVIDER_ID, chatId = CHAT, messageId = REQUEST) {
  repo().insert('chat_sessions', {
    chat_session_id: chatId, agency_id: AGENCY_ID, provider_id: providerId, source: 'Explore', matching_session_id: '', experience_id: EXPERIENCE,
    quote_request_id: '', booking_id: '', status: 'Active', started_at: '2026-11-20T08:00:00.000Z', last_message_at: '2026-11-20T08:00:00.000Z', closed_at: '', closed_by: '',
  })
  repo().insert('chat_participants', { chat_session_id: chatId, user_id: AGENCY_USER, last_read_message_id: '', unread_count: '0' })
  repo().insert('chat_participants', { chat_session_id: chatId, user_id: PROVIDER_USER, last_read_message_id: '', unread_count: '1' })
  repo().insert('chat_messages', {
    message_id: messageId, chat_session_id: chatId, sender_user_id: AGENCY_USER, message_kind: 'Quote Request', experience_id: EXPERIENCE,
    quote_request_id: '', booking_id: '', sent_at: '2026-11-20T08:00:00.000Z',
    text: encodeBookingRequest({ experience_id: EXPERIENCE, experience_name: 'Nặn gốm', date: '2026-11-23', slot_start: '09:00', slot_end: '10:00', group_size: 10, note: 'Đoàn học sinh.' }),
  })
}
const rejects = async (input: Record<string, unknown>, code: BookingError['code']) => {
  const error = await createBooking(provider, input, { now }).then(() => null, (caught: unknown) => caught)
  expect(error).toBeInstanceOf(BookingError)
  expect((error as BookingError).code).toBe(code)
}

describe('H19: create a booking from a request card', () => {
  beforeEach(() => { demoRepository().reset(); addSlots() })

  it('links the booking to the request and keeps the request note', async () => {
    seedRequest()
    const { booking_id: id } = await createBooking(provider, base(), { now })
    const booking = repo().find('bookings', r => r.booking_id === id)!
    expect(booking.source_request_message_id).toBe(REQUEST)
    expect(booking.note).toBe('Đoàn học sinh.')
  })

  it('refuses an experience that is not the one of the request', async () => {
    seedRequest()
    // The demo workshop has one experience; a second one of the same workshop is added for this case.
    const own = repo().find('experiences', r => r.experience_id === EXPERIENCE)!
    repo().insert('experiences', { ...own, experience_id: 'h19-other-experience', name: 'Vẽ gốm' })
    await rejects(base({ experience_id: 'h19-other-experience' }), 'VALIDATION_ERROR')
    expect(repo().all('bookings').some(r => r.source_request_message_id === REQUEST)).toBe(false)
  })

  it('refuses a company that is not the one of the request', async () => {
    seedRequest()
    const otherAgency = repo().find('agency_profiles', r => r.agency_id !== AGENCY_ID)!
    await rejects(base({ agency_id: otherAgency.agency_id }), 'VALIDATION_ERROR')
  })

  it('refuses a request sent to another workshop', async () => {
    seedRequest(PHU_VINH)
    await rejects(base(), 'FORBIDDEN')
  })

  it('refuses a request that already has a booking, even for another time', async () => {
    seedRequest()
    await createBooking(provider, base(), { now })
    await rejects(base({ start_at: '2026-11-30T09:00:00+07:00' }), 'REQUEST_USED')
    expect(repo().all('bookings').filter(r => r.source_request_message_id === REQUEST)).toHaveLength(1)
  })

  it('a booking made without a request stays free (Lịch sử đặt chỗ) and links nothing', async () => {
    const { booking_id: id } = await createBooking(provider, base({ request_message_id: undefined }), { now })
    expect(repo().find('bookings', r => r.booking_id === id)!.source_request_message_id ?? '').toBe('')
  })

  it('the chat history tells the card which booking was made from it', async () => {
    seedRequest()
    const before = await getChatHistory(PROVIDER, CHAT)
    expect(before.message_history.find(m => m.message_id === REQUEST)!.request_booking_id).toBe('')
    const { booking_id: id } = await createBooking(provider, base(), { now })
    const after = await getChatHistory(PROVIDER, CHAT)
    expect(after.message_history.find(m => m.message_id === REQUEST)!.request_booking_id).toBe(id)
  })
})
