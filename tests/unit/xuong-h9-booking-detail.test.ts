import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

;(globalThis as { React?: typeof React }).React = React

const cookie = vi.hoisted(() => ({ account: 'provider' }))
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => ({ value: cookie.account }) }) }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  redirect: () => { throw new Error('redirect') },
  notFound: () => { throw new Error('notFound') },
}))

import { demoRepository } from '@/lib/demo/json-repository'
import ProviderBookingDetailPage from '@/app/provider/[providerId]/bookings/[bookingId]/page'
import BookingActionsBar from '@/app/provider/[providerId]/bookings/[bookingId]/BookingActionsBar'
import { CancelDialog } from '@/app/provider/[providerId]/bookings/[bookingId]/CancelDialog'
import { postStatusChange } from '@/app/provider/[providerId]/bookings/[bookingId]/status-change'
import { bookingActions } from '@/lib/booking/booking-actions'

// H9 (Xưởng, 08/12): workshop booking detail on the design of 07/12 (06-chi-tiet-dat-cho). Wording is the design's.
const PROVIDER_ID = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'
const HOLD = '5782011c-b56d-5b61-bc01-80dd210c769c' // seed: Booked 2026-10-05… we move it to the state under test
const START_OF = '2026-10-05T09:00:00+07:00'
const html = async (id: string) => renderToStaticMarkup(await ProviderBookingDetailPage({ params: { providerId: PROVIDER_ID, bookingId: id } }))
const row = (id: string) => demoRepository().find('bookings', r => r.booking_id === id)!
const agencyName = (id: string) => demoRepository().find('agency_profiles', r => r.agency_id === row(id).agency_id)!.company_name
const set = (id: string, changes: Record<string, string>) => demoRepository().update('bookings', r => r.booking_id === id, changes)
const history = (id: string, rows: Array<[string | null, string, string, string]>) => {
  demoRepository().remove('booking_status_history', r => r.booking_id === id)
  rows.forEach(([from, to, at, reason], index) => demoRepository().insert('booking_status_history', {
    history_id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`, booking_id: id, from_status: from ?? '', to_status: to,
    changed_by: 'c2c7fe0d-e2cb-5402-ac90-3cd427c2e669', changed_at: at, reason,
  }))
}
const owner = 'Kiều Anh Thư'

describe('H9 | workshop booking detail', () => {
  beforeEach(() => { demoRepository().reset(); cookie.account = 'provider'; vi.useFakeTimers(); vi.setSystemTime(new Date('2026-09-25T09:00:00+07:00')) })
  afterEach(() => { vi.useRealTimers() })

  it('Chờ thanh toán: agency name is the H1 with the status label, one banner, edit + "Huỷ đặt chỗ" + "Đã nhận tiền" only', async () => {
    set(HOLD, { status: 'On hold', hold_expires_at: '2026-09-28T06:00:00+07:00', start_at: '2026-10-05T09:00:00+07:00', note: 'Có 2 trẻ em', paid_reported_at: '2026-09-24T10:00:00+07:00', agreed_conditions: 'Xưởng chuẩn bị thêm 2 bộ dụng cụ cho trẻ em.\nĐoàn đến sớm 15 phút.' })
    history(HOLD, [[null, 'On hold', '2026-09-23T08:00:00+07:00', 'Khởi tạo giữ chỗ']])
    const page = await html(HOLD)
    expect(page).toMatch(new RegExp(`<h1[^>]*>${agencyName(HOLD)}</h1>`))
    expect(page).toContain('Chờ thanh toán')
    expect(page).toContain('Chờ công ty thanh toán')
    expect(page).toMatch(/Giữ chỗ đến 06:00, Thứ Hai 28\/09 \(còn 2 ngày 21 giờ\)\./)
    expect(page).toContain('aria-label="Sửa đặt chỗ"')
    expect(page).toContain('Huỷ đặt chỗ')
    expect(page).toContain('Đã nhận tiền')
    for (const gone of ['Nhắn tin', 'Cập nhật', 'Đánh dấu đoàn đã đến', 'Đoàn đã đến</button>', 'Tất cả đặt chỗ', 'Mã HAB', 'Thông tin đặt chỗ', 'Tổng tiền', 'báo thanh toán', 'Công ty lữ hành đã báo']) expect(page, gone).not.toContain(gone)
    expect(page).toContain('Lịch sử đặt chỗ')
    expect(page).toContain('Điều kiện đã thống nhất')
    expect(page).toContain('Xưởng chuẩn bị thêm 2 bộ dụng cụ cho trẻ em.')
  })

  it('every status has exactly the four labels of the design, and a past Booked tour keeps "Đã thanh toán" (decision 08/12)', async () => {
    set(HOLD, { status: 'Booked' })
    expect(await html(HOLD)).toContain('Đã thanh toán')
    vi.setSystemTime(new Date('2026-10-06T09:00:00+07:00'))
    const past = await html(HOLD)
    expect(past).toContain('Đã thanh toán')
    for (const gone of ['Chờ xác nhận đoàn đã đến', 'Tour sắp tới', 'Đã đặt', 'Chưa thanh toán']) expect(past, gone).not.toContain(gone)
    set(HOLD, { status: 'Completed' })
    expect(await html(HOLD)).toContain('Hoàn thành')
    set(HOLD, { status: 'Cancelled' })
    expect(await html(HOLD)).toContain('Đã huỷ')
  })

  it('Đã thanh toán before the start: "Đoàn đã đến" is dimmed with the tooltip "Chưa tới giờ bắt đầu"; after the start it is live', async () => {
    set(HOLD, { status: 'Booked', start_at: START_OF })
    history(HOLD, [[null, 'On hold', '2026-09-23T08:00:00+07:00', 'Khởi tạo giữ chỗ'], ['On hold', 'Booked', '2026-09-24T08:00:00+07:00', 'Xác nhận đặt chỗ']])
    const before = await html(HOLD)
    expect(before).toMatch(/<button[^>]*aria-disabled="true"[^>]*title="Chưa tới giờ bắt đầu"[^>]*>[^<]*(<svg.*?<\/svg>)?Đoàn đã đến/s)
    expect(before).toContain('Đã nhận ')
    expect(before).toContain('Lịch đã chốt.')
    expect(before).toContain('Đoàn đến thì bấm “Đoàn đã đến”.')
    expect(before).not.toContain('aria-label="Sửa đặt chỗ"') // H12: the pencil is only for Chờ thanh toán
    expect(before).not.toMatch(/<button[^>]*>(<svg.*?<\/svg>)?Đã nhận tiền/s) // the step of the same name is not a button
    vi.setSystemTime(new Date('2026-10-05T09:30:00+07:00'))
    const after = await html(HOLD)
    expect(after).not.toContain('Chưa tới giờ bắt đầu')
    expect(after).not.toContain('aria-disabled="true"')
  })

  it('progress: three steps with time and person from the history; the step after the last done one says "Bước tiếp theo"', async () => {
    set(HOLD, { status: 'Booked', start_at: START_OF })
    history(HOLD, [[null, 'On hold', '2026-09-23T08:00:00+07:00', 'Khởi tạo giữ chỗ'], ['On hold', 'Booked', '2026-09-24T08:30:00+07:00', 'Xác nhận đặt chỗ']])
    const page = await html(HOLD)
    expect(page).toContain(`08:00, 23/09 · ${owner}`)
    expect(page).toContain(`08:30, 24/09 · ${owner}`)
    expect(page.match(/Bước tiếp theo/g)).toHaveLength(1)
    expect(page).toContain('aria-label="Tiến trình đặt chỗ"')
    for (const title of ['Giữ chỗ', 'Đã nhận tiền', 'Đoàn đã đến']) expect(page).toContain(title)
  })

  it('Hoàn thành: no action buttons, banner with the arrival time from arrival_at', async () => {
    set(HOLD, { status: 'Completed', arrival_at: '2026-10-05T09:30:00+07:00' })
    history(HOLD, [[null, 'On hold', '2026-09-23T08:00:00+07:00', 'Khởi tạo giữ chỗ'], ['On hold', 'Booked', '2026-09-24T08:00:00+07:00', 'Xác nhận'], ['Booked', 'Completed', '2026-10-05T09:31:00+07:00', 'Xác nhận đoàn đã đến']])
    const page = await html(HOLD)
    expect(page).toContain('Tour đã hoàn thành')
    expect(page).toContain('Đoàn đến lúc 09:30, Thứ Hai 05/10/2026.')
    for (const gone of ['Sửa đặt chỗ', 'Huỷ đặt chỗ', 'Đã nhận tiền</button>', 'Đoàn đã đến</button>']) expect(page, gone).not.toContain(gone)
    expect(page).toContain('09:31, 05/10')
  })

  it('Đã huỷ: banner with time and reason, red stop step, history "Huỷ đặt chỗ: …", no buttons', async () => {
    set(HOLD, { status: 'Cancelled' })
    history(HOLD, [[null, 'On hold', '2026-09-23T08:00:00+07:00', 'Khởi tạo giữ chỗ'], ['On hold', 'Cancelled', '2026-09-24T14:20:00+07:00', 'Đoàn đổi sang tuần sau']])
    const page = await html(HOLD)
    expect(page).toContain('Đặt chỗ đã huỷ lúc 14:20, 24/09')
    expect(page).toContain('Lý do: Đoàn đổi sang tuần sau')
    expect(page).toContain('Huỷ đặt chỗ: Đoàn đổi sang tuần sau')
    expect(page).toContain('h9-step--stop')
    expect(page).toContain('14:20, 24/09 · ' + owner)
    expect(page).not.toContain('Sửa đặt chỗ')
    expect(page).not.toMatch(/<button[^>]*>[^<]*Huỷ đặt chỗ/)
  })

  it('cards: three tiles, money lines with a big total and the policy, empty values muted, conditions hidden when NULL', async () => {
    set(HOLD, { status: 'On hold', hold_expires_at: '2026-09-28T06:00:00+07:00', group_size: '8', agreed_price_total: '1400000', note: '', contact_name: '', contact_phone: '', agreed_conditions: '' })
    history(HOLD, [[null, 'On hold', '2026-09-23T08:00:00+07:00', 'Khởi tạo giữ chỗ']])
    const page = await html(HOLD)
    for (const heading of ['Đoàn và lịch', 'Tiền', 'Yêu cầu và điều kiện', 'Công ty lữ hành', 'Lịch sử thay đổi']) expect(page, heading).toContain(heading)
    for (const label of ['Ngày', 'Ca', 'Số khách', 'Trải nghiệm', 'Tổng', 'Chính sách huỷ', 'Người phụ trách', 'Điện thoại', 'Email', 'Yêu cầu riêng của đoàn']) expect(page, label).toContain(`>${label}<`)
    expect(page).toContain('8 khách')
    expect(page).toContain('Báo trước 24 giờ, hoàn 80%')
    expect(page).toContain('1.400.000 ₫')
    expect(page.match(/Chưa cung cấp/g)).toHaveLength(2)
    expect(page).toContain('>Không có<')
    expect(page).toMatch(/<a href="mailto:[^"]+@[^"]+"/)
    expect(page).toContain('href="/explore/experiences/')
    expect(page).not.toContain('Điều kiện đã thống nhất')
  })

  it('does not render for a Provider that does not own the booking', async () => {
    cookie.account = 'agency'
    expect(await html(HOLD)).toContain('Chỉ xưởng sở hữu')
  })
})

describe('H9 | action bar', () => {
  const bar = (status: string, now: string) => renderToStaticMarkup(React.createElement(BookingActionsBar, { providerId: 'p', bookingId: 'b', status, actions: bookingActions(status, new Date(now), '2026-10-05T09:00:00+07:00', 'provider') }))
  it('shows only what the status allows, in the design order (edit, cancel, primary)', () => {
    const hold = bar('On hold', '2026-09-25T09:00:00+07:00')
    expect(hold.indexOf('Sửa đặt chỗ')).toBeLessThan(hold.indexOf('Huỷ đặt chỗ'))
    expect(hold.indexOf('Huỷ đặt chỗ')).toBeLessThan(hold.indexOf('Đã nhận tiền'))
    expect(hold).not.toContain('Đoàn đã đến')
    const booked = bar('Booked', '2026-10-05T10:00:00+07:00')
    expect(booked).toContain('Đoàn đã đến')
    expect(booked).not.toContain('Đã nhận tiền')
    expect(booked).not.toContain('aria-disabled')
    expect(bar('Completed', '2026-10-06T10:00:00+07:00')).not.toMatch(/button|href/)
    expect(bar('Cancelled', '2026-10-06T10:00:00+07:00')).not.toMatch(/button|href/)
  })
  it('the edit icon opens the edit page of the booking', () => {
    expect(bar('On hold', '2026-09-25T09:00:00+07:00')).toContain('href="/provider/p/bookings/b/edit"')
  })
})

describe('H9 | cancel dialog', () => {
  it('asks for a reason, with the wording of the design', () => {
    const open = renderToStaticMarkup(React.createElement(CancelDialog, { open: true, reason: '', pending: false, onReason: () => {}, onKeep: () => {}, onConfirm: () => {} }))
    for (const text of ['Bạn chắc chắn muốn hủy đặt chỗ này?', 'Lý do huỷ', 'Công ty lữ hành thấy lý do này ở chi tiết đặt chỗ của họ.', 'placeholder="VD: Xưởng nghỉ đột xuất ngày này"', 'Quay lại', 'Xác nhận hủy đặt chỗ']) expect(open, text).toContain(text)
    expect(open).toMatch(/<button[^>]*disabled[^>]*>Xác nhận hủy đặt chỗ/) // reason is required
    expect(renderToStaticMarkup(React.createElement(CancelDialog, { open: false, reason: '', pending: false, onReason: () => {}, onKeep: () => {}, onConfirm: () => {} }))).toBe('')
  })
})

describe('H9 | status change toasts (H1 toast)', () => {
  const toasts = () => { const calls: unknown[][] = []; return { calls, toast: { success: (...a: unknown[]) => { calls.push(['success', ...a]); return 1 }, error: (...a: unknown[]) => { calls.push(['error', ...a]); return 2 } } } }
  const reply = (ok: boolean, body: unknown) => (async () => ({ ok, json: async () => body })) as unknown as typeof fetch
  it('success: "Đã lưu thay đổi" with the sub line of the action, then the page refreshes', async () => {
    const { calls, toast } = toasts(); const done = vi.fn()
    await postStatusChange({ bookingId: 'b', body: { target_status: 'Booked' }, toast, onDone: done, fetchImpl: reply(true, { data: {} }) })
    await postStatusChange({ bookingId: 'b', body: { target_status: 'Cancelled', cancellation_reason: 'x' }, toast, onDone: done, fetchImpl: reply(true, { data: {} }) })
    expect(calls).toEqual([['success', 'Đã lưu thay đổi', 'Đã nhận tiền'], ['success', 'Đã lưu thay đổi', 'Đã huỷ đặt chỗ']])
    expect(done).toHaveBeenCalledTimes(2)
  })
  it('failure: "Chưa lưu được thay đổi" + the server reason + a retry that posts again', async () => {
    const { calls, toast } = toasts(); let hits = 0
    const fetchImpl = (async () => { hits += 1; return { ok: hits > 1, json: async () => (hits > 1 ? { data: {} } : { error: { code: 'CONFLICT', message: 'Đặt chỗ đã đổi trạng thái' } }) } }) as unknown as typeof fetch
    await postStatusChange({ bookingId: 'b', body: { target_status: 'Booked' }, toast, onDone: () => {}, fetchImpl })
    expect(calls[0].slice(0, 2)).toEqual(['error', 'Chưa lưu được thay đổi'])
    const options = calls[0][2] as { detail: string; onRetry: () => void }
    expect(options.detail).toBe('Đặt chỗ đã đổi trạng thái')
    options.onRetry()
    await vi.waitFor(() => expect(calls[1]).toEqual(['success', 'Đã lưu thay đổi', 'Đã nhận tiền']))
  })
  it('a network failure says so instead of throwing', async () => {
    const { calls, toast } = toasts()
    await postStatusChange({ bookingId: 'b', body: { target_status: 'Booked' }, toast, onDone: () => {}, fetchImpl: (async () => { throw new Error('offline') }) as unknown as typeof fetch })
    expect((calls[0][2] as { detail: string }).detail).toBe('Không kết nối được máy chủ. Thử lại.')
  })
})
