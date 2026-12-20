import { beforeEach, describe, expect, it } from 'vitest'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { demoRepository } from '@/lib/demo/json-repository'
import { createBooking } from '@/lib/booking/create-booking'
import { changeBookingStatus } from '@/lib/booking/change-status'
import { updateBooking } from '@/lib/booking/update-booking'
import { markGroupArrival } from '@/lib/booking/mark-arrival'
import { confirmBookerInfo } from '@/lib/booking/booker-info'
import { expireDueHolds } from '@/lib/booking/expire-holds'
import { bookingEventMessageId, bookingEventOperations } from '@/lib/booking/booking-events'
import { parseBookingEvent } from '@/lib/booking/booking-event-card'
import { getChatHistory, listChats } from '@/lib/iac/chat-service'
import { addSlots } from '../helpers/slots'
import { AGENCY, AGENCY_ID, AGENCY_USER, PROVIDER, PROVIDER_ID, PROVIDER_USER, closeChat, repo } from './iac-fixtures'

// H19 B (reverses H6b, deviation row 54): every booking event writes ONE automatic chat message in the same unit of work as
// the status change, from the side that caused it, counted as unread for the other side only (expiry: both sides).
const provider = DEMO_IDENTITIES.provider
const agency = DEMO_IDENTITIES.agency
const EXPERIENCE = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69'
const now = () => new Date('2026-11-21T09:00:00+07:00')
const base = (extra: Record<string, unknown> = {}) => ({
  experience_id: EXPERIENCE, agency_id: agency.agencyId, start_at: '2026-11-23T09:00:00+07:00', duration: 60, group_size: 10,
  booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } }, ...extra,
})
const info = { contact_name: 'Lý Gia Hân', contact_phone: '0932 000 002', note: '' }
const pairChats = () => repo().all('chat_sessions').filter(r => r.agency_id === AGENCY_ID && r.provider_id === PROVIDER_ID)
const activeChat = () => pairChats().find(r => r.status === 'Active')!
const events = (bookingId: string) => repo().all('chat_messages')
  .filter(m => m.booking_id === bookingId && m.message_kind === 'Booking Update' && parseBookingEvent(m.text))
  .sort((a, b) => a.sent_at.localeCompare(b.sent_at))
const kinds = (bookingId: string) => events(bookingId).map(m => parseBookingEvent(m.text)!.event)
const unread = (userId: string) => Number(repo().find('chat_participants', r => r.chat_session_id === activeChat().chat_session_id && r.user_id === userId)?.unread_count || 0)

describe('H19: one automatic message per booking event', () => {
  beforeEach(() => { demoRepository().reset(); addSlots() })

  it('a pair without an Active chat gets a new Active chat (source Booking) with the "created" card from the workshop', async () => {
    // The seed holds one Closed chat of this pair (f0f0f0f0-…-0001) and no Active one.
    expect(pairChats().filter(r => r.status === 'Active')).toHaveLength(0)
    const closedBefore = pairChats().length
    const { booking_id: id } = await createBooking(provider, base(), { now })
    expect(pairChats()).toHaveLength(closedBefore + 1)
    expect(pairChats().filter(r => r.status === 'Active')).toHaveLength(1)
    expect(activeChat()).toMatchObject({ source: 'Booking', status: 'Active', booking_id: id, experience_id: EXPERIENCE })
    const [message] = events(id)
    expect(message).toMatchObject({ message_kind: 'Booking Update', sender_user_id: PROVIDER_USER, chat_session_id: activeChat().chat_session_id })
    expect(message.message_id).toBe(bookingEventMessageId(id, 'created'))
    const payload = parseBookingEvent(message.text)!
    expect(payload).toMatchObject({ event: 'created', booking_id: id, group_size: 10, experience_name: expect.any(String), agency_name: expect.any(String), provider_name: expect.any(String), slot_label: 'Ca sáng' })
    expect(unread(AGENCY_USER)).toBe(1)
    expect(unread(PROVIDER_USER)).toBe(0)
  })

  it('a Closed chat of the pair is not reused: a new Active chat is opened in the same pair lock', async () => {
    const first = await createBooking(provider, base(), { now })
    const firstChat = activeChat().chat_session_id
    const chatsBefore = pairChats().length
    closeChat(firstChat, PROVIDER_USER)
    // Closed after the first message (closed_at 2026-10-01 in the helper is earlier; keep it after by moving it).
    repo().update('chat_sessions', r => r.chat_session_id === firstChat, { closed_at: '2026-11-21T09:00:30+07:00' })
    await changeBookingStatus(provider, first.booking_id, { target_status: 'Cancelled', cancellation_reason: 'Thử' }, { now: () => new Date('2026-11-21T09:01:00+07:00') })
    expect(pairChats().filter(r => r.status === 'Active')).toHaveLength(1)
    expect(pairChats()).toHaveLength(chatsBefore + 1)
    expect(activeChat().chat_session_id).not.toBe(firstChat)
    expect(events(first.booking_id).at(-1)!.chat_session_id).toBe(activeChat().chat_session_id)
  })

  it('full life: created → updated → paid → booked → completed, each from the right side, unread only for the other side', async () => {
    const { booking_id: id } = await createBooking(provider, base({ agreed_conditions: '' }), { now })
    // The total changes only when a price is sent (the form always sends price_per_guest + discount_percent).
    await updateBooking(provider, id, { group_size: 8, agreed_price: 1600000, agreed_conditions: 'Xưởng chuẩn bị 8 bộ dụng cụ.' }, { now })
    expect(unread(AGENCY_USER)).toBe(2)
    await confirmBookerInfo(agency, id, info, { now })
    expect(unread(PROVIDER_USER)).toBe(1)
    expect(unread(AGENCY_USER)).toBe(2)
    await changeBookingStatus(provider, id, { target_status: 'Booked' }, { now })
    await markGroupArrival(provider, id, { now: () => new Date('2026-11-23T10:30:00+07:00') })
    expect(kinds(id)).toEqual(['created', 'updated', 'paid', 'booked', 'completed'])
    const senders = events(id).map(m => m.sender_user_id)
    expect(senders).toEqual([PROVIDER_USER, PROVIDER_USER, AGENCY_USER, PROVIDER_USER, PROVIDER_USER])
    expect(unread(AGENCY_USER)).toBe(4)
    expect(unread(PROVIDER_USER)).toBe(1)
    const updated = parseBookingEvent(events(id)[1].text)!
    expect(updated.changes).toEqual([
      { field: 'group_size', before: '10', after: '8' },
      { field: 'total', before: expect.any(String), after: '1600000' },
      { field: 'conditions', before: '', after: 'Xưởng chuẩn bị 8 bộ dụng cụ.' },
    ])
  })

  it('an edit that changes nothing writes no message; repeated payment reports write one "paid" message', async () => {
    const { booking_id: id } = await createBooking(provider, base(), { now })
    await updateBooking(provider, id, { group_size: 10 }, { now })
    expect(kinds(id)).toEqual(['created'])
    await confirmBookerInfo(agency, id, info, { now })
    await confirmBookerInfo(agency, id, { ...info, contact_phone: '0911 111 111' }, { now: () => new Date('2026-11-21T10:00:00+07:00') })
    await Promise.all([confirmBookerInfo(agency, id, info, { now }), confirmBookerInfo(agency, id, info, { now })])
    expect(kinds(id)).toEqual(['created', 'paid'])
    expect(unread(PROVIDER_USER)).toBe(1)
  })

  it('cancellations carry the reason and the side of whoever cancelled', async () => {
    const a = await createBooking(provider, base(), { now })
    await changeBookingStatus(provider, a.booking_id, { target_status: 'Cancelled', cancellation_reason: 'Xưởng có việc.' }, { now })
    const b = await createBooking(provider, base({ start_at: '2026-11-30T09:00:00+07:00' }), { now })
    await changeBookingStatus(agency, b.booking_id, { target_status: 'Cancelled', cancellation_reason: 'Đoàn đổi lịch.' }, { now })
    expect(parseBookingEvent(events(a.booking_id)[1].text)).toMatchObject({ event: 'cancelled_provider', reason: 'Xưởng có việc.' })
    expect(events(a.booking_id)[1].sender_user_id).toBe(PROVIDER_USER)
    expect(parseBookingEvent(events(b.booking_id)[1].text)).toMatchObject({ event: 'cancelled_agency', reason: 'Đoàn đổi lịch.' })
    expect(events(b.booking_id)[1].sender_user_id).toBe(AGENCY_USER)
  })

  it('hold expiry: one system message (no sender), +1 unread for BOTH sides, and a second run adds nothing', async () => {
    const { booking_id: id } = await createBooking(provider, base({ start_at: '2026-11-30T09:00:00+07:00' }), { now })
    const before = { agency: unread(AGENCY_USER), provider: unread(PROVIDER_USER) }
    await expireDueHolds(new Date('2026-11-30T09:00:00+07:00'))
    await expireDueHolds(new Date('2026-11-30T09:05:00+07:00'))
    expect(kinds(id)).toEqual(['created', 'expired'])
    expect(events(id)[1].sender_user_id ?? '').toBe('')
    expect(unread(AGENCY_USER)).toBe(before.agency + 1)
    expect(unread(PROVIDER_USER)).toBe(before.provider + 1)
  })

  it('dedup key (booking, event, version): building the same event again writes nothing', async () => {
    const { booking_id: id } = await createBooking(provider, base(), { now })
    const booking = repo().find('bookings', r => r.booking_id === id)!
    const again = await bookingEventOperations({ booking, event: 'created', actorUserId: PROVIDER_USER, at: booking.created_at })
    expect(again).toEqual([])
    expect(bookingEventMessageId(id, 'updated', 'audit-1')).not.toBe(bookingEventMessageId(id, 'updated', 'audit-2'))
    expect(bookingEventMessageId(id, 'updated', 'audit-1')).toBe(bookingEventMessageId(id, 'updated', 'audit-1'))
    expect(bookingEventMessageId(id, 'created')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })

  it('change-status returns the id of the message it wrote (spec-BKG #55 again)', async () => {
    const { booking_id: id } = await createBooking(provider, base(), { now })
    const result = await changeBookingStatus(provider, id, { target_status: 'Booked' }, { now })
    expect(result.agency_notification_message_id).toBe(bookingEventMessageId(id, 'booked'))
  })
})

describe('H19: what the chat shows', () => {
  beforeEach(() => { demoRepository().reset(); addSlots() })

  it('new event cards are visible with the current booking state; old plain Booking Update rows stay hidden', async () => {
    const { booking_id: id } = await createBooking(provider, base(), { now })
    const chatId = activeChat().chat_session_id
    repo().insert('chat_messages', {
      message_id: 'old-update', chat_session_id: chatId, sender_user_id: '', text: 'Đặt chỗ chờ thanh toán: X', message_kind: 'Booking Update',
      experience_id: '', quote_request_id: '', booking_id: id, sent_at: '2099-01-01T00:00:00.000Z',
    })
    await confirmBookerInfo(agency, id, info, { now })
    const history = await getChatHistory(PROVIDER, chatId)
    const ids = history.message_history.map(m => m.message_id)
    expect(ids).not.toContain('old-update')
    const paid = history.message_history.find(m => m.message_id === bookingEventMessageId(id, 'paid'))!
    expect(paid.booking_state).toEqual({ status: 'On hold', paid_reported: true, hold_expires_at: expect.any(String) })
    await changeBookingStatus(provider, id, { target_status: 'Booked' }, { now })
    const later = await getChatHistory(PROVIDER, chatId)
    expect(later.message_history.find(m => m.message_id === bookingEventMessageId(id, 'paid'))!.booking_state?.status).toBe('Booked')
  })

  it('the list previews an event card by its title for the reader, and marks the reader\'s own last message', async () => {
    await createBooking(provider, base(), { now })
    const chatId = activeChat().chat_session_id
    const forProvider = (await listChats(PROVIDER)).find(c => c.chat_session_id === chatId)!
    expect(forProvider.last_message_preview).toBe('Bạn đã tạo đặt chỗ')
    expect(forProvider.last_message_mine).toBe(true)
    const forAgency = (await listChats(AGENCY)).find(c => c.chat_session_id === chatId)!
    expect(forAgency.last_message_preview).toBe('Xưởng đã giữ chỗ cho đoàn của bạn')
    expect(forAgency.last_message_mine).toBe(false)
    expect(forAgency.unread_count).toBe(1)
    expect(forAgency.experience_id).toBe(EXPERIENCE)
  })
})
