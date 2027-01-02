import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

vi.stubGlobal('React', React)
const cookie = vi.hoisted(() => ({ account: 'provider' }))
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => ({ value: cookie.account }) }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }), redirect: () => { throw new Error('redirect') }, notFound: () => { throw new Error('notFound') } }))

import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { demoRepository } from '@/lib/demo/json-repository'
import { confirmBookerInfo } from '@/lib/booking/booker-info'
import { eventCardActions, eventCardView, parseBookingEvent } from '@/lib/booking/booking-event-card'
import { changeBookingStatus } from '@/lib/booking/change-status'
import { createBooking } from '@/lib/booking/create-booking'
import { processBookingRefund } from '@/lib/booking/refund-booking'
import { CancelDialog } from '@/app/provider/[providerId]/bookings/[bookingId]/CancelDialog'
import ProviderBookingDetailPage from '@/app/provider/[providerId]/bookings/[bookingId]/page'
import AgencyBookingDetailPage from '@/app/agency/[agencyId]/bookings/[bookingId]/page'

// jade, 01/01: the workshop cancels an On hold booking whose payment the Tour Agency reported: a refund request for 100%.
const provider = DEMO_IDENTITIES.provider
const agency = DEMO_IDENTITIES.agency
const NOW = Date.parse('2026-11-21T09:00:00+07:00')
const now = { now: () => new Date(NOW) }
const ids = { providerId: provider.providerId!, agencyId: agency.agencyId! }
const TOTAL = 2_400_000

async function make(report = true, policy: Record<string, unknown> = { before_hours: 24, refund_percent: 80 }) {
  const { booking_id } = await createBooking(provider, {
    experience_id: 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69', agency_id: agency.agencyId!, start_at: '2026-11-30T09:00:00+07:00', duration: 60, group_size: 10, agreed_price: TOTAL,
    booking_conditions: { notice_period: 24, cancellation_policy: policy },
  }, now)
  if (report) await confirmBookerInfo(agency, booking_id, { contact_name: 'Test', contact_phone: '0900000000' }, now)
  return booking_id
}
const cancel = (id: string) => changeBookingStatus(provider, id, { target_status: 'Cancelled', cancellation_reason: 'Xưởng nghỉ đột xuất' }, now)
const row = (id: string) => demoRepository().find('bookings', r => r.booking_id === id)!
const cards = (id: string) => demoRepository().all('chat_messages').filter(r => r.booking_id === id && r.message_kind === 'Booking Update').map(r => parseBookingEvent(r.text)!)
const providerPage = async (id: string) => { cookie.account = 'provider'; return renderToStaticMarkup(await ProviderBookingDetailPage({ params: { providerId: ids.providerId, bookingId: id } })) }
const agencyPage = async (id: string) => { cookie.account = 'agency'; return renderToStaticMarkup(await AgencyBookingDetailPage({ params: { agencyId: ids.agencyId, bookingId: id } })) }

beforeEach(() => { demoRepository().reset() })

describe('the workshop cancels a reported payment', () => {
  it('asks for 100%, whatever the agreed policy says', async () => {
    const id = await make(true, { before_hours: 2000, refund_percent: 10 })
    expect(await cancel(id)).toMatchObject({ booking_status: 'Cancelled', refund_status: 'pending', refund_percentage: 100, refund_amount: TOTAL })
    expect(cards(id).at(-1)).toMatchObject({ event: 'cancelled_provider', payment_unconfirmed: true, refund_amount: TOTAL, refund_percent: 100 })
  })

  it('without a report: nothing is refunded', async () => {
    const id = await make(false)
    expect(await cancel(id)).toMatchObject({ refund_status: 'none', refund_amount: 0 })
    expect(cards(id).at(-1)!.payment_unconfirmed).toBeUndefined()
  })

  it('a confirmed payment stays the normal 100% refund, without the "not confirmed" flag', async () => {
    const id = await make()
    await changeBookingStatus(provider, id, { target_status: 'Booked' }, now)
    expect(await cancel(id)).toMatchObject({ refund_status: 'pending', refund_amount: TOTAL })
    expect(cards(id).at(-1)!.payment_unconfirmed).toBeUndefined()
  })

  it('then either the two refund steps, or "Chưa nhận được tiền" closes it', async () => {
    const paid = await make()
    await cancel(paid)
    expect((await processBookingRefund(provider, paid, 'mark_sent', now)).refund_amount).toBe(TOTAL)
    expect((await processBookingRefund(agency, paid, 'confirm_received', now)).refund_status).toBe('received')
    demoRepository().reset()
    const unpaid = await make()
    await cancel(unpaid)
    expect(await processBookingRefund(provider, unpaid, 'mark_not_received', now)).toMatchObject({ refund_status: 'none', refund_amount: 0 })
    expect(row(unpaid).refund_status).toBe('none')
  })
})

describe('what each side reads', () => {
  it('chat card: never says that the workshop received the money', async () => {
    const id = await make()
    await cancel(id)
    const card = cards(id).at(-1)!
    for (const viewer of ['provider', 'agency'] as const) {
      const view = eventCardView(card, viewer)
      expect(view.title).toBe('Xưởng đã hủy đặt chỗ')
      expect(view.lead).not.toContain('đã nhận từ công ty')
      expect(view.rows).toEqual([{ label: 'Số tiền hoàn', value: '2.400.000 ₫ (100%)' }, { label: 'Lý do', value: 'Xưởng nghỉ đột xuất' }])
    }
    expect(eventCardView(card, 'provider').lead).toContain('Hãy kiểm tra tài khoản trước khi hoàn.')
    const state = { status: 'Cancelled', paid_reported: true, hold_expires_at: '', refund_status: 'pending' }
    const button = { kind: 'primary', label: 'Xử lý hoàn tiền', href: `/provider/${ids.providerId}/bookings/${id}#xac-nhan-hoan-tien` }
    expect(eventCardActions(card, 'provider', state, ids, new Date(NOW))).toContainEqual(button)
    expect(eventCardActions(card, 'provider', { ...state, refund_status: 'none' }, ids, new Date(NOW))).toHaveLength(1)
    expect(eventCardActions(card, 'agency', state, ids, new Date(NOW))).toHaveLength(1)
  })

  it('cancel dialog: 100% of what the company reported, and it is not called received', () => {
    const dialog = (summary: object) => renderToStaticMarkup(React.createElement(CancelDialog, { open: true, reason: '', pending: false, onReason: () => {}, onKeep: () => {}, onConfirm: () => {},
      summary: { experienceName: 'Nón', agencyName: 'A', dateLabel: 'Thứ Bảy', paidAmount: TOTAL, ...summary } }))
    const reported = dialog({ unconfirmed: true })
    expect(reported).toContain('Công ty đã báo chuyển tiền nhưng bạn chưa xác nhận.')
    expect(reported).toContain('Số tiền công ty đã báo chuyển')
    expect(reported).toContain('100%')
    expect(reported).not.toContain('số tiền đã nhận')
    expect(dialog({})).toContain('Khi hủy, bạn cần hoàn lại toàn bộ số tiền đã nhận từ công ty du lịch.')
  })

  it('both detail pages show the pending refund', async () => {
    const id = await make()
    await cancel(id)
    const workshop = await providerPage(id)
    for (const text of ['Tỷ lệ hoàn tiền', '100%', '2.400.000 ₫', 'Chưa nhận được tiền', 'Xác nhận đã hoàn tiền']) expect(workshop, text).toContain(text)
    const company = await agencyPage(id)
    for (const text of ['Xưởng nghỉ đột xuất', 'Số tiền được hoàn lại', '2.400.000 ₫', 'Đang chờ xưởng kiểm tra khoản thanh toán và xác nhận hoàn tiền.']) expect(company, text).toContain(text)
  }, 60_000)
})
