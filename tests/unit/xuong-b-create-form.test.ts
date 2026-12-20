import { describe, expect, it, vi } from 'vitest'
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }) }))
import React from 'react'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import CreateBookingForm from '@/app/provider/[providerId]/bookings/new/CreateBookingForm'
import EditBookingForm from '@/app/provider/[providerId]/bookings/[bookingId]/edit/EditBookingForm'

// Xưởng B, screen 35 create (#1 company combobox, #2 one guests line, #3 discount %, #4 day note, #5 v3 selects, #6 header) and the edit twin.
const experience = { experience_id: 'e1', name: 'Nặn gốm', duration_minutes: 60, max_participants: 12, price_per_person: 150000, conditions: { notice_period: 24, cancellation_policy: { a: 1 } }, rules: [{ pax: 5, pct: 5 }] }
const hours = [1, 2, 3, 4, 5, 6].map(weekday => ({ weekday, local_start: '08:00:00', local_end: '17:00:00' })) // Sunday closed
const slots = [{ experience_id: 'e1', start: '09:00', end: '10:00', label: 'Ca sáng', weekdays: [1, 2, 3, 4, 5, 6] }, { experience_id: 'e1', start: '14:00', end: '15:00', label: 'Ca chiều', weekdays: [1, 2, 3, 4, 5, 6] }]
const NOW = '2026-11-30T08:00:00+07:00' // Monday
// H8: no experience is chosen for the Provider, so these screens render as if opened from a request card (experience e1 chosen) unless a test says otherwise.
const render = (props: Record<string, unknown> = {}) => renderToStaticMarkup(React.createElement(CreateBookingForm, {
  providerId: 'p1', initialAgency: { agency_id: 'a1', company_name: 'Công ty A' }, experiences: [experience], slots, availability: { hours, bookings: [], nowIso: NOW }, ...props,
  initial: { experienceId: 'e1', ...(props.initial as object | undefined) },
} as never))

describe('#1 company combobox', () => {
  it('is a combobox with the new placeholder, not a select, and the helper line is gone', () => {
    const markup = render()
    expect(markup).toMatch(/<input[^>]*id="ag"[^>]*role="combobox"/)
    expect(markup).not.toMatch(/<select[^>]*id="ag"/)
    expect(markup).toContain('placeholder="Tìm công ty lữ hành"') // was "Tìm công ty lữ hành đã trò chuyện với xưởng" (H8)
    expect(markup).not.toContain('Chỉ hiện công ty lữ hành')
  })
  it('opens with the company of the chat link already chosen', () => {
    expect(render()).toContain('value="Công ty A"') // was initialAgencyId matched in the list of chatted companies (H8)
  })
  it('no company known yet: the box stays enabled (it searches the server); the empty text is in the list, see xuong-h8-create-form', () => {
    const markup = render({ initialAgency: undefined })
    expect(markup).toMatch(/<input[^>]*id="ag"[^>]*role="combobox"/)
    expect(markup).not.toMatch(/<input[^>]*id="ag"[^>]*disabled/)
  })
})

describe('#2 guests message', () => {
  it('over the maximum: one red line (no bold), the grey "Tối đa" line is hidden', () => {
    const markup = render({ initial: { guests: '15' } })
    expect(markup.match(/Tối đa 12 khách/g)).toHaveLength(1)
    expect(markup).toContain('Tối đa 12 khách mỗi ca')
    expect(markup).not.toContain('khách/ca')
    expect(readFileSync('src/app/provider/[providerId]/bookings/new/create-v3.css', 'utf8')).toMatch(/\.v3b-f \.v3-gerr\{[^}]*font-weight:400/)
  })
  it('within the maximum: the grey line stays', () => {
    expect(render({ initial: { guests: '10' } })).toContain('Tối đa 12 khách/ca.')
  })
})

describe('#3 discount percent', () => {
  it('"Giảm giá (%)" is a whole-number input 0–100 defaulting to the group rule of the guests', () => {
    const markup = render({ initial: { guests: '10' } })
    const input = markup.match(/<input[^>]*id="dc"[^>]*>/)?.[0] ?? ''
    expect(input).toContain('type="number"'); expect(input).toContain('min="0"'); expect(input).toContain('max="100"'); expect(input).toContain('step="1"'); expect(input).toContain('value="5"')
    expect(markup).toContain('1.425.000')
  })
  it('a typed discount changes the total: 10 % → 1.350.000, shown as an agreed discount', () => {
    const markup = render({ initial: { guests: '10', discount: '10' } })
    expect(markup).toContain('1.350.000'); expect(markup).toContain('giảm 10% theo thoả thuận')
  })
  it('no group rule reached: the default is 0', () => {
    expect(render({ initial: { guests: '2' } }).match(/<input[^>]*id="dc"[^>]*>/)?.[0]).toContain('value="0"')
  })
})

describe('#4 day note and default date', () => {
  // H27: the slots of Monday 30/11 (09:00, 14:00) start within 24 h of NOW and cannot be held, so the nearest is Tuesday 01/12 (was 30/11).
  it('defaults to the nearest day with a free slot that can be held: Tuesday 01/12 with the green note', () => {
    const markup = render()
    expect(markup).toMatch(/<input[^>]*data-date-part="day"[^>]*value="01"|<input[^>]*value="01"[^>]*data-date-part="day"/)
    expect(markup).toMatch(/<input[^>]*data-date-part="month"[^>]*value="12"|<input[^>]*value="12"[^>]*data-date-part="month"/)
    expect(markup).toMatch(/<input[^>]*data-date-part="year"[^>]*value="2026"|<input[^>]*value="2026"[^>]*data-date-part="year"/)
    expect(markup).toMatch(/<input[^>]*type="date"[^>]*value="2026-12-01"/)
    expect(markup).toContain('Ngày này xưởng còn trống')
  })
  it('a Sunday: red note, no bold, submit locked', () => {
    const markup = render({ initial: { date: '2026-12-06' } })
    expect(markup).toContain('Xưởng nghỉ ngày này, hãy chọn ngày khác')
    expect(markup).toMatch(/<p[^>]*class="v3b-note v3b-note--err"[^>]*>Xưởng nghỉ/)
    expect(markup).toMatch(/<button[^>]*type="submit"[^>]*disabled/)
  })
  it('a past day and a full day have their own wording', () => {
    expect(render({ initial: { date: '2026-11-29' } })).toContain('Ngày này đã qua, hãy chọn ngày khác')
    const bookings = [{ booking_id: 'b', provider_id: 'p1', experience_id: 'e1', status: 'On hold', start_at: '2026-12-01T09:00:00+07:00', end_at: '2026-12-01T10:00:00+07:00', group_size: '5' }, { booking_id: 'c', provider_id: 'p1', experience_id: 'e1', status: 'Booked', start_at: '2026-12-01T14:00:00+07:00', end_at: '2026-12-01T15:00:00+07:00', group_size: '5' }]
    expect(render({ initial: { date: '2026-12-01' }, availability: { hours, bookings, nowIso: NOW } })).toContain('Ngày này đã hết ca trống, hãy chọn ngày khác')
  })
  it('no free day in 30 days: the date stays empty with a red note', () => {
    const markup = render({ availability: { hours: [], bookings: [], nowIso: NOW } })
    expect(markup).toContain('Không còn ngày trống trong 30 ngày tới, hãy chọn ngày khác')
    expect(markup).not.toMatch(/<input[^>]*id="dt"[^>]*value="2026/)
  })
  it('the start-time list offers only the free starts of that day', () => {
    const bookings = [{ booking_id: 'b', provider_id: 'p1', experience_id: 'e1', status: 'On hold', start_at: '2026-12-01T09:00:00+07:00', end_at: '2026-12-01T10:00:00+07:00', group_size: '5' }]
    const select = render({ initial: { date: '2026-12-01' }, availability: { hours, bookings, nowIso: NOW } }).match(/<select[^>]*id="tm"[\s\S]*?<\/select>/)?.[0] ?? ''
    expect(select).toContain('value="14:00"'); expect(select).not.toContain('value="09:00"')
  })
  it('the red notes carry no bold: the class sets weight 400', () => {
    expect(readFileSync('src/app/provider/[providerId]/bookings/new/create-v3.css', 'utf8')).toMatch(/\.v3b-note--err\{[^}]*font-weight:400/)
  })
})

describe('#5 v3 selects', () => {
  it('experience and start time use the shared Select', () => {
    const markup = render({ initial: { date: '2026-12-01' } })
    expect(markup.match(/v3c-select"/g)?.length).toBe(2)
    expect(markup).toMatch(/<select[^>]*id="ex"/); expect(markup).toMatch(/<select[^>]*id="tm"/)
  })
})

describe('#6 header', () => {
  const page = readFileSync('src/app/provider/[providerId]/bookings/new/page.tsx', 'utf8')
  it('no sub line; back link says "Lịch sử đặt chỗ"', () => {
    expect(page).not.toContain('Sau khi đã thống nhất')
    expect(page).toContain('‹ Lịch sử đặt chỗ')
    expect(page).not.toContain('‹ Đặt chỗ<')
  })
  it('the page reads by keys: no whole-table repository.all()', () => {
    expect(page).not.toMatch(/\.all\(/)
  })
})

describe('edit twin (BKG144): same price fields', () => {
  const detail = { booking_id: 'b1', experience_name: 'Nặn gốm', start_at: '2026-11-23T09:00:00+07:00', end_at: '2026-11-23T10:00:00+07:00', group_size: 10, agreed_price: 1425000,
    notice_period: 24, cancellation_policy: { a: 1 }, status: 'On hold', last_updated_at: '2026-11-21T09:00:00+07:00', actions: { confirm: true, update: true, cancel: true, mark_arrival: false } }
  const edit = (agreed = 1425000, props: Record<string, unknown> = {}) => renderToStaticMarkup(React.createElement(EditBookingForm, { detail: { ...detail, agreed_price: agreed } as never, backHref: '/b', pricing: { listPrice: 150000, rules: [{ pax: 5, pct: 5 }] }, ...props }))
  it('per guest, discount % and total replace the single total field', () => {
    const markup = edit()
    expect(markup).not.toContain('Tổng giá cho cả đoàn')
    expect(markup.match(/<input[^>]*id="pp"[^>]*>/)?.[0]).toContain('value="150.000"') // was 150000 (H8: thousands dots)
    expect(markup.match(/<input[^>]*id="dc"[^>]*>/)?.[0]).toContain('value="5"')
    expect(markup).toContain('1.425.000')
  })
  it('a stored total that is not a whole percent of the list price keeps its total (per guest = total ÷ guests, 0 %)', () => {
    const markup = edit(1400000)
    expect(markup.match(/<input[^>]*id="pp"[^>]*>/)?.[0]).toContain('value="140.000"') // was 140000 (H8)
    expect(markup.match(/<input[^>]*id="dc"[^>]*>/)?.[0]).not.toMatch(/value="[1-9]/) // 0 % shows as an empty box with the % unit (H12)
    expect(markup).toContain('1.400.000')
  })
  it('the start-time select is the shared Select', () => {
    expect(edit(1425000, { slots: [{ start: '09:00', end: '10:00', label: 'Ca sáng' }] })).toContain('v3c-select')
  })
})
