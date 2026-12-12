import { beforeEach, describe, expect, it } from 'vitest'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { demoRepository } from '@/lib/demo/json-repository'
import { createBooking } from '@/lib/booking/create-booking'
import { changeBookingStatus } from '@/lib/booking/change-status'
import { updateBooking } from '@/lib/booking/update-booking'
import { markGroupArrival as markArrival } from '@/lib/booking/mark-arrival'
import { confirmBookerInfo } from '@/lib/booking/booker-info'
import { expireDueHolds } from '@/lib/booking/expire-holds'
import { getChatHistory, listChats } from '@/lib/iac/chat-service'
import { addSlots } from '../helpers/slots'
import { AGENCY, PROVIDER, PROVIDER_CHAT, repo } from './iac-fixtures'

// H6b (decision 08/12, option C) stopped every booking message. H19 (decision 12/12, Entry 168, deviation row 54) reverses the
// message part: each booking event writes exactly ONE automatic card (JSON booking_event). The agreed conditions and the "paid"
// report still live in bookings.agreed_conditions / bookings.paid_reported_at. Old plain-text Booking Update rows stay hidden.
const provider = DEMO_IDENTITIES.provider
const agency = DEMO_IDENTITIES.agency
const EXPERIENCE = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69'
const now = () => new Date('2026-11-21T09:00:00+07:00')
const base = (extra: Record<string, unknown> = {}) => ({
  experience_id: EXPERIENCE, agency_id: agency.agencyId, start_at: '2026-11-23T09:00:00+07:00', duration: 60, group_size: 10,
  booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } }, ...extra,
})
const row = (id: string) => demoRepository().find('bookings', r => r.booking_id === id)!
const events = (id: string) => demoRepository().all('chat_messages').filter(m => m.booking_id === id && m.message_kind === 'Booking Update').map(m => JSON.parse(m.text).event)
const info = { contact_name: 'Lý Gia Hân', contact_phone: '0932 000 002', note: '' }

describe('H19: each booking event writes exactly one automatic card', () => {
  beforeEach(() => { demoRepository().reset(); addSlots() })

  it('create, edit, confirm, arrival, expiry and cancel each add one card, in order', async () => {
    const { booking_id: id } = await createBooking(provider, base({ agreed_conditions: 'Đến trước 08:50.' }), { now })
    expect(events(id)).toEqual(['created'])
    await updateBooking(provider, id, { group_size: 8 }, { now })
    expect(events(id)).toEqual(['created', 'updated'])
    await changeBookingStatus(provider, id, { target_status: 'Booked' }, { now })
    await markArrival(provider, id, { now: () => new Date('2026-11-23T10:30:00+07:00') })
    expect(events(id)).toEqual(['created', 'updated', 'booked', 'completed'])
    const { booking_id: held } = await createBooking(provider, base({ start_at: '2026-11-30T09:00:00+07:00' }), { now })
    await expireDueHolds(new Date('2026-11-30T09:00:00+07:00'))
    expect(row(held).status).toBe('Cancelled')
    expect(events(held)).toEqual(['created', 'expired'])
    const cancelled = await createBooking(provider, base({ start_at: '2026-12-07T09:00:00+07:00' }), { now })
    const result = await changeBookingStatus(provider, cancelled.booking_id, { target_status: 'Cancelled', cancellation_reason: 'Hủy thử' }, { now })
    expect(events(cancelled.booking_id)).toEqual(['created', 'cancelled_provider'])
    expect(result.agency_notification_message_id).toBeTruthy() // spec-BKG #55 holds again: the id of the message
  })

  it('agreed_conditions is stored on the booking; absent conditions stay empty', async () => {
    const withText = await createBooking(provider, base({ agreed_conditions: 'Đoàn đến trước 08:50.\nMang giày kín mũi.' }), { now })
    expect(row(withText.booking_id).agreed_conditions).toBe('Đoàn đến trước 08:50.\nMang giày kín mũi.')
    const without = await createBooking(provider, base({ start_at: '2026-11-30T09:00:00+07:00' }), { now })
    expect(row(without.booking_id).agreed_conditions ?? '').toBe('')
  })
})

describe('H6b: paid_reported_at (H19: one "paid" card)', () => {
  beforeEach(() => { demoRepository().reset(); addSlots() })
  const hold = async () => (await createBooking(provider, base(), { now })).booking_id

  it('the first report sets it, keeps the status, and a repeat keeps the first time', async () => {
    const id = await hold()
    expect(row(id).paid_reported_at ?? '').toBe('')
    await confirmBookerInfo(agency, id, info, { now })
    const first = row(id).paid_reported_at
    expect(first).toBeTruthy()
    expect(row(id).status).toBe('On hold')
    await confirmBookerInfo(agency, id, { ...info, contact_phone: '0911 111 111' }, { now: () => new Date('2026-11-21T10:00:00+07:00') })
    expect(row(id).paid_reported_at).toBe(first)
    expect(row(id).contact_phone).toBe('0911 111 111')
  })

  it('two simultaneous reports leave exactly one timestamp and one "paid" card', async () => {
    const id = await hold()
    await Promise.all([confirmBookerInfo(agency, id, info, { now }), confirmBookerInfo(agency, id, info, { now: () => new Date('2026-11-21T09:00:05+07:00') })])
    expect(row(id).paid_reported_at).toBeTruthy()
    expect(events(id)).toEqual(['created', 'paid'])
  })
})

describe('H6b: old Booking Update messages are hidden from chat', () => {
  beforeEach(() => { demoRepository().reset() })
  const addUpdate = (id: string, at: string) => repo().insert('chat_messages', {
    message_id: id, chat_session_id: PROVIDER_CHAT, sender_user_id: '', text: 'Đặt chỗ chờ thanh toán: X', message_kind: 'Booking Update',
    experience_id: '', quote_request_id: '', booking_id: '', sent_at: at,
  })

  it('getChatHistory omits them, including the page cursor arithmetic', async () => {
    addUpdate('old-update', '2099-01-01T00:00:00.000Z')
    const history = await getChatHistory(PROVIDER, PROVIDER_CHAT)
    expect(history.message_history.map(m => m.message_kind)).not.toContain('Booking Update')
    expect(history.message_history).toHaveLength(1)
  })

  it('listChats previews the latest user message instead of a newer status message', async () => {
    const before = (await listChats(PROVIDER)).find(c => c.chat_session_id === PROVIDER_CHAT)!.last_message_preview
    addUpdate('old-update', '2099-01-01T00:00:00.000Z')
    const after = (await listChats(PROVIDER)).find(c => c.chat_session_id === PROVIDER_CHAT)!.last_message_preview
    expect(after).toBe(before)
    expect(after).not.toContain('Đặt chỗ chờ thanh toán')
  })
})
void AGENCY
