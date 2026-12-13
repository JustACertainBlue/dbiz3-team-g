'use client'

import React, { useMemo, useState } from 'react'
import Link from 'next/link'
import { ChevronLeft, ChevronRight, Pencil } from 'lucide-react'
import {
  buildProviderCalendarMonth,
  formatVietnameseLongDate,
  PROVIDER_STATE_LABEL,
  type ProviderCalendarDay,
  type ProviderCalendarEvent,
  type ProviderTripState,
} from '@/lib/provider/dashboard-calendar'

type FilterKey = 'all' | ProviderTripState

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']

function isoWeekday(date: string): number {
  const w = new Date(`${date}T12:00:00Z`).getUTCDay()
  return w === 0 ? 7 : w
}

function defaultSelectedDate(days: readonly ProviderCalendarDay[], today: string): string {
  const todayCell = days.find(d => d.date === today)
  if (todayCell) return todayCell.date
  const firstWithBooking = days.find(d => d.hasBookings)
  if (firstWithBooking) return firstWithBooking.date
  const firstOpen = days.find(d => !d.past && d.state !== 'closed')
  return firstOpen?.date ?? days[0]?.date ?? today
}

function formatTourMeta(event: ProviderCalendarEvent): string {
  const parts = [event.timeRange]
  if (event.experience) parts.push(event.experience)
  if (event.location && event.location !== event.experience) parts.push(event.location)
  parts.push(`${event.guests} khách`)
  return parts.join(' · ')
}

export default function DashboardCalendarSection({
  providerId,
  events,
  hoursByWeekday,
  today,
}: {
  providerId: string
  events: ProviderCalendarEvent[]
  hoursByWeekday: Record<number, string>
  today: string
}) {
  const initialMonth = today.slice(0, 7)
  const [month, setMonth] = useState(initialMonth)
  const model = useMemo(
    () => buildProviderCalendarMonth(events, hoursByWeekday, month, today),
    [events, hoursByWeekday, month, today],
  )
  const [selectedDate, setSelectedDate] = useState<string>(() => defaultSelectedDate(model.days, today))
  const [filter, setFilter] = useState<FilterKey>('all')

  const handleMonthChange = (nextMonth: string) => {
    const nextModel = buildProviderCalendarMonth(events, hoursByWeekday, nextMonth, today)
    setMonth(nextMonth)
    setSelectedDate(defaultSelectedDate(nextModel.days, today))
    setFilter('all')
  }

  const handleSelectDate = (date: string) => {
    setSelectedDate(date)
    setFilter('all')
  }

  const selectedDayCell = model.days.find(d => d.date === selectedDate) ?? null
  const selectedDayEvents = useMemo(
    () =>
      events
        .filter(e => e.date === selectedDate)
        .sort((a, b) => a.startAtMs - b.startAtMs || a.bookingId.localeCompare(b.bookingId)),
    [events, selectedDate],
  )

  const counts: Record<FilterKey, number> = {
    all: selectedDayEvents.length,
    hold: selectedDayEvents.filter(e => e.state === 'hold').length,
    booked: selectedDayEvents.filter(e => e.state === 'booked').length,
    done: selectedDayEvents.filter(e => e.state === 'done').length,
  }

  const chips: Array<{ key: FilterKey; label: string }> = [
    { key: 'all', label: 'Tất cả' },
    { key: 'hold', label: PROVIDER_STATE_LABEL.hold },
    { key: 'booked', label: PROVIDER_STATE_LABEL.booked },
    { key: 'done', label: PROVIDER_STATE_LABEL.done },
  ]

  const visibleDayEvents = filter === 'all'
    ? selectedDayEvents
    : selectedDayEvents.filter(e => e.state === filter)

  const selectedOpenHours = hoursByWeekday[isoWeekday(selectedDate)]

  return (
    <>
      <div className="pv3-dcal-row">
        <section className="pv3-h5-card pv3-dcal-card" aria-label="Lịch tháng">
          <div className="pv3-dcal-head">
            <button
              type="button"
              className="pv3-dcal-nav"
              aria-label="Tháng trước"
              title="Tháng trước"
              onClick={() => handleMonthChange(model.prev)}
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <h2 className="pv3-dcal-title">{model.title}</h2>
            <button
              type="button"
              className="pv3-dcal-nav"
              aria-label="Tháng sau"
              title="Tháng sau"
              onClick={() => handleMonthChange(model.next)}
            >
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>

          <div className="pv3-dcal-wd" aria-hidden="true">
            {WEEKDAYS.map(day => <span key={day}>{day}</span>)}
          </div>

          <div className="pv3-dcal-grid" role="grid" aria-label={`Lịch ${model.title}`}>
            {Array.from({ length: model.leading }, (_, i) => (
              <span key={`blank-${i}`} className="pv3-dcal-blank" aria-hidden="true" />
            ))}
            {model.days.map(day => {
              const isSelected = day.date === selectedDate
              const isToday = day.date === today
              const stateText = day.hasBookings
                ? `${day.bookingCount} đoàn`
                : day.state === 'free'
                  ? 'còn trống'
                  : day.state === 'closed'
                    ? 'xưởng nghỉ'
                    : 'đã qua'
              const className = [
                'pv3-dcal-cell',
                `is-${day.state}`,
                isSelected ? 'is-selected' : '',
                isToday ? 'is-today' : '',
              ].filter(Boolean).join(' ')

              return (
                <button
                  key={day.date}
                  type="button"
                  role="gridcell"
                  aria-selected={isSelected}
                  aria-current={isToday ? 'date' : undefined}
                  aria-label={`${formatVietnameseLongDate(day.date)}, ${stateText}`}
                  className={className}
                  disabled={day.past && !day.hasBookings}
                  onClick={() => handleSelectDate(day.date)}
                >
                  {day.day}
                </button>
              )
            })}
          </div>
        </section>

        <aside className="pv3-h5-card pv3-dcal-side" aria-label="Ngày đã chọn" aria-live="polite">
          <div className="pv3-dcal-side__head">
            <p className="pv3-dcal-eyebrow">NGÀY ĐÃ CHỌN</p>
            <h3 className="pv3-dcal-date">{formatVietnameseLongDate(selectedDate)}</h3>
          </div>

          <div className="pv3-dcal-chips" role="tablist" aria-label="Lọc theo trạng thái">
            {chips.map(chip => {
              const active = filter === chip.key
              return (
                <button
                  key={chip.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`pv3-dcal-chip${active ? ' is-active' : ''}`}
                  onClick={() => setFilter(chip.key)}
                >
                  {chip.label} ({counts[chip.key]})
                </button>
              )
            })}
          </div>

          {selectedDayEvents.length > 0 ? (
            visibleDayEvents.length > 0 ? (
              <ul className="pv3-dcal-slist">
                {visibleDayEvents.map(event => (
                  <li key={event.bookingId} className="pv3-dcal-sitem">
                    <div className="pv3-dcal-sitem__body">
                      <div className="pv3-dcal-sitem__top">
                        <strong className="pv3-dcal-sitem__company">{event.company}</strong>
                        <span className={`pv3-dcal-pill is-${event.state}`}>{event.statusLabel}</span>
                      </div>
                      <p className="pv3-dcal-sitem__meta">{formatTourMeta(event)}</p>
                    </div>
                    <Link
                      href={`/provider/${providerId}/bookings/${event.bookingId}`}
                      className="pv3-dcal-arrow"
                      aria-label={`Xem chi tiết ${event.company} - ${event.experience}`}
                    >
                      <ChevronRight size={18} aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="pv3-dcal-empty">Không có đoàn nào ở trạng thái này.</p>
            )
          ) : (
            <div className="pv3-dcal-emptybox">
              {selectedDayCell?.state === 'past' ? (
                <p className="pv3-dcal-empty">Ngày đã qua, không có đoàn nào.</p>
              ) : selectedDayCell?.state === 'closed' || !selectedOpenHours ? (
                <p className="pv3-dcal-empty">Xưởng nghỉ trong ngày này.</p>
              ) : (
                <>
                  <p className="pv3-dcal-empty-strong">Còn trống · {selectedOpenHours}</p>
                  <p className="pv3-dcal-empty">Chưa có đoàn đặt chỗ trong ngày này.</p>
                </>
              )}
            </div>
          )}
        </aside>
      </div>

      <section className="pv3-dcal-monthly" aria-label={`Các đoàn trong tháng ${model.headingLabel}`}>
        <div className="pv3-dcal-monthly__head">
          <h2 className="pv3-dcal-monthly__h2">Các đoàn trong tháng {model.headingLabel}</h2>
          <div className="pv3-dcal-monthly__actions">
            <Link className="pv3-h5-more" href={`/provider/${providerId}/bookings`}>Lịch sử đặt chỗ ›</Link>
            <Link
              className="pv3-dcal-edit"
              href={`/provider/${providerId}/edit`}
              aria-label="Sửa hồ sơ xưởng"
              title="Sửa hồ sơ xưởng"
            >
              <Pencil size={15} aria-hidden="true" />
            </Link>
          </div>
        </div>
        {model.events.length === 0 ? (
          <div className="pv3-h5-card">
            <p className="pv3-dcal-empty">Chưa có đoàn nào trong tháng này.</p>
          </div>
        ) : (
          <ul className="pv3-dcal-mlist">
            {model.events.map(event => (
              <li key={event.bookingId} className={`pv3-dcal-mitem is-${event.state}`}>
                <div className="pv3-dcal-mdate">
                  <span>{event.weekday}</span>
                  <strong>{event.day}</strong>
                </div>
                <div className="pv3-dcal-mbody">
                  <span className={`pv3-dcal-pill is-${event.state}`}>{event.statusLabel}</span>
                  <strong className="pv3-dcal-mcompany">{event.company}</strong>
                  <p className="pv3-dcal-mmeta">{formatTourMeta(event)}</p>
                </div>
                <Link
                  href={`/provider/${providerId}/bookings/${event.bookingId}`}
                  className="pv3-dcal-arrow"
                  aria-label={`Xem chi tiết ${event.company} ngày ${event.day}/${model.headingLabel}`}
                >
                  <ChevronRight size={18} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}
