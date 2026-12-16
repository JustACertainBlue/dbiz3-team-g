import { describe, expect, it } from 'vitest'
import {
  encodeBookingEvent, eventCardActions, eventCardView, parseBookingEvent, requestCardActions, requestCardView,
  type BookingEventPayload,
} from '@/lib/booking/booking-event-card'

// H19 (design 12/12, screens 11-tin-tu-dong-xuong / -cong-ty): the wording of every automatic booking card, per role.
// Values are the ones of the design; the server fills them from the booking (names, times and money are real data).
const base: Omit<BookingEventPayload, 'type' | 'v' | 'event'> = {
  booking_id: 'b-1', experience_name: 'Khâu nón lá mini cùng thợ làng', agency_name: 'Công ty Lữ hành Mây Ngàn',
  provider_name: 'Xưởng nón Mai Khê', start_at: '2026-10-31T09:00:00+07:00', end_at: '2026-10-31T10:30:00+07:00',
  group_size: 12, total: 2394000, discount_percent: 5, hold_expires_at: '2026-10-22T18:00:00+07:00', slot_label: 'Ca sáng',
  address: 'Chuông, Thanh Oai, Hà Nội', reason: '', changes: [],
}
const event = (kind: BookingEventPayload['event'], extra: Partial<BookingEventPayload> = {}): BookingEventPayload =>
  parseBookingEvent(encodeBookingEvent({ ...base, event: kind, ...extra }))!
const after = { group_size: 15, total: 2992500 }

describe('H19 card text: created', () => {
  it('workshop: "Bạn đã tạo đặt chỗ", on its own side, rows, discount and hold line', () => {
    const card = eventCardView(event('created'), 'provider')
    expect(card.label).toBe('Tin tự động')
    expect(card.side).toBe('mine')
    expect(card.title).toBe('Bạn đã tạo đặt chỗ')
    expect(card.lead).toBe('Đã gửi cho Công ty Lữ hành Mây Ngàn. Đặt chỗ đang chờ công ty thanh toán.')
    expect(card.rows).toEqual([
      { label: 'Trải nghiệm', value: 'Khâu nón lá mini cùng thợ làng' },
      { label: 'Thời gian', value: 'Thứ Bảy, 31/10/2026 · 09:00–10:30' },
      { label: 'Số khách', value: '12 khách' },
      { label: 'Tổng tiền', value: '2.394.000 ₫ (đã giảm 5%)' },
    ])
    expect(card.hold).toBe('Giữ chỗ đến 18:00 Thứ Năm, 22/10/2026')
  })
  it('agency: "Xưởng đã giữ chỗ cho đoàn của bạn" on the workshop side; no discount note when there is none', () => {
    const card = eventCardView(event('created', { discount_percent: 0 }), 'agency')
    expect(card.side).toBe('theirs')
    expect(card.title).toBe('Xưởng đã giữ chỗ cho đoàn của bạn')
    expect(card.lead).toBe('Xưởng nón Mai Khê đã giữ chỗ theo yêu cầu của bạn. Vui lòng hoàn tất thanh toán trước hạn để chốt lịch.')
    expect(card.rows.at(-1)).toEqual({ label: 'Tổng tiền', value: '2.394.000 ₫' })
    expect(card.hold).toBe('Giữ chỗ đến 18:00 Thứ Năm, 22/10/2026')
  })
})

describe('H19 card text: updated (old → new lines)', () => {
  const changes = [
    { field: 'group_size' as const, before: '12', after: '15' },
    { field: 'total' as const, before: '2394000', after: '2992500' },
    { field: 'conditions' as const, before: '', after: 'Xưởng chuẩn bị 15 bộ dụng cụ cỡ nhỏ.' },
  ]
  it('workshop', () => {
    const card = eventCardView(event('updated', { ...after, changes }), 'provider')
    expect(card.side).toBe('mine')
    expect(card.title).toBe('Bạn đã cập nhật đặt chỗ')
    expect(card.lead).toBe('Công ty Lữ hành Mây Ngàn đã được báo các thay đổi sau.')
    expect(card.changes).toEqual([
      { label: 'Số khách', before: '12 khách', after: '15 khách' },
      { label: 'Tổng tiền', before: '2.394.000 ₫', after: '2.992.500 ₫' },
      { label: 'Điều kiện', text: 'thêm "Xưởng chuẩn bị 15 bộ dụng cụ cỡ nhỏ."' },
    ])
    expect(card.footnote).toBe('Thời gian giữ chỗ không đổi: đến 18:00 Thứ Năm, 22/10/2026.')
  })
  it('agency', () => {
    const card = eventCardView(event('updated', { ...after, changes }), 'agency')
    expect(card.side).toBe('theirs')
    expect(card.title).toBe('Xưởng đã cập nhật đặt chỗ')
    expect(card.lead).toBe('Xưởng nón Mai Khê vừa thay đổi một số thông tin. Vui lòng xem lại trước khi thanh toán.')
    expect(card.changes).toHaveLength(3)
  })
  it('time, removed and replaced conditions', () => {
    const card = eventCardView(event('updated', { changes: [
      { field: 'time', before: '2026-10-31T09:00:00+07:00|2026-10-31T10:30:00+07:00', after: '2026-11-01T14:00:00+07:00|2026-11-01T15:30:00+07:00' },
      { field: 'conditions', before: 'Mang giày kín.', after: '' },
    ] }), 'provider')
    expect(card.changes).toEqual([
      { label: 'Thời gian', before: 'Thứ Bảy, 31/10/2026 · 09:00–10:30', after: 'Chủ nhật, 01/11/2026 · 14:00–15:30' },
      { label: 'Điều kiện', text: 'bỏ "Mang giày kín."' },
    ])
    const replaced = eventCardView(event('updated', { changes: [{ field: 'conditions', before: 'A.', after: 'B.' }] }), 'agency')
    expect(replaced.changes).toEqual([{ label: 'Điều kiện', before: '"A."', after: '"B."' }])
  })
})

describe('H19 card text: payment, confirmation, arrival', () => {
  it('paid: agency side, both roles', () => {
    const p = event('paid', after)
    const workshop = eventCardView(p, 'provider')
    expect(workshop.side).toBe('theirs')
    expect(workshop.title).toBe('Công ty đã báo hoàn tất thanh toán')
    expect(workshop.lead).toBe('Công ty Lữ hành Mây Ngàn báo đã thanh toán. Hãy kiểm tra tài khoản và xác nhận đã nhận tiền để chốt đặt chỗ.')
    expect(workshop.rows).toEqual([
      { label: 'Số tiền', value: '2.992.500 ₫' },
      { label: 'Thời gian', value: 'Thứ Bảy, 31/10/2026 · 09:00–10:30 · 15 khách' },
    ])
    const agency = eventCardView(p, 'agency')
    expect(agency.side).toBe('mine')
    expect(agency.title).toBe('Bạn đã báo hoàn tất thanh toán')
    expect(agency.lead).toBe('Xưởng sẽ kiểm tra và xác nhận đã nhận tiền. Bạn sẽ nhận được tin khi xưởng xác nhận.')
    expect(agency.rows).toEqual(workshop.rows)
  })
  it('booked', () => {
    const p = event('booked', after)
    const workshop = eventCardView(p, 'provider')
    expect(workshop.title).toBe('Bạn đã xác nhận nhận tiền – đặt chỗ đã chốt')
    expect(workshop.lead).toBe('Lịch ca sáng Thứ Bảy, 31/10/2026 đã giữ cho đoàn 15 khách của Công ty Lữ hành Mây Ngàn.')
    expect(workshop.rows).toEqual([])
    const agency = eventCardView(p, 'agency')
    expect(agency.side).toBe('theirs')
    expect(agency.title).toBe('Xưởng đã xác nhận thanh toán – đặt chỗ đã chốt')
    expect(agency.lead).toBe('Hẹn gặp đoàn 15 khách lúc 09:00 Thứ Bảy, 31/10/2026 tại Chuông, Thanh Oai, Hà Nội. Vui lòng đến trước giờ hẹn 10–15 phút.')
    expect(eventCardView(event('booked', { address: '' }), 'agency').lead).toBe('Hẹn gặp đoàn 12 khách lúc 09:00 Thứ Bảy, 31/10/2026. Vui lòng đến trước giờ hẹn 10–15 phút.')
  })
  it('booked without a named slot uses the real hours', () => {
    expect(eventCardView(event('booked', { slot_label: '' }), 'provider').lead)
      .toBe('Lịch ca 09:00–10:30 Thứ Bảy, 31/10/2026 đã giữ cho đoàn 12 khách của Công ty Lữ hành Mây Ngàn.')
  })
  it('completed', () => {
    const p = event('completed', after)
    expect(eventCardView(p, 'provider')).toMatchObject({ side: 'mine', title: 'Bạn đã xác nhận đoàn đã đến', lead: 'Đặt chỗ chuyển sang Hoàn thành. Công ty Lữ hành Mây Ngàn đã được báo.' })
    expect(eventCardView(p, 'agency')).toMatchObject({
      side: 'theirs', title: 'Đoàn đã hoàn thành trải nghiệm',
      lead: 'Xưởng nón Mai Khê xác nhận đoàn 15 khách đã hoàn thành "Khâu nón lá mini cùng thợ làng". Cảm ơn bạn đã đồng hành cùng xưởng!',
    })
  })
})

describe('H19 card text: cancellations and expiry', () => {
  it('workshop cancels, with the reason', () => {
    const p = event('cancelled_provider', { ...after, reason: 'Xưởng có việc đột xuất ngày 31/10.', refund_amount: 1_500_000, refund_percent: 100 })
    expect(eventCardView(p, 'provider')).toMatchObject({
      side: 'mine', title: 'Xưởng đã hủy đặt chỗ',
      lead: 'Xưởng Xưởng nón Mai Khê đã hủy đặt chỗ "Khâu nón lá mini cùng thợ làng". Xưởng cần hoàn lại toàn bộ số tiền đã nhận từ công ty du lịch, tương đương 1.500.000 ₫ (100%).',
      rows: [{ label: 'Lý do', value: 'Xưởng có việc đột xuất ngày 31/10.' }],
    })
    expect(eventCardView(p, 'agency')).toMatchObject({
      side: 'theirs', title: 'Xưởng đã hủy đặt chỗ',
      lead: 'Xưởng Xưởng nón Mai Khê đã hủy đặt chỗ "Khâu nón lá mini cùng thợ làng". Xưởng cần hoàn lại toàn bộ số tiền đã nhận từ công ty du lịch, tương đương 1.500.000 ₫ (100%).',
      rows: [{ label: 'Lý do', value: 'Xưởng có việc đột xuất ngày 31/10.' }],
    })
  })
  it('agency cancels, with the reason', () => {
    const p = event('cancelled_agency', { ...after, reason: 'Đoàn đổi lịch sang tháng sau.', refund_percent: 75, refund_amount: 1_125_000, before_deadline: true })
    expect(eventCardView(p, 'provider')).toMatchObject({
      side: 'theirs', title: 'Công ty du lịch đã hủy đặt chỗ',
      lead: 'Công ty Lữ hành Mây Ngàn đã hủy đặt chỗ "Khâu nón lá mini cùng thợ làng". Theo thỏa thuận giữa hai bên, công ty được hoàn lại 75% số tiền đã thanh toán, tương đương 1.125.000 ₫.',
      rows: [{ label: 'Lý do', value: 'Đoàn đổi lịch sang tháng sau.' }],
    })
    expect(eventCardView(p, 'agency')).toMatchObject({
      side: 'mine', title: 'Công ty du lịch đã hủy đặt chỗ',
      lead: 'Công ty Lữ hành Mây Ngàn đã hủy đặt chỗ "Khâu nón lá mini cùng thợ làng". Theo thỏa thuận giữa hai bên, công ty được hoàn lại 75% số tiền đã thanh toán, tương đương 1.125.000 ₫.',
      rows: [{ label: 'Lý do', value: 'Đoàn đổi lịch sang tháng sau.' }],
    })
  })
  it('expiry is a system card in the middle', () => {
    const p = event('expired', after)
    const workshop = eventCardView(p, 'provider')
    expect(workshop).toMatchObject({
      side: 'center', label: 'Tin tự động của hệ thống', title: 'Đặt chỗ đã tự huỷ vì hết thời gian giữ chỗ',
      lead: 'Đặt chỗ của Công ty Lữ hành Mây Ngàn ngày 31/10/2026 (15 khách) chưa được thanh toán trước 18:00 Thứ Năm, 22/10/2026 nên đã tự huỷ. Ca này đã được mở lại.',
    })
    expect(eventCardView(p, 'agency')).toMatchObject({
      side: 'center', label: 'Tin tự động của hệ thống',
      lead: 'Đặt chỗ ngày 31/10/2026 (15 khách) chưa được thanh toán trước 18:00 Thứ Năm, 22/10/2026 nên đã tự huỷ. Nếu vẫn muốn tham gia, hãy nhắn xưởng để giữ chỗ lại.',
    })
  })
})

describe('H19 payload', () => {
  it('only a booking_event JSON parses; plain old Booking Update text does not', () => {
    expect(parseBookingEvent('Đặt chỗ chờ thanh toán: X')).toBeNull()
    expect(parseBookingEvent('{"type":"booking_request","v":1}')).toBeNull()
    expect(parseBookingEvent(encodeBookingEvent({ ...base, event: 'paid' }))?.event).toBe('paid')
  })
})

describe('H19 buttons follow the CURRENT booking state', () => {
  const ids = { providerId: 'p-1', agencyId: 'a-1' }
  const now = new Date('2026-10-21T10:00:00+07:00')
  const hold = { status: 'On hold', paid_reported: false, hold_expires_at: '2026-10-22T18:00:00+07:00' }

  it('every card has "Xem đặt chỗ" to the detail of the viewer', () => {
    expect(eventCardActions(event('completed'), 'provider', { status: 'Completed', paid_reported: true, hold_expires_at: '' }, ids, now))
      .toEqual([{ kind: 'view', label: 'Xem đặt chỗ', href: '/provider/p-1/bookings/b-1' }])
    expect(eventCardActions(event('completed'), 'agency', { status: 'Completed', paid_reported: true, hold_expires_at: '' }, ids, now))
      .toEqual([{ kind: 'view', label: 'Xem đặt chỗ', href: '/agency/a-1/bookings/b-1' }])
    expect(eventCardActions(event('expired'), 'agency', undefined, ids, now)).toEqual([{ kind: 'view', label: 'Xem đặt chỗ', href: '/agency/a-1/bookings/b-1' }])
  })
  it('"Hoàn tất thanh toán" (agency, hold card): only while On hold, not yet reported and the hold has not ended', () => {
    const pay = { kind: 'primary', label: 'Hoàn tất thanh toán', href: '/agency/a-1/bookings/b-1#hoan-tat-thanh-toan' }
    expect(eventCardActions(event('created'), 'agency', hold, ids, now)).toContainEqual(pay)
    expect(eventCardActions(event('created'), 'provider', hold, ids, now)).not.toContainEqual(expect.objectContaining({ kind: 'primary' }))
    expect(eventCardActions(event('created'), 'agency', { ...hold, paid_reported: true }, ids, now)).not.toContainEqual(pay)
    expect(eventCardActions(event('created'), 'agency', { ...hold, status: 'Booked' }, ids, now)).not.toContainEqual(pay)
    expect(eventCardActions(event('created'), 'agency', { ...hold, status: 'Cancelled' }, ids, now)).not.toContainEqual(pay)
    expect(eventCardActions(event('created'), 'agency', hold, ids, new Date('2026-10-22T18:00:00+07:00'))).not.toContainEqual(pay)
  })
  it('"Xác nhận đã nhận tiền" (workshop, paid card): only while On hold; it leads to the existing "Đã nhận tiền" button', () => {
    const confirm = { kind: 'primary', label: 'Xác nhận đã nhận tiền', href: '/provider/p-1/bookings/b-1#da-nhan-tien' }
    const reported = { ...hold, paid_reported: true }
    expect(eventCardActions(event('paid'), 'provider', reported, ids, now)).toEqual([{ kind: 'view', label: 'Xem đặt chỗ', href: '/provider/p-1/bookings/b-1' }, confirm])
    expect(eventCardActions(event('paid'), 'agency', reported, ids, now)).not.toContainEqual(confirm)
    expect(eventCardActions(event('paid'), 'provider', { ...reported, status: 'Booked' }, ids, now)).not.toContainEqual(confirm)
    expect(eventCardActions(event('paid'), 'provider', { ...reported, status: 'Cancelled' }, ids, now)).not.toContainEqual(confirm)
  })
})

describe('H19 request card', () => {
  const card = {
    type: 'booking_request' as const, v: 1 as const, experience_id: 'e-1', experience_name: 'Khâu nón lá mini cùng thợ làng',
    date: '2026-10-31', slot_start: '09:00', slot_end: '10:30', group_size: 12, note: 'Đoàn học sinh lớp 8, cần hướng dẫn chậm.',
  }
  it('rows with the real slot hours (not "buổi sáng"), header by role', () => {
    const view = requestCardView(card, 'Âu Minh Khoa', false)
    expect(view.heading).toBe('Âu Minh Khoa · Yêu cầu báo giá')
    expect(view.title).toBe('Yêu cầu báo giá')
    expect(view.rows).toEqual([
      { label: 'Trải nghiệm', value: 'Khâu nón lá mini cùng thợ làng' },
      { label: 'Ngày mong muốn', value: 'Thứ Bảy, 31/10/2026 · 09:00–10:30' },
      { label: 'Số khách', value: '12 khách' },
      { label: 'Ghi chú', value: 'Đoàn học sinh lớp 8, cần hướng dẫn chậm.' },
    ])
    expect(requestCardView({ ...card, note: '', slot_start: '', slot_end: '' }, 'Âu Minh Khoa', true)).toMatchObject({
      heading: 'Bạn · Yêu cầu báo giá', rows: [expect.anything(), { label: 'Ngày mong muốn', value: 'Thứ Bảy, 31/10/2026' }, expect.anything()],
    })
  })
  it('workshop button: create while unused and the chat is open; "Đã tạo đặt chỗ · Xem" once a booking was made from it', () => {
    expect(requestCardActions('m-1', 'provider', { createdBookingId: '', chatActive: true }, { providerId: 'p-1', agencyId: '' }))
      .toEqual([{ kind: 'primary', label: 'Tạo đặt chỗ từ yêu cầu này', href: '/provider/p-1/bookings/new?request=m-1' }])
    expect(requestCardActions('m-1', 'provider', { createdBookingId: 'b-9', chatActive: true }, { providerId: 'p-1', agencyId: '' }))
      .toEqual([{ kind: 'view', label: 'Đã tạo đặt chỗ · Xem', href: '/provider/p-1/bookings/b-9' }])
    expect(requestCardActions('m-1', 'provider', { createdBookingId: '', chatActive: false }, { providerId: 'p-1', agencyId: '' })).toEqual([])
    expect(requestCardActions('m-1', 'agency', { createdBookingId: '', chatActive: true }, { providerId: '', agencyId: 'a-1' })).toEqual([])
  })
})

describe('H19 | the card fits chat_messages.text varchar(4000)', () => {
  it('a very long cancel reason and two 1000-character conditions are shortened with "…" so the JSON stays ≤ 4000 characters', () => {
    const lines = Array.from({ length: 1000 }, () => '\n').join('') // 1000 characters, 2000 once JSON-escaped
    const text = encodeBookingEvent({
      ...base, event: 'updated', reason: 'Lý do '.repeat(1000),
      changes: [{ field: 'conditions', before: lines, after: 'Đ'.repeat(1000) }],
    })
    expect([...text].length).toBeLessThanOrEqual(4000)
    const parsed = parseBookingEvent(text)!
    expect(parsed.reason.startsWith('Lý do Lý do')).toBe(true)
    expect(parsed.reason.endsWith('…')).toBe(true)
    expect(parsed.changes[0].field).toBe('conditions')
  })
  it('a normal card is not touched', () => {
    const payload = { ...base, event: 'cancelled_provider' as const, reason: 'Thợ chính bị ốm' }
    expect(parseBookingEvent(encodeBookingEvent(payload))).toMatchObject({ reason: 'Thợ chính bị ốm' })
  })
})
