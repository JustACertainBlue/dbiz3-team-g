import type { DemoRow } from '../demo/types'
import { hanoiClock, hanoiDate } from '../time/hanoi-time'
import type { BookingView } from './booking-view'
import { formatAgreedPolicySummary } from './refund-policy'
import { REPORTED_LABEL } from './list-tabs'

// Workshop booking detail (BKG135), design of 07/12 (`06-chi-tiet-dat-cho`, updated 08/12). Pure: stored rows in, wording out.
// Every string below is the wording of the design; the data comes from the booking, its status history and the agency.
export type DetailTone = 'hold' | 'booked' | 'done' | 'cancel'
export type StepState = 'done' | 'now' | 'todo' | 'stop'
export interface DetailStep { title: string; mark: string; state: StepState; when: string }
export interface HistoryItem { id: string; title: string; by: string; at: string }
export interface MoneyLine { label: string; value: string }

const WEEKDAY = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']
export const vnd = (value: number) => `${value.toLocaleString('vi-VN')} ₫`
const dm = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`
const dmy = (date: string) => `${dm(date)}/${date.slice(0, 4)}`
const weekday = (date: string) => WEEKDAY[new Date(`${date}T00:00:00Z`).getUTCDay()]
/** "08:00, 23/09" (steps and the banner) */
export const shortStamp = (value: string) => `${hanoiClock(value)}, ${dm(hanoiDate(value))}`
/** "08:00, 23/09/2026" (history) */
export const longStamp = (value: string) => `${hanoiClock(value)}, ${dmy(hanoiDate(value))}`

const LABEL: Record<string, string> = { 'On hold': 'Chờ thanh toán', Booked: 'Đã thanh toán', Completed: 'Hoàn thành', Cancelled: 'Đã huỷ' }
const TONE: Record<string, DetailTone> = { 'On hold': 'hold', Booked: 'booked', Completed: 'done', Cancelled: 'cancel' }
const WORDING: Record<string, string> = { 'On hold': 'Giữ chỗ cho đoàn', Booked: 'Xác nhận đã nhận tiền', Completed: 'Xác nhận đoàn đã đến' }

export const statusText = (status: string, reported = false) => status === 'On hold' && reported ? REPORTED_LABEL.provider : LABEL[status] ?? status
export const statusTone = (status: string): DetailTone => TONE[status] ?? 'done'

/** The part of arrivalLockReason after "Đánh dấu đoàn đã đến: ", first letter upper-case ("Chưa tới giờ bắt đầu"). */
export function lockTooltip(reason: string): string {
  const cut = reason.includes(': ') ? reason.slice(reason.indexOf(': ') + 2) : reason
  return cut.charAt(0).toUpperCase() + cut.slice(1)
}

export function banner(view: BookingView, booking: DemoRow, history: readonly DemoRow[]): { title: string; text: string } {
  const total = vnd(view.price.total)
  switch (view.status) {
    case 'On hold':
      if (view.paymentReported) return { title: `Công ty đã báo chuyển ${total}`, text: 'Kiểm tra tài khoản rồi bấm “Đã nhận tiền”. Đặt chỗ được giữ đến khi bạn xác nhận.' }
      return { title: `Chờ công ty thanh toán ${total}`, text: `Giữ chỗ đến ${view.holdUntil} (còn ${view.holdLeft}).` }
    case 'Booked':
      return { title: `Đã nhận ${total}. Lịch đã chốt.`, text: `Đoàn ${view.price.guests} khách đến lúc ${view.range.slice(0, 5)}, ${view.dateLong.replace(', ', ' ').slice(0, -5)}. Đoàn đến thì bấm “Đoàn đã đến”.` }
    case 'Completed': {
      const at = booking.arrival_at
      return { title: 'Tour đã hoàn thành', text: at ? `Đoàn đến lúc ${hanoiClock(at)}, ${weekday(hanoiDate(at))} ${dmy(hanoiDate(at))}.` : '' }
    }
    default: {
      const row = history.find(item => item.to_status === 'Cancelled')
      return { title: row ? `Đặt chỗ đã huỷ lúc ${shortStamp(row.changed_at)}` : 'Đặt chỗ đã huỷ', text: `Lý do: ${row?.reason || '—'}` }
    }
  }
}

/** Three steps Giữ chỗ → Đã nhận tiền → Đoàn đã đến; time and person come from the status history, a cancel is a red stop step. */
export function steps(status: string, history: readonly DemoRow[], who: (id: string) => string): DetailStep[] {
  const rows = [...history].sort((a, b) => Date.parse(a.changed_at) - Date.parse(b.changed_at))
  const when = (to: string) => { const row = rows.find(item => item.to_status === to); return row ? `${shortStamp(row.changed_at)} · ${who(row.changed_by)}` : '' }
  const titles = ['Giữ chỗ', 'Đã nhận tiền', 'Đoàn đã đến']
  const targets = ['On hold', 'Booked', 'Completed']
  const reached = status === 'Cancelled'
    ? targets.filter(target => rows.some(item => item.to_status === target)).length // steps passed before the cancel
    : status === 'Completed' ? 3 : status === 'Booked' ? 2 : 1
  const out: DetailStep[] = titles.map((title, index) => {
    if (index < reached) return { title, mark: '✓', state: 'done', when: when(targets[index]) || '—' }
    if (status === 'Cancelled' && index === reached) {
      const cancelled = rows.find(item => item.to_status === 'Cancelled')
      return { title: 'Đã huỷ', mark: '✕', state: 'stop', when: cancelled ? `${shortStamp(cancelled.changed_at)} · ${who(cancelled.changed_by)}` : '—' }
    }
    if (status !== 'Cancelled' && index === reached) return { title, mark: String(index + 1), state: 'now', when: 'Bước tiếp theo' }
    return { title, mark: String(index + 1), state: 'todo', when: '—' }
  })
  return out
}

export function historyItems(history: readonly DemoRow[], who: (id: string) => string): HistoryItem[] {
  return [...history].sort((a, b) => Date.parse(b.changed_at) - Date.parse(a.changed_at)).map(row => ({
    id: row.history_id,
    title: row.to_status === 'Cancelled' ? (row.reason ? `Huỷ đặt chỗ: ${row.reason}` : 'Huỷ đặt chỗ') : WORDING[row.to_status] ?? row.to_status,
    by: who(row.changed_by), at: longStamp(row.changed_at),
  }))
}

export function moneyLines(view: BookingView): { lines: MoneyLine[]; total: string } {
  const { price } = view
  const lines: MoneyLine[] = [{ label: `${vnd(price.perGuest)} × ${price.guests} khách`, value: vnd(price.listTotal) }]
  if (price.discount > 0) lines.push({ label: `Giảm giá ${price.agreedDiscount ? 'theo thoả thuận' : 'đoàn'} ${price.discountPct}%`, value: `− ${vnd(price.discount)}` })
  if (price.adjustment !== 0) lines.push({ label: 'Điều chỉnh theo thoả thuận', value: `${price.adjustment > 0 ? '+' : '−'} ${vnd(Math.abs(price.adjustment))}` })
  return { lines, total: vnd(price.total) }
}

/** "Báo trước 24 giờ, hoàn 80%" from the conditions snapshot; '' when the snapshot has no policy. */
export function policyLine(snapshot: string | undefined): string {
  return formatAgreedPolicySummary(snapshot)
}
