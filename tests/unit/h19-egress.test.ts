import { beforeEach, describe, expect, it } from 'vitest'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { demoRepository as json } from '@/lib/demo/json-repository'
import { withApplicationStore } from '@/lib/db/application-store'
import { createBooking } from '@/lib/booking/create-booking'
import { changeBookingStatus } from '@/lib/booking/change-status'
import { createBookingRequest } from '@/lib/booking/booking-request'
import { expireDueHolds } from '@/lib/booking/expire-holds'
import { getChatHistory, listChats } from '@/lib/iac/chat-service'
import { addSlots } from '../helpers/slots'
import { countingStore } from '../helpers/counting-store'
import { PROVIDER } from './iac-fixtures'

// H19 egress guard (task rule: "no whole-table read, no denser polling"). The new write path (one automatic card per booking
// event) and the new read path (current booking state / "booking made from this request" for the cards of one history page)
// use keyed reads only: no table is read whole by them.
const provider = DEMO_IDENTITIES.provider
const agency = DEMO_IDENTITIES.agency
const EXPERIENCE = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69'
const now = () => new Date('2026-11-21T09:00:00+07:00')
const base = (extra: Record<string, unknown> = {}) => ({
  experience_id: EXPERIENCE, agency_id: agency.agencyId, start_at: '2026-11-23T09:00:00+07:00', duration: 60, group_size: 10,
  booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } }, ...extra,
})
const CHAT_TABLES = ['chat_sessions', 'chat_participants', 'chat_messages', 'bookings', 'experience_slots', 'provider_profile_versions', 'agency_profiles']

describe('H19 egress | automatic booking cards', () => {
  beforeEach(() => { json().reset(); addSlots() })

  it('create (from a request) and a status change write their cards without reading a chat or booking table whole', async () => {
    const request = await createBookingRequest(agency, { experience_id: EXPERIENCE, date: '2026-11-23', slot_start: '09:00', slot_end: '10:00', group_size: 10, note: '' }, { now })
    const { store, meter } = countingStore()
    await withApplicationStore(store, async () => {
      const { booking_id } = await createBooking(provider, base({ request_message_id: request.message_id }), { now })
      await changeBookingStatus(provider, booking_id, { target_status: 'Booked' }, { now })
    })
    for (const table of CHAT_TABLES) expect(meter.scans[table] ?? 0, table).toBe(0)
  })

  it('an expiry tick with a due hold writes its system card without whole-table reads of chat tables', async () => {
    await createBooking(provider, base({ start_at: '2026-11-30T09:00:00+07:00' }), { now })
    const { store, meter } = countingStore()
    await withApplicationStore(store, () => expireDueHolds(new Date('2026-11-30T09:00:00+07:00')))
    for (const table of ['chat_sessions', 'chat_participants', 'chat_messages']) expect(meter.scans[table] ?? 0, table).toBe(0)
  })

  it('a history poll with cards reads no table whole; the chat list adds no whole-table read beyond its existing chat_sessions one', async () => {
    const request = await createBookingRequest(agency, { experience_id: EXPERIENCE, date: '2026-11-23', slot_start: '09:00', slot_end: '10:00', group_size: 10, note: '' }, { now })
    const { booking_id } = await createBooking(provider, base({ request_message_id: request.message_id }), { now })
    const chatId = json().find('chat_messages', m => m.booking_id === booking_id)!.chat_session_id
    const { store, meter } = countingStore()
    const history = await withApplicationStore(store, () => getChatHistory(PROVIDER, chatId))
    expect(history.message_history.some(m => m.booking_state?.status === 'On hold')).toBe(true)
    for (const table of CHAT_TABLES) expect(meter.scans[table] ?? 0, table).toBe(0)
    meter.reset()
    await withApplicationStore(store, () => listChats(PROVIDER))
    // listChats already read chat_sessions whole before H19 (measured on origin/main: 1); H19 must not add any other.
    expect(meter.scans).toEqual({ chat_sessions: 1 })
  })
})
