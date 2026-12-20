import { describe, expect, it, vi } from 'vitest'
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }) }))
import React from 'react'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import EditBookingForm from '@/app/provider/[providerId]/bookings/[bookingId]/edit/EditBookingForm'
import { changedFields, slotChoices, slotLabel, type EditValues } from '@/lib/booking/edit-form-logic'

// Xưởng H12 B (design 07-sua-dat-cho, 09/12): Lưu disabled until something really differs, Ca is a Select of the experience's slots.
const base: EditValues = { date: '2026-12-20', slotStart: '08:30', guests: 6, perGuest: '200000', discount: '9', conditions: '' }
const detail = {
  booking_id: 'b1', experience_name: 'Đan mây tre', start_at: '2026-12-20T08:30:00+07:00', end_at: '2026-12-20T10:00:00+07:00', group_size: 6, agreed_price: 1092000, notice_period: 24,
  cancellation_policy: { before_hours: 24, refund_percent: 80 }, status: 'On hold', last_updated_at: '2026-12-09T09:00:00+07:00', hold_expires_at: '2026-12-11T21:24:00+07:00',
  agency_contact: { company_name: 'Công ty Du lịch Tràng An', contact_info: {} }, actions: { confirm: true, update: true, cancel: true, mark_arrival: false },
}
const slots = [{ start: '08:30', end: '10:00', label: 'Ca sáng' }, { start: '12:00', end: '13:30', label: 'Ca trưa' }, { start: '14:00', end: '15:30', label: 'Ca chiều' }]
const render = () => renderToStaticMarkup(React.createElement(EditBookingForm, { detail, backHref: '/provider/p/bookings/b1', slots, maxGuests: 14, pricing: { listPrice: 200000, rules: [] }, agreedConditions: '' } as never))

describe('changedFields', () => {
  it('nothing differs → none; change → counted; change back → none again', () => {
    expect(changedFields(base, base)).toEqual([])
    expect(changedFields(base, { ...base, guests: 7 })).toEqual(['guests'])
    expect(changedFields(base, { ...base, guests: 7, conditions: 'x' })).toHaveLength(2)
    expect(changedFields(base, { ...{ ...base, guests: 7 }, guests: 6 })).toEqual([])
  })
  it('price and discount count as one change each; whitespace-only conditions equal empty', () => {
    expect(changedFields(base, { ...base, perGuest: '210000', discount: '5' })).toEqual(['perGuest', 'discount'])
    expect(changedFields(base, { ...base, conditions: '   ' })).toEqual([])
  })
})

describe('slotChoices', () => {
  it('shows each slot with its full name and range', () => {
    expect(slotLabel(slots[0])).toBe('Ca sáng 08:30–10:00')
    expect(slotChoices(slots, '08:30').map(o => o.label)).toEqual(['Ca sáng 08:30–10:00', 'Ca trưa 12:00–13:30', 'Ca chiều 14:00–15:30'])
  })
  it('an old booking whose time matches no slot stays selectable, labelled, and is never moved silently', () => {
    const choices = slotChoices(slots, '09:15')
    expect(choices).toHaveLength(4)
    expect(choices.find(o => o.value === '09:15')?.label).toBe('09:15 · không thuộc ca nào')
  })
})

describe('EditBookingForm markup', () => {
  const markup = render()
  it('starts clean: Lưu is disabled and there is no change counter', () => {
    expect(markup.match(/<button[^>]*type="submit"[^>]*>/)?.[0]).toContain('disabled')
    expect(markup).not.toMatch(/thay đổi chưa lưu/)
  })
  it('follows the design: sections, slot select with full labels, unit "khách", conditions textarea, total and hold side column', () => {
    for (const text of ['Đoàn và lịch', 'Giá đã thống nhất', 'Điều kiện đã thống nhất', 'Tổng tiền', 'Giữ chỗ', 'Ca sáng 08:30–10:00', 'Tối đa 14 khách mỗi ca. Đổi ngày giờ không gia hạn thời gian giữ chỗ; nếu ca mới sớm hơn, hạn rút về 24 giờ trước ca mới.', 'Chính sách huỷ'])
      expect(markup, text).toContain(text)
    expect(markup).toContain('<textarea'); expect(markup).toContain('khách</span>')
  })
  it('Giảm giá 0 % shows the placeholder "0" so the box never looks like missing data', () => {
    expect(markup.match(/<input[^>]*id="dc"[^>]*>/)?.[0]).toContain('placeholder="0"')
    const zero = renderToStaticMarkup(React.createElement(EditBookingForm, { detail: { ...detail, agreed_price: 1200000 }, backHref: '/b', slots, maxGuests: 14, pricing: { listPrice: 200000, rules: [] } } as never))
    expect(zero.match(/<input[^>]*id="dc"[^>]*>/)?.[0]).toMatch(/placeholder="0"[^>]*value=""|value=""[^>]*placeholder="0"/)
  })
  it('drops the duplicated blocks and the status picker', () => {
    for (const text of ['HANOI ARTISAN BRIDGE', 'Edit Booking Detail', 'Booking ID', 'Notice period', 'Thời lượng', 'Trạng thái', 'Giờ bắt đầu']) expect(markup, text).not.toContain(text)
  })
  it('uses the shared leave guard (H8) and toasts (H1); keeps the update-booking route', () => {
    const source = readFileSync('src/app/provider/[providerId]/bookings/[bookingId]/edit/EditBookingForm.tsx', 'utf8')
    expect(source).toContain('useLeaveGuard('); expect(source).toContain('leaveDialog'); expect(source).toContain('useToast()'); expect(source).toContain('toast.error(')
    expect(source).toContain("'PATCH'"); expect(source).toContain('/api/bkg/bookings/')
    expect(source).not.toContain('/status`')
  })
  it('the edit page: no header block, redirects when not On hold, reads are keyed', () => {
    const page = readFileSync('src/app/provider/[providerId]/bookings/[bookingId]/edit/page.tsx', 'utf8')
    expect(page).toContain('editBlockedRedirect('); expect(page).toContain('redirect(')
    expect(page).not.toContain('BookingDetailView'); expect(page).not.toMatch(/repository\.all\(|\.all\('/)
    expect(page).toContain('‹ Chi tiết đặt chỗ'); expect(page).toContain('Sửa đặt chỗ')
  })
})

describe('detail page notice', () => {
  it('explains a blocked /edit with a toast and clears the marker', () => {
    const notice = readFileSync('src/app/provider/[providerId]/bookings/[bookingId]/EditBlockedNotice.tsx', 'utf8')
    expect(notice).toContain("'blocked'"); expect(notice).toContain('toast.error('); expect(notice).toContain('replaceState')
    expect(readFileSync('src/app/provider/[providerId]/bookings/[bookingId]/page.tsx', 'utf8')).toContain('<EditBlockedNotice />')
  })
})
