'use client'
// Month calendar of screens 29 (mini since the design of 07/12: 36 px cells + dots; full: names and guests in the cells, no longer used by the page) and 30/33 (compact: day numbers only), with the
// "Ngày đã chọn" panel (compact only: the full variant of the dashboard has no panel, a day with a group links to it). Cells are computed on the server (src/lib/provider/month-calendar.ts); this only draws and navigates.
import React, { useState } from 'react'
import Link from 'next/link'
import type { DayCell } from '@/lib/provider/month-calendar'

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']
const LONG = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']
const LEGEND: Array<[string, string]> = [['free', 'Còn trống'], ['hold', 'Có đoàn giữ chỗ'], ['booked', 'Đã có đoàn'], ['closed', 'Xưởng nghỉ']]

function longDate(date: string) {
  const [y, m, d] = date.split('-').map(Number)
  return `${LONG[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`
}
const isoWeekday = (date: string) => { const w = new Date(`${date}T12:00:00Z`).getUTCDay(); return w === 0 ? 7 : w }

export default function MonthCalendar({ cells, today, variant, hoursByWeekday, bookingHref, scheduleHref, bookingsHref }: {
  cells: DayCell[]; today: string; variant: 'full' | 'compact' | 'mini'
  /** ISO weekday (1-7) → "08:00 – 17:00"; missing = closed. */
  hoursByWeekday: Record<number, string>
  bookingHref: string; scheduleHref: string; bookingsHref?: string
}) {
  const months = Array.from(new Set(cells.map(cell => cell.date.slice(0, 7))))
  const todayMonth = today.slice(0, 7)
  const [month, setMonth] = useState(months.includes(todayMonth) ? todayMonth : months[0])
  const byDate = new Map(cells.map(cell => [cell.date, cell]))
  const firstFree = cells.find(cell => cell.date >= today && cell.state !== 'closed')
  const [selected, setSelected] = useState<string>(byDate.has(today) ? today : (firstFree?.date ?? cells[0]?.date))
  const index = months.indexOf(month)
  const dayHref = (cell: DayCell) => (cell.groups ?? 0) > 1
    ? `${bookingsHref ?? ''}${(bookingsHref ?? '').includes('?') ? '&' : '?'}date_from=${cell.date}&date_to=${cell.date}`
    : bookingHref.replace('__ID__', cell.bookingId ?? '')
  const monthCells = cells.filter(cell => cell.date.startsWith(month))
  const offset = monthCells.length ? isoWeekday(monthCells[0].date) - 1 : 0
  const [year, mm] = month.split('-')
  const current = byDate.get(selected)
  const full = variant === 'full'
  const chevron = (dir: 'prev' | 'next') => <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={dir === 'prev' ? 'm15 18-6-6 6-6' : 'm9 18 6-6-6-6'} /></svg>
  if (variant === 'mini') {
    // Xưởng H5 (design 07/12, 03-tong-quan): a day with a group links like the full variant (one → booking, several → list of the day); other days are not interactive.
    const dayCells = monthCells.map(cell => {
      const day = Number(cell.date.slice(8))
      const open = cell.state === 'free' || (Boolean(cell.guests) && Boolean(hoursByWeekday[isoWeekday(cell.date)]))
      const tone = cell.past ? 'past' : open ? 'open' : 'closed'
      const stateText = { free: 'còn trống', hold: 'chờ thanh toán', booked: 'đã thanh toán', closed: 'xưởng nghỉ', past: 'đã qua' }[cell.state]
      const label = `${longDate(cell.date)}, ${stateText}${cell.guests ? `, ${cell.guests} khách` : ''}`
      const className = `pv3-h5-day pv3-h5-day--${tone}${cell.past ? ' is-past' : ''}${cell.date === today ? ' is-today' : ''}`
      const inner = <><b>{day}</b>{cell.guests ? <i className={`pv3-h5-dot pv3-h5-dot--${cell.state === 'hold' ? 'hold' : 'booked'}`} aria-hidden="true" /> : null}</>
      return cell.guests
        ? <Link key={cell.date} role="gridcell" aria-label={label} className={className} href={dayHref(cell)}>{inner}</Link>
        : <div key={cell.date} role="gridcell" aria-label={label} className={className}>{inner}</div>
    })
    return <div className="pv3-cal--mini">
      <h2 className="pv3-h5-h2">Tháng {mm}/{year}
        <span className="pv3-h5-h2__tools">
          <button type="button" className="pv3-h5-ib pv3-h5-ib--s" aria-label="Tháng trước" title="Tháng trước" disabled={index <= 0} onClick={() => setMonth(months[index - 1])}>{chevron('prev')}</button>
          <button type="button" className="pv3-h5-ib pv3-h5-ib--s" aria-label="Tháng sau" title="Tháng sau" disabled={index >= months.length - 1} onClick={() => setMonth(months[index + 1])}>{chevron('next')}</button>
        </span></h2>
      <div className="pv3-h5-wd">{WEEKDAYS.map(day => <span key={day}>{day}</span>)}</div>
      <div className="pv3-h5-grid" role="grid" aria-label={`Lịch tháng ${mm}/${year}`}>
        {Array.from({ length: offset }, (_, i) => <span key={`o${i}`} />)}
        {dayCells}
      </div>
      <ul className="pv3-h5-legend">
        <li><i className="pv3-h5-sw pv3-h5-sw--open" />Mở cửa</li>
        <li><i className="pv3-h5-dot pv3-h5-dot--hold" />Chờ thanh toán</li>
        <li><i className="pv3-h5-dot pv3-h5-dot--booked" />Đã có đoàn</li>
        <li><i className="pv3-h5-sw pv3-h5-sw--closed" />Nghỉ</li>
      </ul>
    </div>
  }
  return <div className={`pv3-cal pv3-cal--${variant}`}>
    <div className="pv3-cal__main">
      <div className="pv3-cal__nav">
        <button type="button" className="pv3-iconbtn" aria-label="Tháng trước" disabled={index <= 0} onClick={() => setMonth(months[index - 1])}>{chevron('prev')}</button>
        <strong>Tháng {mm}/{year}</strong>
        <button type="button" className="pv3-iconbtn" aria-label="Tháng sau" disabled={index >= months.length - 1} onClick={() => setMonth(months[index + 1])}>{chevron('next')}</button>
      </div>
      <ul className="pv3-cal__legend">{LEGEND.map(([key, text]) => <li key={key}><i className={`pv3-cal__dot pv3-cal__dot--${key}`} />{text}</li>)}{!full && <li><i className="pv3-cal__dot pv3-cal__dot--selected" />Ngày đang chọn</li>}</ul>
      <div className="pv3-cal__grid" role="grid" aria-label={`Lịch tháng ${mm}/${year}`}>
        {WEEKDAYS.map(day => <div key={day} className="pv3-cal__wd" role="columnheader">{day}</div>)}
        {Array.from({ length: offset }, (_, i) => <span key={`o${i}`} />)}
        {monthCells.map(cell => {
          const day = Number(cell.date.slice(8))
          const stateText = { free: 'còn trống', hold: 'có đoàn giữ chỗ', booked: 'đã có đoàn', closed: 'xưởng nghỉ', past: 'đã qua' }[cell.state]
          const label = `${longDate(cell.date)}, ${stateText}${cell.guests ? `, ${cell.guests} khách` : ''}`
          const className = `pv3-cal__day pv3-cal__day--${cell.state}${cell.past ? ' is-past' : ''}${!full && cell.date === selected ? ' is-selected' : ''}`
          const inner = <>
            <b>{day}</b>
            {full && cell.guests ? <><span className="pv3-cal__sub">{cell.company}</span><span className="pv3-cal__sub pv3-cal__sub--s">{cell.state === 'hold' ? 'Chờ thanh toán' : `${cell.guests} khách`}</span></> : null}
          </>
          // Full variant (dashboard): a day with a group is a link (one group → that booking, several → the list of that day); other days are not interactive.
          if (full) return cell.guests
            ? <Link key={cell.date} role="gridcell" aria-label={label} className={className} href={dayHref(cell)}>{inner}</Link>
            : <div key={cell.date} role="gridcell" aria-label={label} className={className}>{inner}</div>
          return <button key={cell.date} type="button" role="gridcell" aria-selected={cell.date === selected} aria-label={label}
            className={className} disabled={cell.past && !cell.guests} onClick={() => setSelected(cell.date)}>{inner}</button>
        })}
      </div>
    </div>
    {!full && current && <aside className="pv3-cal__panel" aria-live="polite">
      <p className="pv3-cal__eyebrow">NGÀY ĐÃ CHỌN</p>
      <h3 className="pv3-cal__date">{longDate(current.date)}</h3>
      {current.guests
        ? <>
            <p className="pv3-cal__strong">{full ? `${current.company} · ${current.guests} khách` : current.state === 'hold' ? 'Có đoàn giữ chỗ' : 'Đã có đoàn'}</p>
            {full && <p className="pv3-cal__muted">{current.experience} · {current.startTime} · {current.state === 'hold' ? 'Chờ thanh toán' : 'Đã thanh toán'}</p>}
            {full && <Link className="pv3-link" href={bookingHref.replace('__ID__', current.bookingId ?? '')}>Xem đặt chỗ ›</Link>}
            {!full && <Link className="pv3-link" href={scheduleHref}>Mở lịch xưởng ›</Link>}
          </>
        : current.state === 'past' ? <p className="pv3-cal__strong">Ngày đã qua</p>
        : current.state === 'closed' || !hoursByWeekday[isoWeekday(current.date)]
          ? <p className="pv3-cal__strong">Xưởng nghỉ</p>
          : <>
              <p className="pv3-cal__strong">Còn trống · {hoursByWeekday[isoWeekday(current.date)]}</p>
              {!full && <p className="pv3-cal__muted">Xưởng còn nhận một đoàn trong ngày này.</p>}
              {!full && <Link className="pv3-link" href={scheduleHref}>Mở lịch xưởng ›</Link>}
            </>}
    </aside>}
  </div>
}
