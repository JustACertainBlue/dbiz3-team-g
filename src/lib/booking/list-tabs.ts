import { hanoiDate } from '../time/hanoi-time'

// Tabs of the booking lists (34 provider, 05 agency; mockup 19/11): one definition so both screens and the tests agree.
export type ListTab = 'all' | 'todo' | 'hold' | 'booked' | 'done' | 'cancel'
export type BookingViewerRole = 'provider' | 'agency'
export const LIST_TABS: { id: ListTab; label: string; status?: string; todo?: boolean }[] = [
  { id: 'all', label: 'Tất cả' },
  { id: 'todo', label: 'Cần xử lý', status: 'On hold', todo: true },
  { id: 'hold', label: 'Chờ thanh toán', status: 'On hold' }, // H14: was "Đang giữ chỗ" (design 08, 09/12); the agency tabs have their own list
  { id: 'booked', label: 'Đã thanh toán', status: 'Booked' },
  { id: 'done', label: 'Hoàn thành', status: 'Completed' },
  { id: 'cancel', label: 'Đã huỷ', status: 'Cancelled' },
]
export const parseTab = (value: string | undefined): ListTab => (LIST_TABS.find(tab => tab.id === value)?.id ?? 'all')
export const BOOKING_PILL: Record<string, { label: string; cls: string }> = {
  'On hold': { label: 'Đang giữ chỗ', cls: 'hold' }, Booked: { label: 'Tour sắp tới', cls: 'booked' },
  Completed: { label: 'Hoàn thành tour', cls: 'done' }, Cancelled: { label: 'Đã huỷ', cls: 'cancel' },
}
export const PAY_LABEL: Record<string, string> = { 'On hold': 'Chờ thanh toán', Booked: 'Đã thanh toán', Completed: 'Đã thanh toán', Cancelled: 'Chưa thanh toán' }

/** True only when the booking's local Hanoi date (YYYY-MM-DD) is strictly before today's Hanoi date. */
export function isPastTourDate(startAt: string | Date | null | undefined, now: string | Date | number = new Date()): boolean {
  const tourDate = hanoiDate(startAt)
  const today = hanoiDate(typeof now === 'number' ? new Date(now) : now)
  return tourDate !== '' && today !== '' && tourDate < today
}

/** Display pill for a booking's tour status, distinguishing past-date Booked awaiting arrival confirmation by viewer role. */
export function bookingTourPill(
  status: string,
  viewer: BookingViewerRole,
  startAt?: string | Date | null,
  now: string | Date | number = new Date(),
): { label: string; cls: string } {
  if (status === 'Booked' && isPastTourDate(startAt, now)) {
    return { label: viewer === 'provider' ? 'Chờ xác nhận đoàn đã đến' : 'Chờ xưởng xác nhận', cls: 'hold' }
  }
  return BOOKING_PILL[status] ?? { label: status, cls: '' }
}
/** Count shown in a tab label, from the four status counts (ignoring any status filter). */
export function tabCount(id: ListTab, counts: Record<string, number>): number {
  const tab = LIST_TABS.find(item => item.id === id)!
  return tab.status ? counts[tab.status] ?? 0 : Object.values(counts).reduce((sum, value) => sum + value, 0)
}

/** On hold, and the Tour Agency reported the payment: only the workshop's confirmation is missing (jade, 31/12). */
export const paymentReported = (booking: { status?: string; paid_reported_at?: string }): boolean => booking.status === 'On hold' && !!booking.paid_reported_at
export const REPORTED_LABEL = { provider: 'Chờ xác nhận tiền', agency: 'Chờ xưởng xác nhận tiền' } as const

/** One status label per row of the workshop list (H14, design 08). Booked after the tour day keeps "Đã thanh toán" and adds an orange note. */
export function providerRowPill(status: string, startAt: string | Date | null | undefined, now: string | Date | number = new Date(), reported = false): { label: string; cls: string; note: string } {
  switch (status) {
    case 'On hold': return reported ? { label: REPORTED_LABEL.provider, cls: 'hold', note: 'Công ty đã báo chuyển tiền' } : { label: 'Chờ thanh toán', cls: 'hold', note: '' }
    case 'Booked': return { label: 'Đã thanh toán', cls: 'booked', note: isPastTourDate(startAt, now) ? 'Chưa xác nhận đoàn đã đến' : '' }
    case 'Completed': return { label: 'Hoàn thành', cls: 'done', note: '' }
    case 'Cancelled': return { label: 'Đã huỷ', cls: 'cancel', note: '' }
    default: return { label: status, cls: '', note: '' }
  }
}

/** Time left on a hold, for "Hết giữ chỗ sau …": minutes under 1 h, hours (rounded down) under 48 h, days from 48 h. */
export function holdLeftText(holdExpiresAt: string | Date, now: string | Date | number = new Date()): string {
  const left = Math.max(0, new Date(holdExpiresAt).getTime() - new Date(now).getTime())
  const hours = Math.floor(left / 3_600_000)
  if (left < 3_600_000) return `${Math.floor(left / 60_000)} phút`
  return hours < 48 ? `${hours} giờ` : `${Math.floor(hours / 24)} ngày`
}
