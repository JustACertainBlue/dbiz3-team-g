// Screens 29 and 30: month calendar days of one provider, from operating hours and On hold / Booked bookings.
import { describe, expect, it } from 'vitest'
import { monthDays, providerStats, upcomingBookings } from '@/lib/provider/month-calendar'

const hours = [1, 2, 3, 4, 5].map(weekday => ({ provider_id: 'p1', weekday: String(weekday), local_start: '08:00', local_end: '17:00' }))
const booking = (id: string, start: string, status: string, group = '10', exp = 'e1') => ({ booking_id: id, agency_id: 'a1', provider_id: 'p1', experience_id: exp, status, start_at: `${start}+07:00`, end_at: `${start.slice(0, 11)}10:00:00+07:00`, group_size: group })
const experiences = [{ experience_id: 'e1', name: 'Nặn gốm thủ công' }]
const agencies = [{ agency_id: 'a1', company_name: 'Du lịch Tràng An' }]

describe('monthDays', () => {
  const days = (bookings: ReturnType<typeof booking>[], today = '2026-11-16') => Object.fromEntries(monthDays({ hours, bookings, experiences, agencies }, '2026-11-01', '2026-11-30', today).map(d => [d.date, d]))
  it('is free on an operating weekday, closed on a day without hours', () => {
    const d = days([])
    expect(d['2026-11-17'].state).toBe('free')   // Tuesday
    expect(d['2026-11-21'].state).toBe('closed') // Saturday
  })
  it('marks past days', () => { expect(days([])['2026-11-10'].past).toBe(true); expect(days([])['2026-11-16'].past).toBe(false) })
  it('On hold → hold, Booked → booked (Booked wins), with the guest count, agency and experience name', () => {
    const d = days([booking('b1', '2026-11-24T09:00:00', 'Booked'), booking('b2', '2026-11-25T09:00:00', 'On hold', '8'), booking('b3', '2026-11-26T09:00:00', 'On hold'), booking('b4', '2026-11-26T11:00:00', 'Booked', '3')])
    expect(d['2026-11-24']).toMatchObject({ state: 'booked', guests: 10, company: 'Du lịch Tràng An', experience: 'Nặn gốm thủ công', bookingId: 'b1' })
    expect(d['2026-11-25']).toMatchObject({ state: 'hold', guests: 8 })
    expect(d['2026-11-26'].state).toBe('booked'); expect(d['2026-11-26'].guests).toBe(13)
  })
  it('ignores Cancelled and Completed bookings and bookings of other months', () => {
    const d = days([booking('b1', '2026-11-24T09:00:00', 'Cancelled'), booking('b2', '2026-11-25T09:00:00', 'Completed'), booking('b3', '2026-12-01T09:00:00', 'Booked')])
    expect(d['2026-11-24'].state).toBe('free'); expect(d['2026-11-25'].state).toBe('free'); expect(Object.keys(d)).toHaveLength(30)
  })
  it('a booking on a closed day still shows', () => {
    expect(days([booking('b1', '2026-11-21T09:00:00', 'Booked')])['2026-11-21'].state).toBe('booked')
  })
})

describe('monthDays | past days (Tổng quan xưởng A, #7)', () => {
  const cells = (bookings: ReturnType<typeof booking>[] = [], today = '2026-11-16') => Object.fromEntries(monthDays({ hours, bookings, experiences, agencies }, '2026-11-01', '2026-11-30', today).map(d => [d.date, d]))
  it('a day before today without a group is never "free" (open or closed weekday alike); today and later keep their state', () => {
    const d = cells()
    expect(d['2026-11-10'].state).toBe('past') // Tuesday, open
    expect(d['2026-11-14'].state).toBe('past') // Saturday, closed
    expect(d['2026-11-16'].state).toBe('free') // today
    expect(d['2026-11-21'].state).toBe('closed')
  })
  it('a past day with a group keeps its booking state, company and guests (mockup 29, 6/11)', () => {
    expect(cells([booking('b1', '2026-11-06T09:00:00', 'Booked')])['2026-11-06']).toMatchObject({ state: 'booked', past: true, guests: 10, company: 'Du lịch Tràng An' })
  })
})

describe('upcomingBookings (Tổng quan xưởng A, #13)', () => {
  const now = Date.parse('2026-11-16T12:00:00+07:00')
  const rows = [booking('past', '2026-11-10T09:00:00', 'Booked'), booking('cancel', '2026-11-20T09:00:00', 'Cancelled'), booking('done', '2026-11-21T09:00:00', 'Completed'),
    booking('l6', '2026-12-30T09:00:00', 'Booked'), booking('l5', '2026-12-05T09:00:00', 'Booked'), booking('l4', '2026-11-30T09:00:00', 'On hold', '7'),
    booking('l3', '2026-11-25T09:00:00', 'Booked'), booking('l2', '2026-11-18T14:30:00', 'On hold', '4'), booking('l1', '2026-11-17T09:00:00', 'Booked'), booking('other', '2026-11-17T08:00:00', 'Booked')]
  rows[rows.length - 1].provider_id = 'p2'
  it('keeps only own On hold / Booked groups from now on, soonest first, at most 5', () => {
    const list = upcomingBookings({ bookings: rows, experiences, agencies }, 'p1', now)
    expect(list.map(r => r.bookingId)).toEqual(['l1', 'l2', 'l3', 'l4', 'l5'])
  })
  it('each row carries date, Hanoi time, experience, company, guests and the payment label', () => {
    const [, second, , fourth] = upcomingBookings({ bookings: rows, experiences, agencies }, 'p1', now)
    expect(second).toMatchObject({ date: '2026-11-18', time: '14:30', experience: 'Nặn gốm thủ công', company: 'Du lịch Tràng An', guests: 4, status: 'On hold', label: 'Chờ thanh toán' })
    expect(fourth).toMatchObject({ guests: 7, label: 'Chờ thanh toán' })
    expect(upcomingBookings({ bookings: rows, experiences, agencies }, 'p1', now)[0].label).toBe('Đã thanh toán')
  })
  it('is empty when nothing is coming', () => { expect(upcomingBookings({ bookings: [rows[0]], experiences, agencies }, 'p1', now)).toEqual([]) })
})

describe('providerStats', () => {
  it('counts groups and guests of On hold / Booked in the next 30 days, and active experiences', () => {
    const now = Date.parse('2026-11-16T00:00:00+07:00')
    const stats = providerStats({ bookings: [booking('a', '2026-11-20T09:00:00', 'Booked', '10'), booking('b', '2026-12-10T09:00:00', 'On hold', '5'), booking('c', '2026-12-30T09:00:00', 'Booked', '9'), booking('d', '2026-11-18T09:00:00', 'Cancelled', '4')],
      experiences: [{ experience_id: 'e1', provider_id: 'p1', archived_at: '' }, { experience_id: 'e2', provider_id: 'p1', archived_at: '2026-10-01' }, { experience_id: 'e3', provider_id: 'p2', archived_at: '' }] }, 'p1', now)
    expect(stats).toEqual({ upcomingGroups: 2, upcomingGuests: 15, activeExperiences: 1 })
  })
})

import { hoursSummary, hoursByWeekday } from '@/lib/provider/month-calendar'
describe('hoursSummary', () => {
  it('groups days with the same hours (screen 29 "Giờ mở cửa")', () => {
    expect(hoursSummary(hours)).toEqual([{ days: 'Thứ 2 – Thứ 6', text: '08:00 – 17:00' }, { days: 'Thứ 7, Chủ nhật', text: 'Nghỉ' }])
  })
  it('lists several windows of one day and splits runs', () => {
    const rows = [{ weekday: '1', local_start: '08:00', local_end: '11:00' }, { weekday: '1', local_start: '13:00', local_end: '17:00' }, { weekday: '2', local_start: '08:00', local_end: '11:00' }, { weekday: '2', local_start: '13:00', local_end: '17:00' }]
    expect(hoursSummary(rows)[0]).toEqual({ days: 'Thứ 2, Thứ 3', text: '08:00 – 11:00, 13:00 – 17:00' })
    expect(hoursSummary([])).toEqual([{ days: 'Thứ 2 – Chủ nhật', text: 'Nghỉ' }])
  })
  it('formats PostgreSQL TIME values without seconds in both opening-hours views', () => {
    const rows = [{ weekday: '3', local_start: '08:00:00', local_end: '17:30:00' }]
    expect(hoursByWeekday(rows)).toEqual({ 3: '08:00 – 17:30' })
    expect(hoursSummary(rows).find(row => row.days === 'Thứ 4')?.text).toBe('08:00 – 17:30')
  })
  it('hoursByWeekday has only open days', () => { expect(hoursByWeekday(hours)).toEqual({ 1: '08:00 – 17:00', 2: '08:00 – 17:00', 3: '08:00 – 17:00', 4: '08:00 – 17:00', 5: '08:00 – 17:00' }) })
})

import { monthWindow } from '@/lib/provider/month-window'
describe('monthWindow', () => {
  it('covers the previous, current and next month', () => {
    expect(monthWindow('2026-11-21')).toEqual({ from: '2026-10-01', to: '2026-12-31' })
    expect(monthWindow('2027-01-31')).toEqual({ from: '2026-12-01', to: '2027-02-28' })
  })
})

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import MonthCalendar from '@/app/provider/v3/MonthCalendar'
import { statusLabel } from '@/lib/status-labels'
;(globalThis as { React?: typeof React }).React = React

// Screen 29: the "Ngày đã chọn" panel was removed from the dashboard on 30/11 (Khánh Linh). What it said now sits in the day cell
// (company + guests / "Chờ thanh toán") and in the "Đoàn sắp tới" block (date · time · experience · company · label; see dsh018-upcoming-groups.test.ts).
describe('MonthCalendar day cell (screen 29, full variant)', () => {
  const panel = (state: 'booked' | 'hold') => {
    const cells = monthDays({ hours, bookings: [booking('b1', '2026-11-24T09:00:00', state === 'booked' ? 'Booked' : 'On hold')], experiences, agencies }, '2026-11-01', '2026-11-30', '2026-11-24')
    return renderToStaticMarkup(React.createElement(MonthCalendar, { cells, today: '2026-11-24', variant: 'full', hoursByWeekday: hoursByWeekday(hours), bookingHref: '/b/__ID__', scheduleHref: '/s' }))
  }
  it('a Booked day shows the company and "10 khách"', () => {
    const html = panel('booked')
    expect(html).toContain('Du lịch Tràng An')
    expect(html).toContain('10 khách')
    expect(html).not.toContain('Đã đặt chỗ')
  })
  it('an On hold day keeps "Chờ thanh toán"', () => { expect(panel('hold')).toContain('Chờ thanh toán') })
  it('the shared Booking status label is the payment wording (UI v3 integration 21/11, was: unchanged)', () => { expect(statusLabel('booking', 'Booked')).toBe('Đã thanh toán') })
})

describe('MonthCalendar | past days and the full variant without the day panel (Tổng quan xưởng A, #7 #13)', () => {
  const build = (variant: 'full' | 'compact', bookings: ReturnType<typeof booking>[] = []) => {
    const cells = monthDays({ hours, bookings, experiences, agencies }, '2026-11-01', '2026-11-30', '2026-11-24')
    return renderToStaticMarkup(React.createElement(MonthCalendar, { cells, today: '2026-11-24', variant, hoursByWeekday: hoursByWeekday(hours), bookingHref: '/b/__ID__', scheduleHref: '/s', bookingsHref: '/l' }))
  }
  const cellOf = (html: string, day: number) => html.match(new RegExp(`<(?:button|a|div)[^>]*role="gridcell"[^>]*>(?:(?!</(?:button|a|div)>).)*<b>${day}</b>`))![0]
  it('compact: a past free day is grey, disabled and never labelled "còn trống"', () => {
    const html = build('compact')
    for (const day of [4, 11, 18]) {
      const cell = cellOf(html, day)
      expect(cell).toContain('disabled')
      expect(cell).not.toContain('--free')
      expect(cell).not.toContain('còn trống')
      expect(cell).toContain('--past')
    }
    expect(cellOf(html, 25)).toContain('--free')
    expect(cellOf(html, 25)).not.toContain('disabled')
  })
  it('full: no "Ngày đã chọn" panel and no "Ngày đang chọn" legend', () => {
    const html = build('full')
    expect(html).not.toContain('NGÀY ĐÃ CHỌN')
    expect(html).not.toContain('Ngày đang chọn')
    expect(html).not.toContain('pv3-cal__panel')
  })
  it('full: one group → link to that booking; several groups → bookings list filtered to that day; no group → not interactive', () => {
    const html = build('full', [booking('b1', '2026-11-24T09:00:00', 'Booked'), booking('b2', '2026-11-26T09:00:00', 'On hold'), booking('b3', '2026-11-26T14:00:00', 'Booked'), booking('b0', '2026-11-06T09:00:00', 'Booked')])
    expect(cellOf(html, 24)).toMatch(/^<a [^>]*href="\/b\/b1"/)
    expect(cellOf(html, 26)).toMatch(/^<a [^>]*href="\/l\?date_from=2026-11-26&amp;date_to=2026-11-26"/)
    expect(cellOf(html, 6)).toMatch(/^<a [^>]*href="\/b\/b0"/) // past day with a group stays clickable
    expect(cellOf(html, 27)).not.toMatch(/^<(?:a|button)/)
  })
})
