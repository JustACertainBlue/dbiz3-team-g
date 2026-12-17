import { describe, expect, it, vi } from 'vitest'
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }) }))
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import EditBookingForm from '@/app/provider/[providerId]/bookings/[bookingId]/edit/EditBookingForm'

// Screen BKG144 "Sửa đặt chỗ" (design 07-sua-dat-cho, 09/12): date + Ca select; the status cards of the old mockup are gone (status changes only on the detail page).
const detail = (status: string) => ({
  booking_id: 'b1', experience_name: 'Nặn gốm', start_at: '2026-11-23T09:00:00+07:00', end_at: '2026-11-23T10:00:00+07:00', group_size: 10, agreed_price: 1425000,
  notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 }, status, last_updated_at: '2026-11-21T09:00:00+07:00',
  actions: { confirm: true, update: true, cancel: true, mark_arrival: false },
}) as never
const slots = [{ start: '09:00', end: '10:00', label: 'Ca sáng' }, { start: '14:00', end: '15:00', label: 'Ca chiều' }]
const html = (withSlots = true) => renderToStaticMarkup(React.createElement(EditBookingForm, { detail: detail('On hold'), backHref: '/back', slots: withSlots ? slots : [] }))

describe('EditBookingForm', () => {
  it('posts, has no status cards', () => {
    const markup = html()
    expect(markup).toMatch(/<form[^>]*method="post"/)
    expect(markup).not.toContain('type="radio"'); expect(markup).not.toContain('Hoàn thành'); expect(markup).not.toContain('Cần ghi lý do')
  })
  it('Ngày + Ca: date input and a select of the experience slots, current slot selected (Hanoi time)', () => {
    const markup = html()
    expect(markup).toMatch(/<input[^>]*data-date-part="day"[^>]*value="23"|<input[^>]*value="23"[^>]*data-date-part="day"/)
    expect(markup).toMatch(/<input[^>]*data-date-part="month"[^>]*value="11"|<input[^>]*value="11"[^>]*data-date-part="month"/)
    expect(markup).toMatch(/<input[^>]*data-date-part="year"[^>]*value="2026"|<input[^>]*value="2026"[^>]*data-date-part="year"/)
    expect(markup).toMatch(/<input[^>]*type="date"[^>]*value="2026-11-23"|<input[^>]*value="2026-11-23"[^>]*type="date"/)
    const select = markup.match(/<select[^>]*id="tm"[\s\S]*?<\/select>/)?.[0] ?? ''
    expect(select).toContain('value="09:00"'); expect(select).toContain('value="14:00"')
    expect(select).toMatch(/<option[^>]*selected[^>]*value="09:00"|<option[^>]*value="09:00"[^>]*selected/)
    expect(markup).not.toContain('datetime-local')
  })
  it('a current start that is not a slot is kept as an extra option so the form does not silently move it', () => {
    const odd = renderToStaticMarkup(React.createElement(EditBookingForm, { detail: { ...(detail('On hold') as object), start_at: '2026-11-23T09:30:00+07:00', end_at: '2026-11-23T10:30:00+07:00' } as never, backHref: '/b', slots }))
    expect(odd).toMatch(/<option[^>]*value="09:30"/); expect(odd).toContain('09:30 · không thuộc ca nào')
  })
  it('an experience without slots falls back to a time input', () => {
    expect(html(false)).toMatch(/<input[^>]*id="tm"[^>]*type="time"|<input[^>]*type="time"[^>]*id="tm"/)
  })
  it('has the Lưu thay đổi button and no JSON policy field', () => {
    const markup = html()
    expect(markup).toContain('Lưu thay đổi'); expect(markup).not.toContain('Cancellation policy')
  })
})
