/**
 * Tổng quan xưởng (screen 29, DSH018) — session A, 30/11. Khánh Linh's decisions (deliberate deviations from mockup 29):
 * "Cần bạn xử lý" and "Ngày đã chọn" removed, three equal stat cells, "Đoàn sắp tới" block under the calendar,
 * no "Xem lịch đầy đủ" link and no /provider/[id]/schedule page (SCH139; redirect to the dashboard calendar).
 */
import { existsSync, readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

;(globalThis as { React?: typeof React }).React = React
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => ({ value: 'provider' }) }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), redirect: () => { throw new Error('redirect') }, notFound: () => { throw new Error('notFound') } }))

import { demoRepository } from '@/lib/demo/json-repository'
import { addDays, hanoiDate } from '@/lib/booking/clock'
import ProviderDashboardPage from '@/app/provider/[providerId]/dashboard/page'
import nextConfig from '../../next.config.mjs'

const BAT_TRANG = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'
const render = async () => renderToStaticMarkup(await ProviderDashboardPage({ params: { providerId: BAT_TRANG } }))
const addBooking = (id: string, daysAhead: number, time: string, status: 'On hold' | 'Booked', guests = 8) => {
  const template = demoRepository().find('bookings', row => row.provider_id === BAT_TRANG)!
  const day = addDays(hanoiDate(Date.now()), daysAhead)
  demoRepository().insert('bookings', { ...template, booking_id: id, status, group_size: String(guests), start_at: `${day}T${time}:00+07:00`, end_at: `${day}T${time.slice(0, 2)}:59:00+07:00`,
    hold_expires_at: `${addDays(day, 1)}T09:00:00+07:00`, arrival_at: '' })
}

describe('DSH018 | stats and removed blocks', () => {
  beforeEach(() => demoRepository().reset())
  it('shows three equal stat cells, NGÀY ĐÃ CHỌN, and no "Cần bạn xử lý"', async () => {
    const html = await render()
    expect(html).not.toContain('Cần bạn xử lý')
    expect(html).toContain('NGÀY ĐÃ CHỌN')
    // Design 07/12 (Xưởng H5): labels renamed, see h5-tong-quan.test.ts. Old → new: "Đoàn sắp tới (30 ngày)" → "Đoàn trong 30 ngày tới",
    // "Đã nhận qua QR tháng N" → "Đã nhận tiền", "Trải nghiệm đang hiển thị" → "Trải nghiệm đang hiện", class pv3-stat → pv3-h5-stat.
    expect(html).toContain('Đoàn trong 30 ngày tới')
    expect(html).toContain('Đã nhận tiền')
    expect(html).toContain('Trải nghiệm đang hiện')
    expect([...html.matchAll(/class="pv3-h5-stat"/g)]).toHaveLength(3)
  })
  it('has no link to /schedule ("Xem lịch đầy đủ" removed) and no /edit shortcut, while keeping Create booking', async () => {
    const html = await render()
    const hrefs = [...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map(m => m[1])
    expect(html).not.toContain('Xem lịch đầy đủ')
    expect(hrefs.filter(h => h.endsWith('/schedule'))).toEqual([])
    expect(hrefs).toContain(`/provider/${BAT_TRANG}/bookings/new`)
    expect(hrefs).not.toContain(`/provider/${BAT_TRANG}/edit`)
  })
})

describe('DSH018 | "Các đoàn trong tháng"', () => {
  beforeEach(() => demoRepository().reset())
  it('empty: shows empty state when no bookings exist in the displayed month, plus history link (without edit shortcut)', async () => {
    const html = await render()
    expect(html).toContain('Các đoàn trong tháng')
    expect(html).toContain(`href="/provider/${BAT_TRANG}/bookings"`)
    expect(html).toContain('Lịch sử đặt chỗ ›')
    expect(html).not.toContain(`href="/provider/${BAT_TRANG}/edit"`)
  })
  it('lists all monthly groups (>5) with date, time, experience, company, guests, payment label and detail link', async () => {
    const today = hanoiDate(Date.now())
    const day = Number(today.slice(8, 10))
    const offset = day <= 15 ? 1 : -1
    for (let i = 1; i <= 6; i++) addBooking(`up-${i}`, offset, `${String(7 + i).padStart(2, '0')}:30`, i % 2 ? 'On hold' : 'Booked', 4 + i)
    const html = await render()
    const monthly = html.slice(html.indexOf('pv3-dcal-monthly'))
    expect([...monthly.matchAll(/href="\/provider\/[^"]+\/bookings\/up-\d"/g)]).toHaveLength(6)
    expect(monthly).toContain('08:30')
    expect(monthly).toContain('Chờ thanh toán')
    expect(monthly).toContain('Đã thanh toán')
    expect(monthly).toContain('5 khách')
    expect(monthly).toContain(`href="/provider/${BAT_TRANG}/bookings"`)
    expect(monthly).toContain('Lịch sử đặt chỗ ›')
  })
})

describe('SCH139 page removed', () => {
  it('the route file no longer exists and /provider/:id/schedule redirects (temporary) to the dashboard calendar', async () => {
    expect(existsSync('src/app/provider/[providerId]/schedule/page.tsx')).toBe(false)
    const rules = await nextConfig.redirects!()
    expect(rules).toContainEqual({ source: '/provider/:providerId/schedule', destination: '/provider/:providerId/dashboard#lich', permanent: false })
  })
  it('the dev role switcher no longer links to it', () => {
    expect(readFileSync('src/app/components/RoleSwitcher.tsx', 'utf8')).not.toMatch(/\/schedule`/)
  })
})

import BookingManagementPage from '@/app/provider/[providerId]/bookings/page'
describe('BKG133 | day filter from the dashboard calendar (several groups on one day)', () => {
  beforeEach(() => demoRepository().reset())
  it('date_from = date_to limits the list to that Hanoi day', async () => {
    const run = async (searchParams: Record<string, string>) => renderToStaticMarkup(await BookingManagementPage({ params: { providerId: BAT_TRANG }, searchParams }))
    const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
    expect(text(await run({ date_from: '2026-10-10', date_to: '2026-10-10' }))).toContain('Tất cả 1 ')
    expect(await run({ date_from: '2026-10-10', date_to: '2026-10-10' })).toContain('date_from=2026-10-10&amp;date_to=2026-10-10')
    expect(text(await run({}))).not.toContain('Tất cả 1 ')
  })
})
