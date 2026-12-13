'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import type { ScheduleEvent, TripState } from '@/lib/booking/agency-schedule'

type FilterKey = 'all' | TripState

interface SelectedDaySidebarProps {
  agencyId: string
  longDate: string
  selectedDate: string | null
  today: string
  events: ScheduleEvent[]
  stateLabels: Record<TripState, string>
}

export default function SelectedDaySidebar({
  agencyId,
  longDate,
  selectedDate,
  today,
  events,
  stateLabels,
}: SelectedDaySidebarProps) {
  const [filter, setFilter] = useState<FilterKey>('all')

  const counts: Record<FilterKey, number> = {
    all: events.length,
    hold: events.filter(e => e.state === 'hold').length,
    booked: events.filter(e => e.state === 'booked').length,
    done: events.filter(e => e.state === 'done').length,
  }

  const chips: { key: FilterKey; label: string }[] = [
    { key: 'all', label: 'Tất cả' },
    { key: 'hold', label: stateLabels.hold },
    { key: 'booked', label: stateLabels.booked },
    { key: 'done', label: stateLabels.done },
  ]

  const visible = filter === 'all' ? events : events.filter(e => e.state === filter)

  return (
    <aside className="v3s-side" aria-label="Ngày đã chọn">
      <p className="v3s-eb">NGÀY ĐÃ CHỌN</p>
      <p className="v3s-date">{longDate}</p>

      <div className="v3s-fchips" role="tablist" aria-label="Lọc theo trạng thái">
        {chips.map(chip => {
          const active = filter === chip.key
          return (
            <button
              key={chip.key}
              type="button"
              role="tab"
              aria-selected={active}
              className={`v3s-fchip${active ? ' is-active' : ''}`}
              onClick={() => setFilter(chip.key)}
            >
              {chip.label} <span>{counts[chip.key]}</span>
            </button>
          )
        })}
      </div>

      {events.length > 0 ? (
        visible.length > 0 ? (
          <ul className="v3s-slist">
            {visible.map(trip => (
              <li key={trip.bookingId} className="v3s-sitem">
                <span className={`v3l-pill v3l-pill--${trip.state}`}>{stateLabels[trip.state]}</span>
                <div className="v3s-srow">
                  <p className="v3s-sname">{trip.name}</p>
                  <Link
                    href={`/agency/${agencyId}/bookings/${trip.bookingId}`}
                    className="v3s-sarrow"
                    aria-label={`Xem chi tiết ${trip.name}`}
                  >
                    <ChevronRight size={18} aria-hidden="true" />
                  </Link>
                </div>
                <p className="v3s-smeta">{trip.time} · {trip.provider} · {trip.guests} khách</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="v3s-sempty">Không có chuyến nào ở trạng thái này.</p>
        )
      ) : selectedDate && (
        <>
          <p style={{ margin: 0 }}>Chưa có chuyến nào trong ngày này.</p>
          {selectedDate < today
            ? <button className="v3l-btn" type="button" disabled>Tìm trải nghiệm cho ngày này</button>
            : <Link className="v3l-btn" href={`/explore/search?date=${selectedDate}`}>Tìm trải nghiệm cho ngày này</Link>}
        </>
      )}
    </aside>
  )
}
