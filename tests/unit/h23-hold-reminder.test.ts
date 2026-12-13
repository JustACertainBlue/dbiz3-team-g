import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { demoRepository } from '@/lib/demo/json-repository'
import { withApplicationStore } from '@/lib/db/application-store'
import { createBooking } from '@/lib/booking/create-booking'
import { changeBookingStatus } from '@/lib/booking/change-status'
import { confirmBookerInfo } from '@/lib/booking/booker-info'
import { REMINDER_WINDOW_HOURS, remindEndingHolds, runExpiryTick } from '@/lib/booking/expire-holds'
import { bookingEventMessageId } from '@/lib/booking/booking-events'
import { encodeBookingEvent, eventCardActions, eventCardView, eventVisibleTo, parseBookingEvent, type BookingEventPayload } from '@/lib/booking/booking-event-card'
import { getChatHistory, listChats } from '@/lib/iac/chat-service'
import { addSlots } from '../helpers/slots'
import { countingStore } from '../helpers/counting-store'
import { logger } from '@/lib/log'
import { AGENCY, AGENCY_ID, AGENCY_USER, PROVIDER, PROVIDER_ID, PROVIDER_USER, closeChat, repo } from './iac-fixtures'

// H23 (decision of Khánh Linh 13/12): one automatic "Đặt chỗ sắp hết thời gian giữ chỗ" message for the Tour Agency only, when an
// On hold booking with no payment report has ≤ 24 h of hold left. Sent from the existing hold-expiry tick, once per booking
// (id = (booking_id, hold_reminder, 1)), never late (hold already ended or status changed), never shown to the workshop.

// ---- card ----
const payload: Omit<BookingEventPayload, 'type' | 'v' | 'event'> = {
  booking_id: 'b-1', experience_name: 'Khâu nón lá mini cùng thợ làng', agency_name: 'Công ty Lữ hành Mây Ngàn',
  provider_name: 'Xưởng nón Mai Khê', start_at: '2026-10-31T09:00:00+07:00', end_at: '2026-10-31T10:30:00+07:00',
  group_size: 12, total: 2394000, discount_percent: 5, hold_expires_at: '2026-10-22T18:00:00+07:00', slot_label: 'Ca sáng',
  address: '', reason: '', changes: [],
}
const reminder = parseBookingEvent(encodeBookingEvent({ ...payload, event: 'hold_reminder' }))!
const ids = { providerId: 'p-1', agencyId: 'a-1' }
const beforeEnd = new Date('2026-10-22T10:00:00+07:00')

describe('H23 card: hold reminder', () => {
  it('parses as an event card of its own kind', () => {
    expect(reminder?.event).toBe('hold_reminder')
  })
  it('agency wording: "Tin tự động", system message (centre, no sender), title and text of the prompt', () => {
    const card = eventCardView(reminder, 'agency')
    expect(card.label).toBe('Tin tự động')
    expect(card.side).toBe('center')
    expect(card.title).toBe('Đặt chỗ sắp hết thời gian giữ chỗ')
    expect(card.lead).toBe('Đặt chỗ "Khâu nón lá mini cùng thợ làng" ngày Thứ Bảy, 31/10/2026 (12 khách) sẽ tự huỷ lúc 18:00 Thứ Năm, 22/10/2026 nếu chưa hoàn tất thanh toán.')
    expect(card.rows).toEqual([])
  })
  it('only the Tour Agency sees it', () => {
    expect(eventVisibleTo('hold_reminder', 'agency')).toBe(true)
    expect(eventVisibleTo('hold_reminder', 'provider')).toBe(false)
    expect(eventVisibleTo('created', 'provider')).toBe(true)
    expect(eventVisibleTo('expired', 'provider')).toBe(true)
  })
  it('buttons: "Xem đặt chỗ" always; "Hoàn tất thanh toán" (#hoan-tat-thanh-toan) only while On hold, unpaid and the hold has not ended', () => {
    const state = { status: 'On hold', paid_reported: false, hold_expires_at: payload.hold_expires_at }
    expect(eventCardActions(reminder, 'agency', state, ids, beforeEnd)).toEqual([
      { kind: 'view', label: 'Xem đặt chỗ', href: '/agency/a-1/bookings/b-1' },
      { kind: 'primary', label: 'Hoàn tất thanh toán', href: '/agency/a-1/bookings/b-1#hoan-tat-thanh-toan' },
    ])
    const viewOnly = [{ kind: 'view', label: 'Xem đặt chỗ', href: '/agency/a-1/bookings/b-1' }]
    expect(eventCardActions(reminder, 'agency', { ...state, paid_reported: true }, ids, beforeEnd)).toEqual(viewOnly)
    expect(eventCardActions(reminder, 'agency', { ...state, status: 'Booked' }, ids, beforeEnd)).toEqual(viewOnly)
    expect(eventCardActions(reminder, 'agency', { ...state, status: 'Cancelled' }, ids, beforeEnd)).toEqual(viewOnly)
    expect(eventCardActions(reminder, 'agency', state, ids, new Date('2026-10-22T18:00:00+07:00'))).toEqual(viewOnly)
  })
})

// ---- sending ----
const provider = DEMO_IDENTITIES.provider
const agency = DEMO_IDENTITIES.agency
const EXPERIENCE = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69'
const created = () => new Date('2026-11-21T09:00:00+07:00') // hold ends 72 h later: 2026-11-24 09:00 +07:00
const HOLD_END = Date.parse('2026-11-24T09:00:00+07:00')
const hoursBeforeEnd = (hours: number) => new Date(HOLD_END - hours * 3_600_000)
const base = { experience_id: EXPERIENCE, agency_id: agency.agencyId, start_at: '2026-11-30T09:00:00+07:00', duration: 60, group_size: 10,
  booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } } }
const book = async () => (await createBooking(provider, base, { now: created })).booking_id
const reminders = (bookingId: string) => repo().all('chat_messages').filter(m => m.message_id === bookingEventMessageId(bookingId, 'hold_reminder', '1'))
const activeChat = () => repo().all('chat_sessions').find(r => r.agency_id === AGENCY_ID && r.provider_id === PROVIDER_ID && r.status === 'Active')!
const unread = (userId: string) => Number(repo().find('chat_participants', r => r.chat_session_id === activeChat().chat_session_id && r.user_id === userId)?.unread_count || 0)

describe('H23: when the reminder is sent', () => {
  beforeEach(() => { demoRepository().reset(); addSlots() })

  it('the window is 24 hours', () => { expect(REMINDER_WINDOW_HOURS).toBe(24) })

  it('not before the last 24 hours of the hold', async () => {
    const id = await book()
    expect(await remindEndingHolds(new Date(HOLD_END - 24 * 3_600_000 - 60_000))).not.toContain(id)
    expect(reminders(id)).toHaveLength(0)
  })

  it('at exactly 24 h left: one system message (no sender) for the agency, +1 unread for the agency, +0 for the workshop', async () => {
    const id = await book()
    const before = { agency: unread(AGENCY_USER), provider: unread(PROVIDER_USER) }
    expect(await remindEndingHolds(hoursBeforeEnd(24))).toContain(id)
    const [message] = reminders(id)
    expect(message).toMatchObject({ message_kind: 'Booking Update', sender_user_id: '', booking_id: id, chat_session_id: activeChat().chat_session_id })
    expect(parseBookingEvent(message.text)).toMatchObject({ event: 'hold_reminder', booking_id: id, group_size: 10, hold_expires_at: expect.any(String) })
    expect(unread(AGENCY_USER)).toBe(before.agency + 1)
    expect(unread(PROVIDER_USER)).toBe(before.provider)
  })

  it('two scans (and a third through the expiry tick) write one message only', async () => {
    const id = await book()
    await remindEndingHolds(hoursBeforeEnd(10))
    const afterFirst = unread(AGENCY_USER)
    expect(await remindEndingHolds(hoursBeforeEnd(9))).not.toContain(id)
    await runExpiryTick(hoursBeforeEnd(8))
    expect(reminders(id)).toHaveLength(1)
    expect(unread(AGENCY_USER)).toBe(afterFirst)
  })

  it('the existing hold-expiry tick sends it (no new job)', async () => {
    const id = await book()
    await runExpiryTick(hoursBeforeEnd(5))
    expect(reminders(id)).toHaveLength(1)
  })

  it('not when the payment was already reported', async () => {
    const id = await book()
    await confirmBookerInfo(agency, id, { contact_name: 'Lý Gia Hân', contact_phone: '0932 000 002', note: '' }, { now: created })
    expect(await remindEndingHolds(hoursBeforeEnd(5))).not.toContain(id)
    expect(reminders(id)).toHaveLength(0)
  })

  it('not when the status changed (Booked, Cancelled)', async () => {
    const booked = await book()
    await changeBookingStatus(provider, booked, { target_status: 'Booked' }, { now: created })
    expect(await remindEndingHolds(hoursBeforeEnd(5))).not.toContain(booked)
    expect(reminders(booked)).toHaveLength(0)
    demoRepository().reset(); addSlots()
    const cancelled = await book()
    await changeBookingStatus(provider, cancelled, { target_status: 'Cancelled', cancellation_reason: 'Thử' }, { now: created })
    await remindEndingHolds(hoursBeforeEnd(5))
    expect(reminders(cancelled)).toHaveLength(0)
  })

  it('never late: a scan after the hold ended (server woke up late) cancels it and sends no reminder', async () => {
    const id = await book()
    expect(await remindEndingHolds(new Date(HOLD_END))).not.toContain(id)
    expect(await remindEndingHolds(new Date(HOLD_END + 3_600_000))).not.toContain(id)
    await runExpiryTick(new Date(HOLD_END + 3_600_000))
    expect(repo().find('bookings', r => r.booking_id === id)!.status).toBe('Cancelled')
    expect(reminders(id)).toHaveLength(0)
  })
})

describe('H23 follow-up (Khánh Linh 13/12): no Active chat of the pair → no reminder', () => {
  beforeEach(() => { demoRepository().reset(); addSlots() })
  afterEach(() => vi.restoreAllMocks())

  it('the pair chat was closed: no new chat, nothing written, an info log; the expiry still works', async () => {
    const id = await book()
    closeChat(activeChat().chat_session_id, PROVIDER_USER)
    const snapshot = () => JSON.stringify(['chat_sessions', 'chat_messages', 'chat_participants', 'bookings'].map(t => repo().all(t)))
    const before = snapshot()
    const info = vi.spyOn(logger, 'info')
    expect(await remindEndingHolds(hoursBeforeEnd(5))).not.toContain(id)
    await runExpiryTick(hoursBeforeEnd(4))
    expect(snapshot()).toBe(before)
    expect(reminders(id)).toHaveLength(0)
    expect(info).toHaveBeenCalledWith('hold-reminder skipped: no active chat', { booking_id: id })
  })
})

describe('H23: what each side sees', () => {
  beforeEach(() => { demoRepository().reset(); addSlots() })

  it('the agency sees the card (with the current booking state) and its title as the list preview; the workshop sees neither', async () => {
    const id = await book()
    await remindEndingHolds(hoursBeforeEnd(5))
    const chatId = activeChat().chat_session_id
    const messageId = bookingEventMessageId(id, 'hold_reminder', '1')

    const forAgency = await getChatHistory(AGENCY, chatId)
    const card = forAgency.message_history.find(m => m.message_id === messageId)!
    expect(card.booking_state).toEqual({ status: 'On hold', paid_reported: false, hold_expires_at: expect.any(String) })
    expect((await listChats(AGENCY)).find(c => c.chat_session_id === chatId)!.last_message_preview).toBe('Đặt chỗ sắp hết thời gian giữ chỗ')

    const forProvider = await getChatHistory(PROVIDER, chatId)
    expect(forProvider.message_history.map(m => m.message_id)).not.toContain(messageId)
    expect((await listChats(PROVIDER)).find(c => c.chat_session_id === chatId)!.last_message_preview).toBe('Bạn đã tạo đặt chỗ')
  })
})

describe('H23 egress: indexed range query, no whole-table read', () => {
  beforeEach(() => { demoRepository().reset(); addSlots() })

  it('a scan with nothing in the window reads no whole table, takes no lock and writes nothing', async () => {
    const { store, meter } = countingStore()
    await withApplicationStore(store, () => remindEndingHolds(new Date('2026-09-01T00:00:00+07:00')))
    expect(meter.scans).toEqual({})
    expect(meter.atomic).toBe(0)
    expect(meter.keyedWrites).toBe(0)
  })

  it('sending one reminder reads bookings and chat_messages by key or range only', async () => {
    const id = await book()
    const { store, meter } = countingStore()
    await withApplicationStore(store, () => remindEndingHolds(hoursBeforeEnd(5)))
    expect(reminders(id)).toHaveLength(1)
    expect(meter.scans.bookings ?? 0).toBe(0)
    expect(meter.scans.chat_messages ?? 0).toBe(0)
    // provider → booking → pair, as expire-holds
    expect(meter.lockKeys.filter(key => key.startsWith('booking:'))).toContain(`booking:${id}`)
  })
})
