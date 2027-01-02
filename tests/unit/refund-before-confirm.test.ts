import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

// ChatOpenButton.tsx has no React import; the test transform needs the global.
vi.stubGlobal('React', React)
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }) }))

import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { demoRepository } from '@/lib/demo/json-repository'
import { SEED_NOW } from '@/lib/booking/clock'
import { confirmBookerInfo } from '@/lib/booking/booker-info'
import { bookingActions } from '@/lib/booking/booking-actions'
import { eventCardActions, eventCardView, parseBookingEvent } from '@/lib/booking/booking-event-card'
import { changeBookingStatus } from '@/lib/booking/change-status'
import { createBooking } from '@/lib/booking/create-booking'
import { processBookingRefund } from '@/lib/booking/refund-booking'
import { evaluateCancellationRefund } from '@/lib/booking/refund-policy'
import { CancelRefundSummary } from '@/app/agency/[agencyId]/bookings/[bookingId]/AgencyCancel'
import RefundRequested from '@/app/agency/[agencyId]/bookings/[bookingId]/RefundRequested'
import BookerForm from '@/app/agency/[agencyId]/bookings/[bookingId]/BookerForm'
import BookingActionsBar from '@/app/provider/[providerId]/bookings/[bookingId]/BookingActionsBar'

// jade, 22/12: the Tour Agency reported the payment ("Hoàn tất thanh toán") and cancels before the workshop confirmed the money.
const provider = DEMO_IDENTITIES.provider
const agency = DEMO_IDENTITIES.agency
const EXP_ID = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69'
const NOW = new Date(SEED_NOW)
const at = (date: Date) => ({ now: () => date })
const ids = { providerId: 'p-1', agencyId: 'a-1' }

async function make({ report = true, policy = { before_hours: 24, refund_percent: 80 } as Record<string, unknown> } = {}) {
  const { booking_id } = await createBooking(provider, {
    experience_id: EXP_ID, agency_id: agency.agencyId!, start_at: '2026-10-12T09:00:00+07:00', duration: 60, group_size: 10, agreed_price: 2_400_000,
    booking_conditions: { notice_period: 24, cancellation_policy: policy },
  }, at(NOW))
  if (report) await confirmBookerInfo(agency, booking_id, { contact_name: 'Test', contact_phone: '0900000000' }, at(NOW))
  return booking_id
}
const row = (id: string) => demoRepository().find('bookings', r => r.booking_id === id)!
const cards = (id: string) => demoRepository().all('chat_messages').filter(r => r.booking_id === id && r.message_kind === 'Booking Update').map(r => parseBookingEvent(r.text)!)
const cancel = (id: string, who: typeof provider | typeof agency = agency) => changeBookingStatus(who, id, { target_status: 'Cancelled', cancellation_reason: 'Khách đổi lịch' }, at(NOW))
const code = (promise: Promise<unknown>) => promise.then(() => 'OK', (error: { code?: string }) => error.code ?? 'ERROR')
const cancelledState = { status: 'Cancelled', paid_reported: true, hold_expires_at: '', refund_status: 'pending' }

describe('refund when the agency cancels before the workshop confirmed the payment', () => {
  beforeEach(() => { demoRepository().reset() })

  it('refunds the agreed percentage of the reported payment and asks the workshop in the same card', async () => {
    const id = await make()
    const result = await cancel(id)
    expect(result).toMatchObject({ booking_status: 'Cancelled', refund_status: 'pending', refund_percentage: 80, refund_amount: 1_920_000 })
    const card = cards(id).at(-1)!
    expect(card).toMatchObject({ event: 'cancelled_agency', payment_unconfirmed: true, refund_amount: 1_920_000, paid_amount: 2_400_000 })
    const workshop = eventCardView(card, 'provider')
    expect(workshop.title).toBe('Công ty đã huỷ và yêu cầu hoàn tiền')
    expect(workshop.rows[0]).toEqual({ label: 'Số tiền hoàn', value: '1.920.000 ₫ (80% của 2.400.000 ₫)' })
    expect(eventCardView(card, 'agency').title).toBe('Bạn đã huỷ và gửi yêu cầu hoàn tiền')
  })

  it('the workshop card leads to the refund step only while the refund is pending', async () => {
    const id = await make()
    await cancel(id)
    const card = cards(id).at(-1)!
    const button = { kind: 'primary', label: 'Xử lý hoàn tiền', href: `/provider/p-1/bookings/${id}#xac-nhan-hoan-tien` }
    expect(eventCardActions(card, 'provider', cancelledState, ids, NOW)).toContainEqual(button)
    expect(eventCardActions(card, 'provider', { ...cancelledState, refund_status: 'sent' }, ids, NOW)).toHaveLength(1)
    expect(eventCardActions(card, 'agency', cancelledState, ids, NOW)).toHaveLength(1)
  })

  it('then follows the normal two steps', async () => {
    const id = await make()
    await cancel(id)
    expect((await processBookingRefund(provider, id, 'mark_sent', at(NOW))).refund_amount).toBe(1_920_000)
    expect((await processBookingRefund(agency, id, 'confirm_received', at(NOW))).refund_status).toBe('received')
  })

  it('past the deadline: cancelled, nothing refunded, and the preview names the deadline that was missed', async () => {
    const id = await make({ policy: { before_hours: 2000, refund_percent: 80 } })
    expect(evaluateCancellationRefund({ booking: row(id), actor: 'agency', now: NOW })).toMatchObject({
      ok: true, paidAmount: 2_400_000, refundAmount: 0, beforeDeadline: false, paymentUnconfirmed: true, deadlinePercent: 80,
    })
    expect(await cancel(id)).toMatchObject({ refund_status: 'none', refund_amount: 0 })
    expect(eventCardActions(cards(id).at(-1)!, 'provider', { ...cancelledState, refund_status: 'none' }, ids, NOW)).toHaveLength(1)
  })

  it('no payment report: nothing to refund, as before; a cancel by the workshop refunds 100% of a reported payment', async () => {
    expect(await cancel(await make({ report: false }))).toMatchObject({ refund_status: 'none', refund_amount: 0 })
    demoRepository().reset()
    expect(await cancel(await make(), provider)).toMatchObject({ refund_status: 'pending', refund_percentage: 100, refund_amount: 2_400_000 })
  })

  it('no valid refund rule: refused like a Booked booking (BR-023)', async () => {
    const id = await make({ policy: { notes: 'Không có tỷ lệ' } })
    expect(await code(cancel(id))).toBe('VALIDATION_ERROR')
    expect(row(id).status).toBe('On hold')
  })
})

describe('the workshop never received the money', () => {
  beforeEach(() => { demoRepository().reset() })

  it('closes the refund once, writes one card and an audit row', async () => {
    const id = await make()
    await cancel(id)
    expect(await code(processBookingRefund(agency, id, 'mark_not_received', at(NOW)))).toBe('FORBIDDEN')
    expect(await processBookingRefund(provider, id, 'mark_not_received', at(NOW))).toMatchObject({ refund_status: 'none', refund_amount: 0 })
    expect(row(id)).toMatchObject({ status: 'Cancelled', refund_status: 'none' })
    expect(Number(row(id).refund_amount)).toBe(0)
    expect(await code(processBookingRefund(provider, id, 'mark_not_received', at(NOW)))).toBe('INVALID_TRANSITION')
    expect(await code(processBookingRefund(provider, id, 'mark_sent', at(NOW)))).toBe('INVALID_TRANSITION')
    const written = cards(id).filter(card => card.event === 'refund_not_received')
    expect(written).toHaveLength(1)
    expect(eventCardView(written[0], 'agency')).toMatchObject({ title: 'Xưởng báo chưa nhận được tiền', side: 'theirs' })
    expect(eventCardView(written[0], 'agency').rows[0]).toEqual({ label: 'Số tiền đã báo', value: '2.400.000 ₫' })
    const audit = demoRepository().all('audit_logs').find(r => r.target_id === id && r.action === 'booking.refund_not_received')
    expect(audit?.change_or_result).toContain('1920000')
  })

  it('is refused when the workshop had already confirmed the money', async () => {
    const id = await make()
    await changeBookingStatus(provider, id, { target_status: 'Booked' }, at(NOW))
    await cancel(id)
    expect(row(id).refund_status).toBe('pending')
    expect(cards(id).at(-1)!.payment_unconfirmed).toBeUndefined()
    expect(await code(processBookingRefund(provider, id, 'mark_not_received', at(NOW)))).toBe('INVALID_TRANSITION')
    expect(row(id).refund_status).toBe('pending')
  })
})

describe('screens', () => {
  const summary = (data: object) => renderToStaticMarkup(React.createElement(CancelRefundSummary, { experienceName: 'Nón', dateLabel: 'Thứ Bảy', preview: {
    paidAmount: 2_400_000, refundPercent: 80, refundAmount: 1_920_000, nonRefundableAmount: 480_000, beforeDeadline: true, deadlineAt: '2026-10-11T02:00:00.000Z', deadlinePercent: 80, paymentUnconfirmed: true, ...data } }))

  it('cancel popup: not eligible is said first, with the missed deadline in Hanoi time', () => {
    const html = summary({ refundPercent: 0, refundAmount: 0, nonRefundableAmount: 2_400_000, beforeDeadline: false })
    expect(html).toContain('Bạn không đủ điều kiện được hoàn tiền.')
    expect(html).toContain('09:00 Chủ nhật, 11/10/2026')
    expect(html).not.toContain('sẽ tự gửi đến xưởng')
  })
  it('cancel popup: eligible and not confirmed says that the request goes to the workshop', () => {
    expect(summary({})).toContain('yêu cầu hoàn tiền sẽ tự gửi đến xưởng.')
    expect(summary({ paymentUnconfirmed: false })).not.toContain('sẽ tự gửi đến xưởng')
  })
  it('after the cancel: a dialog with the requested amount', () => {
    const html = renderToStaticMarkup(React.createElement(RefundRequested, { bookingId: 'b', providerName: 'Xưởng nón', amount: 1_920_000, percent: 80, paid: 2_400_000, closeHref: '/agency/a/bookings/b' }))
    expect(html).toContain('role="dialog"')
    expect(html).toContain('1.920.000 ₫')
    expect(html).toContain('80% của 2.400.000 ₫')
  })
  it('screen 06 says "chưa thanh toán nên không mất phí" only before the payment report', () => {
    const form = (reported: boolean) => renderToStaticMarkup(React.createElement(BookerForm, { bookingId: 'b', companyName: '', email: '', contactName: '', contactPhone: '', note: '', saved: reported, reported, amount: 1, code: 'X' }))
    expect(form(false)).toContain('Bạn chưa thanh toán nên báo huỷ lúc này không mất phí.')
    expect(form(true)).not.toContain('không mất phí')
  })
  it('the workshop sees "Chưa nhận được tiền" only for a pending refund it never confirmed', () => {
    const bar = (refund: object) => renderToStaticMarkup(React.createElement(BookingActionsBar, { providerId: 'p', bookingId: 'b', status: 'Cancelled', actions: bookingActions('Cancelled', NOW, '', 'provider'), refund: { status: 'pending', amount: 1_920_000, percent: 80, paid: 2_400_000, unconfirmed: true, ...refund } }))
    expect(bar({})).toContain('Chưa nhận được tiền')
    expect(bar({})).toContain('Xác nhận đã hoàn tiền')
    expect(bar({ unconfirmed: false })).not.toContain('Chưa nhận được tiền')
    expect(bar({ status: 'sent' })).toBe('')
  })
})
