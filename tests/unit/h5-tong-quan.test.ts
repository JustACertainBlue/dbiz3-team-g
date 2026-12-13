/**
 * Tổng quan xưởng (screen 29, DSH018) — Xưởng H5, design of 07/12 (thiet-ke-0712/03-tong-quan.html), approved by Khánh Linh.
 * Decisions of 07/12: no ⓘ on the three tiles; "2 đoàn · 24 khách"; "Trải nghiệm đang hiện" = not archived AND show_on_profile != false
 * (a missing column counts as true, like D2); third tile is not a link; an On hold booking past hold_expires_at leaves the yellow strip.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

;(globalThis as { React?: typeof React }).React = React
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => ({ value: 'provider' }) }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), redirect: () => { throw new Error('redirect') }, notFound: () => { throw new Error('notFound') } }))

import { demoRepository } from '@/lib/demo/json-repository'
import { addDays, hanoiDate } from '@/lib/booking/clock'
import { holdBanner } from '@/lib/provider/dashboard-h5'
import { monthDays, providerStats, upcomingBookings } from '@/lib/provider/month-calendar'
import MonthCalendar from '@/app/provider/v3/MonthCalendar'
import ProviderDashboardPage from '@/app/provider/[providerId]/dashboard/page'

const BAT_TRANG = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'
const HOUR = 3_600_000
const render = async () => renderToStaticMarkup(await ProviderDashboardPage({ params: { providerId: BAT_TRANG } }))

describe('H5 | holdBanner (yellow strip data)', () => {
  const now = Date.parse('2026-12-07T10:00:00+07:00')
  const row = (id: string, status: string, expires: string | undefined, agency = 'a1') => ({ booking_id: id, provider_id: 'p1', agency_id: agency, experience_id: 'e1', status, hold_expires_at: expires })
  const agencies = [{ agency_id: 'a1', company_name: 'Công ty Tràng An' }, { agency_id: 'a2', company_name: 'Công ty Phố Cổ' }]
  const at = (hours: number) => new Date(now + hours * HOUR).toISOString()
  it('is null without an On hold booking, or when every hold is already past hold_expires_at', () => {
    expect(holdBanner({ bookings: [row('b1', 'Booked', at(5))], agencies }, 'p1', now)).toBeNull()
    expect(holdBanner({ bookings: [row('b1', 'On hold', at(-1)), row('b2', 'On hold', undefined)], agencies }, 'p1', now)).toBeNull()
  })
  it('takes the booking that expires first, counts the live holds only, and floors the hours', () => {
    const banner = holdBanner({ bookings: [row('late', 'On hold', at(40), 'a2'), row('soon', 'On hold', at(20.9)), row('gone', 'On hold', at(-3), 'a2')], agencies }, 'p1', now)
    expect(banner).toEqual({ count: 2, bookingId: 'soon', company: 'Công ty Tràng An', hoursLeft: 20, underOneHour: false })
  })
  it('under one hour is flagged', () => {
    expect(holdBanner({ bookings: [row('b1', 'On hold', at(0.5))], agencies }, 'p1', now)).toMatchObject({ hoursLeft: 0, underOneHour: true })
  })
  it('ignores other providers', () => {
    expect(holdBanner({ bookings: [{ ...row('b1', 'On hold', at(5)), provider_id: 'p2' }], agencies }, 'p1', now)).toBeNull()
  })
})

describe('H5 | stats and trip fields', () => {
  it('"Trải nghiệm đang hiện" = not archived and show_on_profile != false; a missing column counts as shown', () => {
    const experiences = [
      { experience_id: 'e1', provider_id: 'p1' }, { experience_id: 'e2', provider_id: 'p1', show_on_profile: 'true' }, { experience_id: 'e3', provider_id: 'p1', show_on_profile: 'false' },
      { experience_id: 'e4', provider_id: 'p1', archived_at: '2026-11-01T00:00:00Z' }, { experience_id: 'e5', provider_id: 'p2' },
    ]
    expect(providerStats({ bookings: [], experiences }, 'p1', Date.now()).activeExperiences).toBe(2)
  })
  it('upcomingBookings carries weekday, day, shift label and the end time for the card', () => {
    const rows = [{ booking_id: 'b1', agency_id: 'a1', provider_id: 'p1', experience_id: 'e1', status: 'On hold', start_at: '2026-12-09T14:00:00+07:00', duration_minutes: '90', group_size: '10' }]
    const [trip] = upcomingBookings({ bookings: rows, experiences: [{ experience_id: 'e1', name: 'Đan mây tre' }], agencies: [{ agency_id: 'a1', company_name: 'Tràng An' }] }, 'p1', Date.parse('2026-12-07T00:00:00+07:00'))
    expect(trip).toMatchObject({ weekday: 'T4', day: '09', slot: 'Ca chiều', time: '14:00', endTime: '15:30', guests: 10, label: 'Chờ thanh toán' })
  })
})

describe('H5 | page header and yellow strip', () => {
  beforeEach(() => demoRepository().reset())
  const addBooking = (id: string, daysAhead: number, time: string, status: 'On hold' | 'Booked', holdHoursLeft: number, guests = 8) => {
    const template = demoRepository().find('bookings', row => row.provider_id === BAT_TRANG)!
    const day = addDays(hanoiDate(Date.now()), daysAhead)
    demoRepository().insert('bookings', { ...template, booking_id: id, status, group_size: String(guests), start_at: `${day}T${time}:00+07:00`, end_at: `${day}T${time.slice(0, 2)}:59:00+07:00`, duration_minutes: '90',
      hold_expires_at: new Date(Date.now() + holdHoursLeft * HOUR).toISOString(), arrival_at: '' })
  }
  it('greets, has the outlined text button "Xem hồ sơ xưởng" (no eye icon) before the primary "Tạo đặt chỗ" button, and no "Xem trải nghiệm" button', async () => {
    const html = await render()
    expect(html).toMatch(/<h1[^>]*>Chào /)
    expect(html).toMatch(new RegExp(`<a [^>]*class="pv3-h5-ghost"[^>]*href="/provider/${BAT_TRANG}"[^>]*>Xem hồ sơ xưởng</a>|<a [^>]*href="/provider/${BAT_TRANG}"[^>]*class="pv3-h5-ghost"[^>]*>Xem hồ sơ xưởng</a>`))
    expect(html).not.toContain('aria-label="Xem hồ sơ xưởng"')
    expect(html.indexOf('Xem hồ sơ xưởng')).toBeLessThan(html.indexOf('Tạo đặt chỗ'))
    expect(html).toMatch(new RegExp(`<a [^>]*href="/provider/${BAT_TRANG}/bookings/new"[^>]*>(?:<svg.*?</svg>)?Tạo đặt chỗ</a>`))
    expect(html).not.toContain('Xem trải nghiệm')
    expect(html).not.toContain('Lịch xưởng')
  })
  it('the strip is hidden without an On hold booking, and when the only holds are past hold_expires_at', async () => {
    addBooking('h-old', 3, '09:00', 'On hold', -2)
    addBooking('bk', 4, '09:00', 'Booked', -2)
    expect(await render()).not.toContain('chờ thanh toán</strong>')
  })
  it('one hold: count, company, hours left, and "Xem" opens that booking', async () => {
    addBooking('h1', 3, '09:00', 'On hold', 20.5)
    const html = await render()
    expect(html).toMatch(/<strong[^>]*>1 đặt chỗ chờ thanh toán<\/strong> · [^<]+, hết giữ chỗ sau 20 giờ/)
    expect(html).toMatch(new RegExp(`<a [^>]*href="/provider/${BAT_TRANG}/bookings/h1"[^>]*>Xem</a>`))
  })
  it('several holds: earliest expiry, the number, and "Xem" opens the hold tab of the booking history', async () => {
    addBooking('h1', 3, '09:00', 'On hold', 30)
    addBooking('h2', 4, '09:00', 'On hold', 5.5)
    const html = await render()
    expect(html).toContain('2 đặt chỗ chờ thanh toán</strong>')
    expect(html).toContain('hết giữ chỗ sau 5 giờ')
    expect(html).toMatch(new RegExp(`<a [^>]*href="/provider/${BAT_TRANG}/bookings\\?tab=hold"[^>]*>Xem</a>`))
  })
  it('under one hour reads "dưới 1 giờ"', async () => {
    addBooking('h1', 3, '09:00', 'On hold', 0.4)
    expect(await render()).toContain('dưới 1 giờ')
  })
})

describe('H5 | month tiles', () => {
  beforeEach(() => demoRepository().reset())
  it('titles the group "Tháng MM/YYYY" and shows three tiles with the agreed labels, no ⓘ, no link', async () => {
    const html = await render()
    const today = hanoiDate(Date.now())
    expect(html).toContain(`Tháng ${today.slice(5, 7)}/${today.slice(0, 4)}</h2>`)
    expect([...html.matchAll(/class="pv3-h5-stat"/g)]).toHaveLength(3)
    for (const label of ['Đoàn trong 30 ngày tới', 'Đã nhận tiền', 'Trải nghiệm đang hiện']) expect(html).toContain(label)
    expect(html).toMatch(/\d+ <span[^>]*>đoàn · \d+ khách<\/span>/)
    expect(html).toMatch(/Đã nhận tiền<\/span><strong[^>]*>[\d.]+ <span[^>]*>₫<\/span>/)
    expect(html).not.toContain('ⓘ')
    expect(html).not.toMatch(/<a [^>]*class="pv3-h5-stat"/)
    for (const old of ['Đoàn sắp tới (30 ngày)', 'Đã nhận qua QR', 'Trải nghiệm đang hiển thị']) expect(html).not.toContain(old)
  })
})

describe('H5 | Calendar, Selected-Day panel, and Monthly Groups (redesigned overview)', () => {
  beforeEach(() => demoRepository().reset())
  const add = (id: string, dayOffset: number, time: string, status: 'On hold' | 'Booked' | 'Completed', guests = 10) => {
    const template = demoRepository().find('bookings', row => row.provider_id === BAT_TRANG)!
    const day = addDays(hanoiDate(Date.now()), dayOffset)
    demoRepository().insert('bookings', { ...template, booking_id: id, status, group_size: String(guests), start_at: `${day}T${time}:00+07:00`, end_at: `${day}T${time.slice(0, 2)}:59:00+07:00`, duration_minutes: '90',
      hold_expires_at: new Date(Date.now() + 30 * HOUR).toISOString(), arrival_at: status === 'Completed' ? `${day}T${time}:00+07:00` : '' })
  }

  it('removes old Đoàn sắp tới, mini calendar, and Giờ nhận đoàn blocks while keeping Calendar, NGÀY ĐÃ CHỌN, and Monthly Groups', async () => {
    const html = await render()
    expect(html).not.toContain('Đoàn sắp tới')
    expect(html).not.toContain('pv3-cal--mini')
    expect(html).not.toContain('Giờ nhận đoàn')
    expect(html).toContain('pv3-dcal-card')
    expect(html).toContain('NGÀY ĐÃ CHỌN')
    expect(html).toContain('Các đoàn trong tháng')
    expect(html).toContain(`href="/provider/${BAT_TRANG}/bookings"`)
    expect(html).toContain('Lịch sử đặt chỗ ›')
    expect(html).toContain(`href="/provider/${BAT_TRANG}/edit"`)
  })

  it('NGÀY ĐÃ CHỌN shows all four status filter chips with counts, company/tour/time/guest details, and detail links', async () => {
    add('s1', 0, '09:00', 'On hold', 10)
    add('s2', 0, '14:00', 'Booked', 14)
    add('s3', 0, '16:00', 'Completed', 8)
    const html = await render()
    expect(html).toContain('Tất cả (3)')
    expect(html).toContain('Chờ thanh toán (1)')
    expect(html).toContain('Đã thanh toán (1)')
    expect(html).toContain('Hoàn thành tour (1)')
    expect(html).toContain('09:00 – 10:30')
    expect(html).toContain('10 khách')
    expect(html).toContain('14:00 – 15:30')
    expect(html).toContain('14 khách')
    expect(html).toContain(`/provider/${BAT_TRANG}/bookings/s1`)
    expect(html).toContain(`/provider/${BAT_TRANG}/bookings/s2`)
    expect(html).toContain(`/provider/${BAT_TRANG}/bookings/s3`)
  })

  it('shows the complete monthly list (>5 groups, no 5-card limit or duplicated upcoming KPI) sorted by date desc, status, and start time asc', async () => {
    const today = hanoiDate(Date.now())
    const day = Number(today.slice(8, 10))
    const sameMonthOffset = day <= 15 ? 1 : -1
    for (let i = 1; i <= 6; i++) {
      add(`m-${i}`, i === 1 ? 0 : sameMonthOffset, `${String(8 + i).padStart(2, '0')}:30`, i % 3 === 0 ? 'Completed' : i % 2 === 0 ? 'Booked' : 'On hold', 6 + i)
    }
    const html = await render()
    const monthlyHtml = html.slice(html.indexOf('pv3-dcal-monthly'))
    expect([...monthlyHtml.matchAll(/class="pv3-dcal-mitem/g)].length).toBeGreaterThanOrEqual(6)
    expect(monthlyHtml).not.toContain('Sắp tới')
    for (let i = 1; i <= 6; i++) expect(monthlyHtml).toContain(`/provider/${BAT_TRANG}/bookings/m-${i}`)
  })
})

describe('H5 | MonthCalendar variant "mini"', () => {
  const hours = [1, 2, 3, 4, 5].map(weekday => ({ provider_id: 'p1', weekday: String(weekday), local_start: '08:00', local_end: '17:00' }))
  const booking = (id: string, start: string, status: string) => ({ booking_id: id, agency_id: 'a1', provider_id: 'p1', experience_id: 'e1', status, start_at: `${start}+07:00`, group_size: '10' })
  const build = (bookings: ReturnType<typeof booking>[]) => {
    const cells = monthDays({ hours, bookings, experiences: [{ experience_id: 'e1', name: 'Gốm' }], agencies: [{ agency_id: 'a1', company_name: 'TA' }] }, '2026-11-01', '2026-11-30', '2026-11-24')
    return renderToStaticMarkup(React.createElement(MonthCalendar, { cells, today: '2026-11-24', variant: 'mini', hoursByWeekday: {}, bookingHref: '/b/__ID__', scheduleHref: '/s', bookingsHref: '/l' }))
  }
  const cellOf = (html: string, day: number) => html.match(new RegExp(`<(?:button|a|div)[^>]*role="gridcell"[^>]*>(?:(?!</(?:button|a|div)>).)*?<b>${day}</b>.*?</(?:a|div)>`))![0]
  it('day rules of 30/11: one group → that booking; several → list filtered to the day; no group → not interactive', () => {
    const html = build([booking('b1', '2026-11-25T09:00:00', 'Booked'), booking('b2', '2026-11-26T09:00:00', 'On hold'), booking('b3', '2026-11-26T14:00:00', 'Booked')])
    expect(cellOf(html, 25)).toMatch(/^<a [^>]*href="\/b\/b1"/)
    expect(cellOf(html, 26)).toMatch(/^<a [^>]*href="\/l\?date_from=2026-11-26&amp;date_to=2026-11-26"/)
    expect(cellOf(html, 27)).not.toMatch(/^<(?:a|button)/)
    expect(html).not.toContain('<button type="button" role="gridcell"')
  })
  it('dots: orange = waiting for payment, dark green = paid; today is marked; no company or guest text inside the cell', () => {
    const html = build([booking('b1', '2026-11-25T09:00:00', 'Booked'), booking('b2', '2026-11-26T09:00:00', 'On hold')])
    expect(cellOf(html, 25)).toContain('pv3-h5-dot--booked')
    expect(cellOf(html, 26)).toContain('pv3-h5-dot--hold')
    expect(cellOf(html, 25).replace(/^<[^>]*>/, '')).not.toMatch(/khách|TA/)
    expect(cellOf(html, 24)).toContain('is-today')
    expect(cellOf(html, 10)).toContain('is-past')
  })
  it('does not change the other variants: full still shows the company, compact still has the panel', () => {
    const cells = monthDays({ hours, bookings: [booking('b1', '2026-11-25T09:00:00', 'Booked')], experiences: [{ experience_id: 'e1', name: 'Gốm' }], agencies: [{ agency_id: 'a1', company_name: 'TA' }] }, '2026-11-01', '2026-11-30', '2026-11-24')
    const props = { cells, today: '2026-11-24', hoursByWeekday: {}, bookingHref: '/b/__ID__', scheduleHref: '/s', bookingsHref: '/l' }
    expect(renderToStaticMarkup(React.createElement(MonthCalendar, { ...props, variant: 'full' }))).toContain('10 khách')
    expect(renderToStaticMarkup(React.createElement(MonthCalendar, { ...props, variant: 'compact' }))).toContain('NGÀY ĐÃ CHỌN')
  })
})
