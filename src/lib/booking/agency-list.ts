import { hanoiDate } from '../time/hanoi-time'
import { bookingTourPill, REPORTED_LABEL } from './list-tabs'

// Tabs and chips of screen 05 (agency booking history, mockup 19/11). Client-safe.
export type AgencyTab = 'upcoming' | 'pending' | 'done' | 'cancel' | 'all'
export const AGENCY_TABS: { id: AgencyTab; label: string; statuses?: string[] }[] = [
  // Includes past tours awaiting the workshop's confirmation; do not mislabel or hide them.
  { id: 'upcoming', label: 'Chưa hoàn tất', statuses: ['On hold', 'Booked'] },
  { id: 'pending', label: 'Chờ thanh toán', statuses: ['On hold'] },
  { id: 'done', label: 'Đã hoàn thành', statuses: ['Completed'] },
  { id: 'cancel', label: 'Đã huỷ', statuses: ['Cancelled'] }, // decision 5; not in the mockup
  { id: 'all', label: 'Tất cả' },
]
export const parseAgencyTab = (value: string | undefined): AgencyTab => AGENCY_TABS.find(tab => tab.id === value)?.id ?? 'upcoming'
export const agencyTabCount = (id: AgencyTab, rows: readonly { status: string }[]): number => {
  const tab = AGENCY_TABS.find(item => item.id === id)!
  return tab.statuses ? rows.filter(row => tab.statuses!.includes(row.status)).length : rows.length
}
export function agencyRowChips(
  status: string,
  startAt?: string | Date | null,
  now?: string | Date | number,
  reported = false,
): { status: string; pay: string; payNow: boolean } {
  switch (status) {
    case 'On hold': return reported ? { status: 'Đang giữ chỗ', pay: REPORTED_LABEL.agency, payNow: false } : { status: 'Đang giữ chỗ', pay: 'Chờ thanh toán', payNow: true }
    case 'Booked': return { status: bookingTourPill('Booked', 'agency', startAt, now).label, pay: 'Đã thanh toán', payNow: false }
    case 'Completed': return { status: 'Hoàn thành tour', pay: '', payNow: false }
    default: return { status: 'Đã huỷ', pay: '', payNow: false }
  }
}

/** Phones: "Tháng 1, 2027" above the first card of each month (Hà Nội time); empty when the card above has the same month. */
export function monthHeading(startAt: string, previousStartAt: string | undefined): string {
  const month = hanoiDate(startAt).slice(0, 7)
  if (previousStartAt && hanoiDate(previousStartAt).slice(0, 7) === month) return ''
  return `Tháng ${Number(month.slice(5, 7))}, ${month.slice(0, 4)}`
}
