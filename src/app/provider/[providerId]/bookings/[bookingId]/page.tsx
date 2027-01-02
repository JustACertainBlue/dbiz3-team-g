import React from 'react'
import Link from 'next/link'
import { ChevronLeft, Phone } from 'lucide-react'
import AutoRefresh from '@/app/components/AutoRefresh'
import SectionHeading from '@/app/ui-v3/SectionHeading'
import { demoRepository } from '@/lib/db/application-store'
import { bookingView } from '@/lib/booking/booking-view'
import { paymentWasConfirmed } from '@/lib/booking/refund-policy'
import { rulesOf } from '@/lib/booking/group-price'
import { banner, historyItems, moneyLines, policyLine, statusText, statusTone, steps } from '@/lib/booking/provider-detail-view'
import BookingActionsBar from './BookingActionsBar'
import EditBlockedNotice from './EditBlockedNotice'
import { loadProviderBooking } from './load-provider-booking'
import './provider-booking-h9.css'

export const dynamic = 'force-dynamic'

// Screens 10c (On hold), 10 (Booked) and the read-only states: BKG135/BKG136 for the Local Provider, design of 07/12 (06-chi-tiet-dat-cho).
// No QR or bank data: payment is arranged in the chat; the Provider presses "Đã nhận tiền" (On hold → Booked).
// Egress: every read below is keyed (the booking, its history, its experience, its agency, the people named); no whole table.
export default async function ProviderBookingDetailPage({ params }: { params: { providerId: string; bookingId: string } }) {
  const detail = await loadProviderBooking(params.providerId, params.bookingId)
  if (!detail) {
    return <main className="v3a"><h1 className="v3a-name">Chi tiết đặt chỗ</h1><p className="v3a-sm">Chỉ xưởng sở hữu đặt chỗ này mới xem được trang này.</p><Link href="/login">Đăng nhập</Link></main>
  }
  const repository = demoRepository()
  const booking = (await repository.where('bookings', { booking_id: params.bookingId }))[0]!
  const [experiences, agencies, ruleRows, historyRows] = await Promise.all([
    repository.where('experiences', { experience_id: booking.experience_id }),
    repository.where('agency_profiles', { agency_id: booking.agency_id }),
    repository.where('experience_discount_rules', { experience_id: booking.experience_id }),
    repository.where('booking_status_history', { booking_id: booking.booking_id }),
  ])
  const experience = experiences[0], agency = agencies[0]
  const people = [...new Set([agency?.user_id, ...historyRows.map(row => row.changed_by)].filter((id): id is string => !!id))]
  const accounts = people.length ? await repository.where('user_accounts', { user_id: people }) : []
  const names = new Map(accounts.map(row => [row.user_id, row.full_name]))
  const who = (id: string) => (id ? names.get(id) ?? '' : 'Hệ thống')
  const email = accounts.find(row => row.user_id === agency?.user_id)?.email ?? ''

  const now = new Date()
  const view = bookingView({ booking, experience, rules: rulesOf(ruleRows, booking.experience_id), providerName: '', agencyName: agency?.company_name ?? '', now })
  const note = banner(view, booking, historyRows)
  const money = moneyLines(view)
  const policy = policyLine(booking.conditions_snapshot)
  const conditions = (booking.agreed_conditions ?? '').trim()
  const missing = <span className="h9-muted">Chưa cung cấp</span>
  const refundStatus = booking.refund_status || ''
  const refundAmount = Number(booking.refund_amount ?? 0)
  const refundPercent = Number(booking.refund_percentage ?? 0)
  const unconfirmed = booking.status === 'Cancelled' && !!booking.paid_reported_at && !paymentWasConfirmed(historyRows)
  const paidAmount = booking.status === 'Booked' || view.paymentReported ? view.price.total : 0
  const refundLabel = refundStatus === 'pending'
    ? 'Chờ xưởng xác nhận hoàn tiền'
    : refundStatus === 'sent'
      ? 'Xưởng đã xác nhận hoàn tiền — chờ công ty xác nhận đã nhận'
      : refundStatus === 'received'
        ? 'Công ty đã xác nhận nhận tiền hoàn lại'
        : ''

  return <main className="h9">
    <AutoRefresh />
    <EditBlockedNotice />
    <Link href={`/provider/${params.providerId}/bookings`} className="h9-back"><ChevronLeft aria-hidden="true" size={18} strokeWidth={1.8} />Lịch sử đặt chỗ</Link>

    <div className="h9-head">
      <div className="h9-head__title">
        <h1>{view.agencyName}</h1>
        <span className={`h9-badge h9-badge--${statusTone(view.status)}`}>{statusText(view.status, view.paymentReported)}</span>
      </div>
      <BookingActionsBar
        providerId={params.providerId}
        bookingId={detail.booking_id}
        actions={detail.actions}
        status={detail.status}
        cancelSummary={{ experienceName: view.experienceName, agencyName: view.agencyName, dateLabel: `${view.dateLong} · ${view.range}`, paidAmount, unconfirmed: view.paymentReported }}
        refund={{ status: refundStatus, amount: refundAmount, percent: refundPercent, paid: view.price.total, unconfirmed }}
        opensAt={`${view.range.slice(0, 5)}, ${view.dateLong}`}
      />
    </div>

    <div className={`h9-banner h9-banner--${statusTone(view.status)}`} role="status">
      <strong>{note.title}</strong>
      {note.text && <span>{note.text}</span>}
    </div>

    <ol className="h9-steps" aria-label="Tiến trình đặt chỗ">
      {steps(view.status, historyRows, who).map(step => <li key={step.title} className={`h9-step h9-step--${step.state}`}>
        <span className="h9-step__dot" aria-hidden="true">{step.mark}</span>
        <span className="h9-step__text"><b>{step.title}</b><span>{step.when}</span></span>
      </li>)}
    </ol>

    <div className="h9-cols">
      <div className="h9-col">
        <section className="h9-card" aria-labelledby="h9-c1">
          <SectionHeading id="h9-c1">Đoàn và lịch</SectionHeading>
          <div className="h9-tiles">
            <div className="h9-tile"><small>Ngày</small><b>{view.dateLong}</b></div>
            <div className="h9-tile"><small>Ca</small><b>{view.period} {view.range}</b></div>
            <div className="h9-tile"><small>Số khách</small><b>{view.price.guests} khách</b></div>
          </div>
          <div className="h9-kv"><span>Trải nghiệm</span><Link href={`/explore/experiences/${booking.experience_id}`}>{view.experienceName}</Link></div>
        </section>

        <section className="h9-card" aria-labelledby="h9-c2">
          <SectionHeading id="h9-c2">Tiền</SectionHeading>
          {money.lines.map(line => <div key={line.label} className="h9-kv"><span>{line.label}</span><span>{line.value}</span></div>)}
          <div className="h9-kv h9-kv--total"><span>Tổng</span><span className="h9-total">{money.total}</span></div>
          <div className="h9-kv"><span>Chính sách huỷ</span><span>{policy || '—'}</span></div>
          {view.status === 'Cancelled' && refundStatus && refundStatus !== 'none' && refundAmount > 0 && <>
            <div className="h9-kv"><span>Tỷ lệ hoàn tiền</span><span>{refundPercent}%</span></div>
            <div className="h9-kv h9-kv--total"><span>Số tiền cần hoàn lại</span><span className="h9-total">{`${Math.round(refundAmount).toLocaleString('vi-VN')} ₫`}</span></div>
            {refundLabel && <div className="h9-kv"><span>Trạng thái hoàn tiền</span><span>{refundLabel}</span></div>}
          </>}
        </section>

        <section className="h9-card" aria-labelledby="h9-c3">
          <SectionHeading id="h9-c3">Yêu cầu và điều kiện</SectionHeading>
          <div className="h9-block">
            <span className="h9-block__title">Yêu cầu riêng của đoàn</span>
            {view.note ? <span className="h9-block__text">{view.note}</span> : <span className="h9-block__text h9-muted">Không có</span>}
          </div>
          {conditions && <div className="h9-block">
            <span className="h9-block__title">Điều kiện đã thống nhất</span>
            <span className="h9-block__text">{conditions}</span>
          </div>}
        </section>
      </div>

      <div className="h9-col">
        <section className="h9-card" aria-labelledby="h9-c4">
          <SectionHeading id="h9-c4">Công ty lữ hành</SectionHeading>
          <b className="h9-org">{view.agencyName}</b>
          <div className="h9-kv"><span>Người phụ trách</span>{view.contactName ? <span>{view.contactName}</span> : missing}</div>
          <div className="h9-kv"><span>Điện thoại</span>{view.contactPhone ? <span className="h9-phone">{view.contactPhone}<a className="m-smallbtn m-only" href={`tel:${view.contactPhone.replace(/[^\d+]/g, '')}`}><Phone aria-hidden="true" size={17} />Gọi</a></span> : missing}</div>
          <div className="h9-kv"><span>Email</span>{email ? <a href={`mailto:${email}`}>{email}</a> : missing}</div>
        </section>

        <section className="h9-card" aria-labelledby="h9-c5">
          <SectionHeading id="h9-c5">Lịch sử thay đổi</SectionHeading>
          {historyItems(historyRows, who).map(item => <div key={item.id} className="h9-hist"><b>{item.title}</b><span>{item.by} · {item.at}</span></div>)}
        </section>
      </div>
    </div>
  </main>
}
