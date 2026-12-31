import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

vi.stubGlobal('React', React)
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => ({ value: 'provider' }) }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }), redirect: () => { throw new Error('redirect') }, notFound: () => { throw new Error('notFound') } }))

import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { demoRepository } from '@/lib/demo/json-repository'
import { AsyncPostgresStore } from '@/lib/db/async-store'
import { withApplicationStore } from '@/lib/db/application-store'
import { agencyRowChips } from '@/lib/booking/agency-list'
import { confirmBookerInfo } from '@/lib/booking/booker-info'
import { getBookingDetail } from '@/lib/booking/booking-detail'
import { eventCardActions, eventCardView, eventVisibleTo, parseBookingEvent } from '@/lib/booking/booking-event-card'
import { bookingView } from '@/lib/booking/booking-view'
import { changeBookingStatus } from '@/lib/booking/change-status'
import { createBooking } from '@/lib/booking/create-booking'
import { expireDueHolds, remindUnconfirmedPayments, runExpiryTick } from '@/lib/booking/expire-holds'
import { listProviderBookings } from '@/lib/booking/list-bookings'
import { providerRowPill } from '@/lib/booking/list-tabs'
import { markGroupArrival } from '@/lib/booking/mark-arrival'
import { banner, statusText } from '@/lib/booking/provider-detail-view'
import { holdBanner as agencyHoldBanner } from '@/lib/explore/v3-home'
import { confirmBanner, holdBanner } from '@/lib/provider/dashboard-h5'
import ProviderBookingDetailPage from '@/app/provider/[providerId]/bookings/[bookingId]/page'
import { getChatHistory, listChats } from '@/lib/iac/chat-service'
import { addSlots } from '../helpers/slots'
import { countingStore } from '../helpers/counting-store'
import { AGENCY, AGENCY_ID, AGENCY_USER, PROVIDER, PROVIDER_ID, PROVIDER_USER, repo } from './iac-fixtures'

// jade, 31/12: once the Tour Agency reported the payment, the hold is never cancelled automatically. The workshop is reminded
// once and can confirm the money at any time, also after the hold deadline and after the start of the tour.
const provider = DEMO_IDENTITIES.provider
const agency = DEMO_IDENTITIES.agency
const at = (value: string | number) => ({ now: () => new Date(value) })
const CREATED = '2026-11-21T09:00:00+07:00'
const HOLD_END = Date.parse('2026-11-24T09:00:00+07:00') // created + 72 h
const START = '2026-11-30T09:00:00+07:00'
const HOUR = 3_600_000
const AFTER_HOLD = HOLD_END + HOUR
const AFTER_START = Date.parse(START) + HOUR

async function make(report = true) {
  const { booking_id } = await createBooking(provider, {
    experience_id: 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69', agency_id: agency.agencyId, start_at: START, duration: 60, group_size: 10,
    booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } },
  }, at(CREATED))
  if (report) await confirmBookerInfo(agency, booking_id, { contact_name: 'Lý Gia Hân', contact_phone: '0932 000 002' }, at(CREATED))
  return booking_id
}
const row = (id: string) => repo().find('bookings', r => r.booking_id === id)!
const cards = (id: string) => repo().all('chat_messages').filter(r => r.booking_id === id && r.message_kind === 'Booking Update').map(r => parseBookingEvent(r.text)!)
const reminders = (id: string) => cards(id).filter(card => card.event === 'payment_reminder')
const chat = () => repo().all('chat_sessions').find(r => r.agency_id === AGENCY_ID && r.provider_id === PROVIDER_ID && r.status === 'Active')!
const unread = (userId: string) => Number(repo().find('chat_participants', r => r.chat_session_id === chat().chat_session_id && r.user_id === userId)?.unread_count || 0)
const code = (promise: Promise<unknown>) => promise.then(() => 'OK', (error: { code?: string }) => error.code ?? 'ERROR')

beforeEach(() => { demoRepository().reset(); addSlots() })

describe('expiry', () => {
  it('keeps a hold whose payment was reported, by the scanner and on every read', async () => {
    const id = await make()
    expect(await expireDueHolds(new Date(AFTER_HOLD))).not.toContain(id)
    await runExpiryTick(new Date(AFTER_START))
    expect((await getBookingDetail(provider, id, at(AFTER_START))).status).toBe('On hold')
    expect(cards(id).map(card => card.event)).not.toContain('expired')
  })

  it('still cancels a hold without a payment report', async () => {
    const id = await make(false)
    expect(await expireDueHolds(new Date(HOLD_END))).toContain(id)
    expect(row(id).status).toBe('Cancelled')
  })

  it('a report after the deadline is too late', async () => {
    const id = await make(false)
    expect(await code(confirmBookerInfo(agency, id, { contact_name: 'A', contact_phone: '0932 000 002' }, at(HOLD_END)))).toBe('BOOKING_TERMINAL')
    expect(row(id).status).toBe('Cancelled')
  })

  it('SQL: due holds leave out reported payments; the workshop reminder reads only those', async () => {
    const queries: string[] = []
    const store = Object.create(AsyncPostgresStore.prototype)
    store.table = async () => ({ schema: 'public', name: 'bookings', columns: [], keys: [] })
    store.read = async (_label: string, _table: string, sql: string) => { queries.push(sql); return [] }
    await store.dueHolds(new Date(0), 'p')
    await store.holdsEndingBetween(new Date(0), new Date(1), true)
    expect(queries[0]).toContain('paid_reported_at IS NULL')
    expect(queries[0]).toContain('provider_id=$2')
    expect(queries[1]).toContain('paid_reported_at IS NOT NULL')
  })
})

describe('the workshop confirms late', () => {
  it('after the hold deadline: Booked', async () => {
    const id = await make()
    expect(await changeBookingStatus(provider, id, { target_status: 'Booked' }, at(AFTER_HOLD))).toMatchObject({ booking_status: 'Booked' })
  })

  it('after the start: arrival is refused until the money is confirmed, then allowed', async () => {
    const id = await make()
    expect((await getBookingDetail(provider, id, at(AFTER_START))).actions).toEqual({ confirm: true, update: true, cancel: true, mark_arrival: false })
    expect(await markGroupArrival(provider, id, at(AFTER_START))).toMatchObject({ transition_applied: false, validation_error: 'Booking Not Booked' })
    await changeBookingStatus(provider, id, { target_status: 'Booked' }, at(AFTER_START))
    expect(await markGroupArrival(provider, id, at(AFTER_START))).toMatchObject({ transition_applied: true, booking_status: 'Completed' })
  })

  it('both sides can still cancel after the deadline', async () => {
    const cancel = { target_status: 'Cancelled', cancellation_reason: 'Khách đổi lịch' }
    expect(await changeBookingStatus(agency, await make(), cancel, at(AFTER_HOLD))).toMatchObject({ booking_status: 'Cancelled', refund_status: 'pending', refund_percentage: 80 })
    demoRepository().reset(); addSlots()
    expect(await changeBookingStatus(provider, await make(), cancel, at(AFTER_HOLD))).toMatchObject({ booking_status: 'Cancelled' })
  })
})

describe('one reminder for the workshop', () => {
  it('in the last 24 hours of the hold, once, unread for the workshop only', async () => {
    const id = await make()
    await remindUnconfirmedPayments(new Date(HOLD_END - 24 * HOUR - 60_000))
    expect(reminders(id)).toHaveLength(0)
    const before = { agency: unread(AGENCY_USER), provider: unread(PROVIDER_USER) }
    expect(await remindUnconfirmedPayments(new Date(HOLD_END - 24 * HOUR))).toContain(id)
    await remindUnconfirmedPayments(new Date(HOLD_END - HOUR))
    await runExpiryTick(new Date(AFTER_HOLD))
    expect(reminders(id)).toHaveLength(1)
    expect(cards(id).map(card => card.event)).not.toContain('hold_reminder')
    expect({ agency: unread(AGENCY_USER), provider: unread(PROVIDER_USER) }).toEqual({ agency: before.agency, provider: before.provider + 1 })
  })

  it('not when the workshop already confirmed', async () => {
    const id = await make()
    await changeBookingStatus(provider, id, { target_status: 'Booked' }, at(CREATED))
    await remindUnconfirmedPayments(new Date(HOLD_END - HOUR))
    expect(reminders(id)).toHaveLength(0)
  })

  it('the card asks to check the account, leads to "Đã nhận tiền", and only the workshop sees it', async () => {
    const id = await make()
    await remindUnconfirmedPayments(new Date(HOLD_END - HOUR))
    const [card] = reminders(id)
    expect(eventVisibleTo('payment_reminder', 'provider')).toBe(true)
    expect(eventVisibleTo('payment_reminder', 'agency')).toBe(false)
    const view = eventCardView(card, 'provider')
    expect(view).toMatchObject({ side: 'center', label: 'Tin tự động', title: 'Đặt chỗ đang chờ bạn xác nhận tiền' })
    expect(view.lead).toContain('đã báo thanh toán')
    const ids = { providerId: PROVIDER_ID, agencyId: AGENCY_ID }
    const state = { status: 'On hold', paid_reported: true, hold_expires_at: card.hold_expires_at }
    expect(eventCardActions(card, 'provider', state, ids, new Date(AFTER_START))).toContainEqual({ kind: 'primary', label: 'Xác nhận đã nhận tiền', href: `/provider/${PROVIDER_ID}/bookings/${id}#da-nhan-tien` })
    expect(eventCardActions(card, 'provider', { ...state, status: 'Booked' }, ids, new Date(AFTER_START))).toHaveLength(1)

    const events = async (who: typeof PROVIDER) => (await getChatHistory(who, chat().chat_session_id)).message_history.map(m => parseBookingEvent(m.text)?.event)
    expect(await events(PROVIDER)).toContain('payment_reminder')
    expect(await events(AGENCY as typeof PROVIDER)).not.toContain('payment_reminder')
    expect((await listChats(AGENCY)).find(c => c.chat_session_id === chat().chat_session_id)!.last_message_preview).toBe('Bạn đã báo hoàn tất thanh toán')
  })

  it('reads no whole table', async () => {
    await make()
    const { store, meter } = countingStore()
    await withApplicationStore(store, () => remindUnconfirmedPayments(new Date(HOLD_END - HOUR)))
    expect(meter.scans.bookings ?? 0).toBe(0)
    expect(meter.scans.chat_messages ?? 0).toBe(0)
  })
})

describe('what each side reads', () => {
  it('agency: "Chờ xưởng xác nhận tiền", no pay button, no countdown', async () => {
    expect(agencyRowChips('On hold', START, CREATED, true)).toEqual({ status: 'Đang giữ chỗ', pay: 'Chờ xưởng xác nhận tiền', payNow: false })
    const booking = row(await make())
    const view = (reported: boolean) => bookingView({ booking: { ...booking, paid_reported_at: reported ? CREATED : '' }, experience: undefined, providerName: '', agencyName: '', now: new Date(CREATED) })
    expect(view(true)).toMatchObject({ paymentReported: true, holdUntil: '', holdLeft: '' })
    expect(view(false).paymentReported).toBe(false)
    expect(view(false).holdUntil).not.toBe('')
  })

  it('agency home: no "Thanh toán để chốt lịch" for a reported payment', () => {
    const seed = { bookings: [{ booking_id: 'b', agency_id: 'a', experience_id: 'e', status: 'On hold', hold_expires_at: '2026-11-24T02:00:00Z', start_at: START, group_size: '10', paid_reported_at: CREATED }], experiences: [], experience_images: [] }
    expect(agencyHoldBanner(seed as unknown as Parameters<typeof agencyHoldBanner>[0], 'a', new Date(CREATED))).toBeNull()
  })

  it('workshop list: "Chờ xác nhận tiền", still counted as needing action', async () => {
    expect(providerRowPill('On hold', START, CREATED, true)).toEqual({ label: 'Chờ xác nhận tiền', cls: 'hold', note: 'Công ty đã báo chuyển tiền' })
    const id = await make()
    const list = await listProviderBookings(provider, { provider_id: PROVIDER_ID, tab: 'todo', page_size: '100' }, at(AFTER_START))
    expect(list.bookings.find(item => item.booking_id === id)).toMatchObject({ status: 'On hold', payment_reported: true, requires_action: true })
  })

  it('workshop detail: label, banner and "Đã nhận tiền", also after the start', async () => {
    const id = await make()
    expect(statusText('On hold', true)).toBe('Chờ xác nhận tiền')
    const view = bookingView({ booking: row(id), experience: undefined, providerName: '', agencyName: 'Công ty A', now: new Date(AFTER_START) })
    expect(banner(view, row(id), []).title).toMatch(/^Công ty đã báo chuyển /)
    vi.useFakeTimers({ now: AFTER_START, toFake: ['Date'] })
    try {
      const html = renderToStaticMarkup(await ProviderBookingDetailPage({ params: { providerId: PROVIDER_ID, bookingId: id } }))
      expect(html).toContain('Chờ xác nhận tiền')
      expect(html).toContain('Đã nhận tiền')
      expect(html).not.toContain('Giữ chỗ đến')
      expect(html).not.toContain('Chờ công ty thanh toán')
    } finally { vi.useRealTimers() }
  })

  it('workshop dashboard: its own strip, never "hết giữ chỗ sau"', () => {
    const now = Date.parse(CREATED)
    const booking = { booking_id: 'b', provider_id: 'p', agency_id: 'a', experience_id: 'e', status: 'On hold', hold_expires_at: new Date(now - HOUR).toISOString(), paid_reported_at: CREATED }
    const seed = { bookings: [booking], agencies: [{ agency_id: 'a', company_name: 'Tràng An' }] }
    expect(holdBanner({ ...seed, bookings: [{ ...booking, hold_expires_at: new Date(now + HOUR).toISOString() }] }, 'p', now)).toBeNull()
    expect(confirmBanner(seed, 'p')).toEqual({ count: 1, bookingId: 'b', company: 'Tràng An' })
    expect(confirmBanner({ ...seed, bookings: [{ ...booking, status: 'Booked' }] }, 'p')).toBeNull()
  })
})
