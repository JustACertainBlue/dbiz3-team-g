import type { DemoRow } from '../demo/types'
import { hanoiClock, hanoiDate } from '../time/hanoi-time'
import { bookingCode, slotPeriod, slotRange } from './display'
import { priceBreakdown, type DiscountRule, type PriceBreakdown } from './group-price'
import { resolveTerms } from './booking-terms'
import { parseAgreedCancellationPolicy } from './refund-policy'
import { paymentReported } from './list-tabs'

// View model of the booking screens 06/07 (Tour Agency) and 10/10c (Local Provider), mockup 19/11.
// Client-safe: pure function of stored rows. Money is VND, dates are Asia/Ho_Chi_Minh.
const WEEKDAY = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']
const dmy = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`
const weekday = (date: string) => WEEKDAY[new Date(`${date}T00:00:00Z`).getUTCDay()]

export interface BookingView {
  code: string; status: string; experienceName: string; providerName: string; agencyName: string; address: string
  dateLong: string; range: string; period: string; minutes: number
  price: PriceBreakdown
  /** '' when there is no deadline: not On hold, or the payment was reported (the hold then waits for the workshop). */
  holdUntil: string; holdLeft: string
  paymentReported: boolean
  /** 1 Gửi yêu cầu, 2 Xưởng giữ chỗ, 3 Thanh toán, 4 Hoàn thành; value = the current step, 5 = all done, 0 = cancelled. */
  step: 0 | 3 | 4 | 5
  cancelLine: string; contactName: string; contactPhone: string; note: string
}

export function bookingView(input: { booking: DemoRow; experience: Partial<DemoRow> | undefined; rules?: readonly DiscountRule[]; providerName: string; agencyName: string; now: Date }): BookingView {
  const { booking, experience } = input
  const guests = Number(booking.group_size)
  // H17: the Booking's own price, discounts and address first (conditions_snapshot), the Experience only for a missing key.
  const terms = resolveTerms(booking, experience, input.rules ?? [])
  const day = hanoiDate(booking.start_at)
  const reported = paymentReported(booking)
  let holdUntil = '', holdLeft = ''
  if (!reported && booking.status === 'On hold' && booking.hold_expires_at) {
    const end = Date.parse(booking.hold_expires_at)
    const d = hanoiDate(booking.hold_expires_at)
    holdUntil = `${hanoiClock(booking.hold_expires_at)}, ${weekday(d)} ${d.slice(8, 10)}/${d.slice(5, 7)}`
    const left = Math.max(0, end - input.now.getTime())
    const days = Math.floor(left / 86_400_000), hours = Math.floor((left % 86_400_000) / 3_600_000)
    holdLeft = days > 0 ? `${days} ngày ${hours} giờ` : `${hours} giờ ${Math.floor((left % 3_600_000) / 60_000)} phút`
  }
  let cancelLine = ''
  const parsedPolicy = parseAgreedCancellationPolicy(booking.conditions_snapshot)
  if (parsedPolicy && parsedPolicy.rules.length > 0) {
    const primary = parsedPolicy.rules[0]
    cancelLine = `Huỷ trước ${primary.beforeHours} giờ: hoàn ${primary.refundPercent}% số tiền`
  }
  return {
    code: bookingCode(booking.booking_id), status: booking.status,
    experienceName: experience?.name ?? '', providerName: input.providerName, agencyName: input.agencyName, address: terms.address,
    dateLong: `${weekday(day)}, ${dmy(day)}`, range: slotRange(booking.start_at, booking.end_at), period: slotPeriod(booking.start_at), minutes: Number(booking.duration_minutes),
    price: priceBreakdown({ perGuest: terms.perGuest, guests, agreedTotal: Number(booking.agreed_price_total), rules: terms.rules }),
    holdUntil, holdLeft, paymentReported: reported,
    step: booking.status === 'On hold' ? 3 : booking.status === 'Booked' ? 4 : booking.status === 'Completed' ? 5 : 0,
    cancelLine, contactName: booking.contact_name ?? '', contactPhone: booking.contact_phone ?? '', note: booking.note ?? '',
  }
}

const money = (value: number) => `${value.toLocaleString('vi-VN')} ₫`

/** Rows of screen 10d "Tour đã hoàn thành!" (label, value), from a Completed booking. */
export function completionRows(view: BookingView, booking: DemoRow): [string, string][] {
  const arrived = booking.arrival_at ? `${hanoiClock(booking.arrival_at)}, ${hanoiDate(booking.arrival_at).split('-').reverse().join('/')}` : ''
  return [
    ['Mã đặt chỗ', view.code], ['Trải nghiệm', view.experienceName],
    ['Ngày giờ', `${view.range.slice(0, 5)}, ${view.dateLong.replace(', ', ' ')}`], ['Số khách', `${view.price.guests} khách`],
    ['Đã nhận', money(view.price.total)], ['Xác nhận lúc', arrived], ['Trạng thái', 'Hoàn thành tour'],
  ]
}
