import { describe, expect, it } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  buildProviderCalendarEvents,
  buildProviderCalendarMonth,
  formatVietnameseLongDate,
  sortMonthlyEvents,
} from '@/lib/provider/dashboard-calendar'
import DashboardCalendarSection from '@/app/provider/[providerId]/dashboard/DashboardCalendarSection'

;(globalThis as { React?: typeof React }).React = React

describe('provider dashboard calendar helpers', () => {
  const experiences = [
    { experience_id: 'e1', name: 'Làm gốm Bát Tràng', experience_location_address: 'Xưởng gốm Đông Khuê' },
  ]
  const agencies = [
    { agency_id: 'a1', company_name: 'Công ty Du lịch Thăng Long' },
    { agency_id: 'a2', company_name: 'Công ty Lữ hành Tràng An' },
  ]

  it('maps statuses, excludes Cancelled, and extracts time, location, company, and guest count', () => {
    const bookings = [
      { booking_id: 'b1', agency_id: 'a1', experience_id: 'e1', status: 'On hold', start_at: '2026-12-17T09:00:00+07:00', duration_minutes: '90', group_size: '12' },
      { booking_id: 'b2', agency_id: 'a2', experience_id: 'e1', status: 'Booked', start_at: '2026-12-17T14:00:00+07:00', duration_minutes: '60', group_size: '18', conditions_snapshot: JSON.stringify({ location_address: 'Cơ sở 2 Bát Tràng' }) },
      { booking_id: 'b3', agency_id: 'a1', experience_id: 'e1', status: 'Completed', start_at: '2026-12-10T08:00:00+07:00', duration_minutes: '120', group_size: '20' },
      { booking_id: 'b4', agency_id: 'a1', experience_id: 'e1', status: 'Cancelled', start_at: '2026-12-18T09:00:00+07:00', duration_minutes: '60', group_size: '5' },
    ]
    const events = buildProviderCalendarEvents({ bookings, experiences, agencies })
    expect(events).toHaveLength(3)
    expect(events[0]).toMatchObject({
      bookingId: 'b1',
      state: 'hold',
      statusLabel: 'Chờ thanh toán',
      timeRange: '09:00 – 10:30',
      company: 'Công ty Du lịch Thăng Long',
      experience: 'Làm gốm Bát Tràng',
      location: 'Xưởng gốm Đông Khuê',
      guests: 12,
    })
    expect(events[1]).toMatchObject({
      bookingId: 'b2',
      state: 'booked',
      statusLabel: 'Đã thanh toán',
      location: 'Cơ sở 2 Bát Tràng',
    })
    expect(events[2]).toMatchObject({
      bookingId: 'b3',
      state: 'done',
      statusLabel: 'Hoàn thành tour',
    })
  })

  it('applies calendar status priority (hold > booked > done) and preserves open/closed/past logic', () => {
    const bookings = [
      { booking_id: 'b1', agency_id: 'a1', experience_id: 'e1', status: 'Completed', start_at: '2026-12-17T08:00:00+07:00', duration_minutes: '60', group_size: '10' },
      { booking_id: 'b2', agency_id: 'a1', experience_id: 'e1', status: 'Booked', start_at: '2026-12-17T10:00:00+07:00', duration_minutes: '60', group_size: '10' },
      { booking_id: 'b3', agency_id: 'a1', experience_id: 'e1', status: 'On hold', start_at: '2026-12-17T14:00:00+07:00', duration_minutes: '60', group_size: '10' },
      { booking_id: 'b4', agency_id: 'a1', experience_id: 'e1', status: 'Completed', start_at: '2026-12-10T08:00:00+07:00', duration_minutes: '60', group_size: '10' },
      { booking_id: 'b5', agency_id: 'a1', experience_id: 'e1', status: 'Booked', start_at: '2026-12-23T08:00:00+07:00', duration_minutes: '60', group_size: '10' },
    ]
    const events = buildProviderCalendarEvents({ bookings, experiences, agencies })
    const hours = { 1: '08:00 – 17:00', 2: '08:00 – 17:00', 3: '08:00 – 17:00', 4: '08:00 – 17:00', 5: '08:00 – 17:00' }
    const model = buildProviderCalendarMonth(events, hours, '2026-12', '2026-12-13')

    const day17 = model.days.find(d => d.date === '2026-12-17')!
    const day23 = model.days.find(d => d.date === '2026-12-23')!
    const day10 = model.days.find(d => d.date === '2026-12-10')!
    const day11 = model.days.find(d => d.date === '2026-12-11')!
    const day19 = model.days.find(d => d.date === '2026-12-19')! // Saturday (weekday 6, closed)
    const day18 = model.days.find(d => d.date === '2026-12-18')! // Friday (weekday 5, open)

    expect(day17.state).toBe('hold')
    expect(day23.state).toBe('booked')
    expect(day10.state).toBe('done')
    expect(day11.state).toBe('past')
    expect(day19.state).toBe('closed')
    expect(day18.state).toBe('free')
  })

  it('sorts monthly groups by date desc, status priority (hold -> booked -> done), start time asc', () => {
    const bookings = [
      { booking_id: 'done-early', agency_id: 'a1', experience_id: 'e1', status: 'Completed', start_at: '2026-12-17T08:00:00+07:00', duration_minutes: '60', group_size: '10' },
      { booking_id: 'booked-late', agency_id: 'a1', experience_id: 'e1', status: 'Booked', start_at: '2026-12-17T14:00:00+07:00', duration_minutes: '60', group_size: '10' },
      { booking_id: 'booked-early', agency_id: 'a1', experience_id: 'e1', status: 'Booked', start_at: '2026-12-17T09:00:00+07:00', duration_minutes: '60', group_size: '10' },
      { booking_id: 'hold-mid', agency_id: 'a1', experience_id: 'e1', status: 'On hold', start_at: '2026-12-17T11:00:00+07:00', duration_minutes: '60', group_size: '10' },
      { booking_id: 'day24', agency_id: 'a1', experience_id: 'e1', status: 'Booked', start_at: '2026-12-24T09:00:00+07:00', duration_minutes: '60', group_size: '10' },
    ]
    const sorted = sortMonthlyEvents(buildProviderCalendarEvents({ bookings, experiences, agencies }))
    expect(sorted.map(e => e.bookingId)).toEqual([
      'day24',
      'hold-mid',
      'booked-early',
      'booked-late',
      'done-early',
    ])
  })

  it('formats Vietnamese long date and renders Selected-Day chips and Monthly heading', () => {
    expect(formatVietnameseLongDate('2026-12-17')).toBe('Thứ Năm, 17/12/2026')
    const events = buildProviderCalendarEvents({
      bookings: [
        { booking_id: 'b1', agency_id: 'a1', experience_id: 'e1', status: 'On hold', start_at: '2026-12-13T09:00:00+07:00', duration_minutes: '90', group_size: '12' },
        { booking_id: 'b2', agency_id: 'a2', experience_id: 'e1', status: 'Booked', start_at: '2026-12-13T14:00:00+07:00', duration_minutes: '60', group_size: '8' },
      ],
      experiences,
      agencies,
    })
    const html = renderToStaticMarkup(
      React.createElement(DashboardCalendarSection, {
        providerId: 'p1',
        events,
        hoursByWeekday: { 1: '08:00 – 17:00' },
        today: '2026-12-13',
      }),
    )
    expect(html).toContain('NGÀY ĐÃ CHỌN')
    expect(html).toContain('Tất cả (2)')
    expect(html).toContain('Chờ thanh toán (1)')
    expect(html).toContain('Đã thanh toán (1)')
    expect(html).toContain('Hoàn thành tour (0)')
    expect(html).toContain('Các đoàn trong tháng 12/2026')
    expect(html).not.toContain('Sắp tới')
    expect(html).toContain('/provider/p1/bookings/b1')
  })
})
