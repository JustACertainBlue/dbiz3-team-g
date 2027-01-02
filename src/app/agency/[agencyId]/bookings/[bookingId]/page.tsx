import React from 'react'
import Link from 'next/link'
import { MessageCircle } from 'lucide-react'
import AutoRefresh from '@/app/components/AutoRefresh'
import { currentServerSession } from '@/lib/auth/server-session'
import { demoRepository } from '@/lib/db/application-store'
import { canViewAgencyBooking } from '@/lib/booking/booking-access'
import { getBookingDetail } from '@/lib/booking/booking-detail'
import { bookingEventMessageId } from '@/lib/booking/booking-events'
import { bookingView } from '@/lib/booking/booking-view'
import { paymentWasConfirmed } from '@/lib/booking/refund-policy'
import { adjustmentLine, discountKind } from '@/lib/booking/display'
import { rulesOf } from '@/lib/booking/group-price'
import { isPastTourDate, REPORTED_LABEL } from '@/lib/booking/list-tabs'
import AgencyCancel from './AgencyCancel'
import AgencyRefundConfirm from './AgencyRefundConfirm'
import BookerForm from './BookerForm'
import RefundRequested from './RefundRequested'
import ChatOpenButton from '@/app/messages/ChatOpenButton'
import ExperienceCard from './ExperienceCard'
import PhoneRow from '@/app/components/mobile/PhoneRow'
import { resolveViewer } from '@/lib/explore/catalog'
import { detailView } from '@/lib/explore/v3-detail'
import { loadExploreRuntime } from '@/lib/explore/seed-repository'
import './agency-booking-v3.css'

export const dynamic = 'force-dynamic'

const vnd = (value: number) => `${value.toLocaleString('vi-VN')} ₫`
const STEPS = ['Gửi yêu cầu', 'Xưởng giữ chỗ', 'Thanh toán', 'Hoàn thành đặt chỗ']

// Screens 06 (On hold, chờ thanh toán) and 07 (Booked, Completed, Cancelled): BKG138, mockup 19/11.
// The Agency never creates a Booking; it can save booker info and cancel while On hold (UI v3 decisions #1, #5).
export default async function AgencyBookingDetailPage({ params, searchParams }: { params: { agencyId: string; bookingId: string }; searchParams?: { refund?: string } }) {
  const session = await currentServerSession()
  // Egress round 4: every read below is keyed (find() read each whole table, bookings twice).
  const found = (await demoRepository().where('bookings', { booking_id: params.bookingId }))[0]
  if (!found || !(await canViewAgencyBooking(session, params.agencyId, found))) {
    return <main className="v3a"><h1 className="v3a-name">Chi tiết đặt chỗ</h1><p className="v3a-sm">Chỉ công ty lữ hành của đặt chỗ này mới xem được trang này.</p><Link href="/login">Đăng nhập</Link></main>
  }
  await getBookingDetail(session, params.bookingId) // runs hold expiry first (#50)
  const repository = demoRepository()
  const booking = (await repository.where('bookings', { booking_id: params.bookingId }))[0]! // again: expiry may have cancelled it
  const experience = (await repository.where('experiences', { experience_id: booking.experience_id }))[0]
  const provider = (await repository.where('provider_profiles', { provider_id: booking.provider_id }))[0]
  const version = provider?.published_version_no ? (await repository.where('provider_profile_versions', { provider_id: provider.provider_id, version_no: provider.published_version_no }))[0] : undefined
  const providerUser = provider && (await repository.where('user_accounts', { user_id: provider.user_id }))[0] // keyed read: one row, not the whole table
  const ownerName = providerUser?.full_name || version?.contact_person_name || ''
  const agency = (await repository.where('agency_profiles', { agency_id: booking.agency_id }))[0]
  const user = agency ? (await repository.where('user_accounts', { user_id: agency.user_id }))[0] : undefined
  const agencyPhone = (() => {
    try {
      const parsed = agency?.contact_info ? JSON.parse(agency.contact_info) as { phone_number?: unknown } : null
      return typeof parsed?.phone_number === 'string' ? parsed.phone_number.trim() : ''
    } catch {
      return ''
    }
  })()
  // Same view model as screen 04 (image, workshop line, tags); null when the experience is no longer listed.
  const seed = await loadExploreRuntime({ bookings: false }) // egress round 5: the card needs no availability; no blocking bookings each AutoRefresh
  const card = detailView(seed, booking.experience_id, resolveViewer(seed, params.agencyId, true), { date: '', guests: null }, [], false)
  const rules = rulesOf(await repository.where('experience_discount_rules', { experience_id: booking.experience_id }), booking.experience_id)
  const now = new Date()
  const view = bookingView({ booking, experience, rules, providerName: version?.business_name ?? '', agencyName: agency?.company_name ?? '', now })
  const pastBooked = view.status === 'Booked' && isPastTourDate(booking.start_at, now)
  const history = (await repository.where('booking_status_history', { booking_id: booking.booking_id })).sort((a, b) => Date.parse(b.changed_at) - Date.parse(a.changed_at))
  const cancelled = history.find(row => row.to_status === 'Cancelled')
  const refundStatus = booking.refund_status || ''
  const refundAmount = Number(booking.refund_amount ?? 0)
  const refundPercent = Number(booking.refund_percentage ?? 0)
  // Cancelled after a payment report that the workshop never confirmed: the refund is a request the workshop still has to check.
  const unconfirmed = view.status === 'Cancelled' && !!booking.paid_reported_at && !paymentWasConfirmed(history)
  const notReceived = unconfirmed && refundStatus === 'none'
    && (await repository.where('chat_messages', { message_id: bookingEventMessageId(booking.booking_id, 'refund_not_received') })).length > 0

  return <main className="v3a">
    <AutoRefresh />
    {searchParams?.refund === 'requested' && unconfirmed && refundStatus === 'pending' && refundAmount > 0 && <RefundRequested bookingId={booking.booking_id}
      providerName={view.providerName} amount={refundAmount} percent={refundPercent} paid={view.price.total} closeHref={`/agency/${params.agencyId}/bookings/${booking.booking_id}`} />}
    <Link href={`/agency/${params.agencyId}/bookings`} className="v3a-back">‹ Lịch sử đặt chỗ</Link>
    {view.step > 0 && <ol className="v3a-steps" aria-label="Tiến trình đặt chỗ">
      {STEPS.map((label, index) => {
        const n = index + 1, state = view.step === 5 || n < view.step ? 'done' : n === view.step ? 'now' : 'next'
        return <React.Fragment key={label}>{index > 0 && <li className="v3a-line" aria-hidden="true" />}
          <li className={state === 'next' ? 'v3a-step off' : 'v3a-step'} aria-current={state === 'now' ? 'step' : undefined}><span className={`n ${state}`} aria-hidden="true">{state === 'done' ? '✓' : n}</span>{label}</li></React.Fragment>
      })}
    </ol>}
    {view.status === 'Cancelled' && <div className="v3a-banner v3a-banner--x" role="status" style={{ margin: '20px 0' }}><b>Đặt chỗ đã huỷ</b><p className="v3a-sm">Lý do: {cancelled?.reason || '—'}</p></div>}
    {view.paymentReported && <div className="v3a-banner" role="status" style={{ margin: '20px 0' }}><b>{REPORTED_LABEL.agency}</b><p className="v3a-sm">Bạn đã báo thanh toán. Đặt chỗ được giữ đến khi xưởng xác nhận đã nhận tiền.</p></div>}
    {view.holdUntil && <p className="m-note m-only"><b>Giữ chỗ còn {view.holdLeft}</b>Thanh toán trước {view.holdUntil}.</p>}
    <div className="v3a-grid">
      <aside className="v3a-left">
        <ExperienceCard experienceId={booking.experience_id} name={view.experienceName} image={card?.images[0] ?? null} providerLine={card?.providerLine ?? view.providerName}
          address={view.address} tags={card?.highlights.map(item => item.title).slice(0, 4) ?? []} />
        <div className="v3a-card">
          <p className="v3a-ct">Chi tiết đặt chỗ của bạn</p>
          <p className="v3a-lbl">Ngày đến</p><p className="v3a-val">{view.dateLong}</p>
          <p className="v3a-lbl">Giờ trải nghiệm</p><p className="v3a-val">{view.range}</p><p className="v3a-cap">{view.period} · {view.minutes} phút</p>
          {view.holdUntil && <p className="v3a-sm" style={{ marginTop: 12 }}>Giữ chỗ còn <b className="v3a-warn">{view.holdLeft}</b>, đến {view.holdUntil}</p>}
          <p className="v3a-lbl">Bạn đã chọn</p><p className="v3a-sm">1 ca, {view.price.guests} khách</p><p className="v3a-sm">{view.experienceName} · {view.period}</p>
          <p className="v3a-cap">Mã đặt chỗ: {view.code}</p>
          {/* H28: only an On hold Booking can be changed (F-SCHED-04); other states keep "Cần hỏi gì thêm?" for messages. */}
          {view.status === 'On hold' && <ChatOpenButton className="v3a-btn v3a-btn--s v3a-btn--block" bookingId={booking.booking_id} label="Nhắn xưởng để đổi ngày hoặc số khách"><MessageCircle size={18} aria-hidden="true" /><span className="v3a-btn__txt">Đổi ngày hoặc số khách</span></ChatOpenButton>}
        </div>
        <div className="v3a-card">
          <p className="v3a-ct">Tóm tắt giá</p>
          <div className="v3a-sp"><span>Giá gốc</span><span className="v3a-money">{vnd(view.price.listTotal)}</span></div><p className="v3a-cap">{vnd(view.price.perGuest)} × {view.price.guests} khách</p>
          {view.price.discount > 0 && <><div className="v3a-sp"><span>{view.price.agreedDiscount ? 'Giảm giá theo thoả thuận' : 'Giảm giá đoàn'}</span><span className="v3a-money">− {vnd(view.price.discount)}</span></div><p className="v3a-cap">{view.price.agreedDiscount ? `Xưởng giảm ${view.price.discountPct}% theo thoả thuận.` : `Đoàn được giảm ${view.price.discountPct}%.`}</p></>}
          {view.price.adjustment !== 0 && <p className="v3a-sm" data-testid="adjustment">{adjustmentLine(view.price.adjustment)}</p>}
          <div className="v3a-tot"><span>Giá</span><span className="v3a-tot__r">{view.price.strike && <span className="v3a-old">{vnd(view.price.listTotal)}</span>}<b>{vnd(view.price.total)}</b></span></div>
        </div>
        <PhoneRow title="Xưởng" name={view.providerName} phone={card?.owner.phone} />
      </aside>
      {view.status === 'On hold'
        ? <BookerForm bookingId={booking.booking_id} companyName={view.agencyName} email={user?.email ?? ''} contactName={view.contactName || user?.full_name || ''} contactPhone={view.contactPhone || agencyPhone || user?.phone || ''} note={view.note} saved={!!view.contactName} reported={!!booking.paid_reported_at} experienceName={view.experienceName} dateLabel={`${view.dateLong} · ${view.range}`} conditions={booking.agreed_conditions ?? ''} amount={view.price.total} code={view.code} />
        : <div className="v3a-right">
          {view.status === 'Booked' && <div className="v3a-banner"><b>Đặt chỗ của đoàn đã được xác nhận!</b>
            <p className="v3a-sm">{pastBooked ? <><b className="v3a-warn">Chờ xưởng xác nhận</b> — Ngày tour ({view.dateLong}) đã qua; đang chờ {view.providerName} xác nhận đoàn đã đến.</> : <>{view.providerName} đã nhận {vnd(view.price.total)} và đang chờ đón đoàn {view.price.guests} khách lúc {view.range.slice(0, 5)}, {view.dateLong}.</>}</p></div>}
          {view.status === 'Booked' && <div className="v3a-card">
            <p className="v3a-ct">Việc tiếp theo</p>
            {pastBooked ? <p className="v3a-sm">Đang chờ xưởng xác nhận đoàn đã đến. Nếu trạng thái chưa đúng, hãy nhắn xưởng để đối soát.</p> : <ol className="v3a-next">
              <li><b>Báo giờ xe đến cho xưởng</b> trước ngày trải nghiệm để xưởng chuẩn bị đón đoàn.</li>
              <li><b>Nhắc khách mặc trang phục phù hợp</b> với hoạt động thủ công tại xưởng.</li>
              <li><b>Đến đúng giờ</b> tại {view.providerName}{view.address ? `, ${view.address}` : ''}. Ca của đoàn bắt đầu lúc {view.range.slice(0, 5)}.</li>
            </ol>}
          </div>}
          {view.status === 'Completed' && <div className="v3a-banner"><b>Tour đã hoàn thành</b><p className="v3a-sm">Cảm ơn bạn đã đồng hành cùng làng nghề.</p></div>}
          <div className="v3a-card"><p className="v3a-ct">Thông tin người đặt</p>
            <p className="v3a-sm">{view.agencyName}{view.contactName && ` · ${view.contactName}`}{view.contactPhone && ` · ${view.contactPhone}`}</p>
            {view.note && <p className="v3a-cap">Yêu cầu riêng: {view.note}</p>}
            {booking.agreed_conditions && <p className="v3a-cap" style={{ whiteSpace: 'pre-line' }}>Điều kiện đã thống nhất: {booking.agreed_conditions}</p>}</div>
          {view.cancelLine && <div className="v3a-card"><p className="v3a-ct">{view.experienceName} · {view.period}</p><p className="v3a-row">{view.cancelLine}</p></div>}
          {view.status === 'Cancelled' && refundStatus && refundStatus !== 'none' && refundAmount > 0 && (
            <div className="v3a-card" aria-label="Thông tin hoàn tiền">
              <p className="v3a-ct">Thông tin hoàn tiền</p>
              <div className="v3a-sp"><span>Tỷ lệ hoàn tiền</span><span>{refundPercent}%</span></div>
              <div className="v3a-sp"><span>Số tiền được hoàn lại</span><b className="v3a-money">{vnd(refundAmount)}</b></div>
              <p className="v3a-sm" style={{ marginTop: 8 }}>
                {refundStatus === 'pending' && (unconfirmed ? 'Đang chờ xưởng kiểm tra khoản thanh toán và xác nhận hoàn tiền.' : 'Đang chờ xưởng xác nhận hoàn tiền.')}
                {refundStatus === 'sent' && 'Xưởng đã xác nhận hoàn tiền. Vui lòng kiểm tra tài khoản và xác nhận khi đã nhận được.'}
                {refundStatus === 'received' && 'Bạn đã xác nhận nhận được tiền hoàn lại. Quy trình hoàn tiền đã hoàn tất.'}
              </p>
              {refundStatus === 'sent' && <div className="v3a-actions" style={{ marginTop: 10 }}><AgencyRefundConfirm bookingId={booking.booking_id} /></div>}
            </div>
          )}
          {notReceived && <div className="v3a-card" aria-label="Thông tin hoàn tiền">
            <p className="v3a-ct">Thông tin hoàn tiền</p>
            <p className="v3a-sm" style={{ marginBottom: 12 }}>Xưởng báo chưa nhận được {vnd(view.price.total)} nên chưa có tiền để hoàn. Nếu bạn đã chuyển, hãy gửi biên lai cho xưởng.</p>
            <ChatOpenButton className="v3a-btn v3a-btn--s" bookingId={booking.booking_id} label="Nhắn xưởng" />
          </div>}
          {view.status === 'Booked' && <div className="v3a-card v3a-ask">
            <div>
              <p className="v3a-ct" style={{ marginBottom: 4 }}>Cần hỏi gì thêm?</p>
              <p className="v3a-sm">{ownerName ? `Nhắn trực tiếp cho ${ownerName}, chủ xưởng.` : `Nhắn trực tiếp cho ${view.providerName}.`}</p>
            </div>
            <ChatOpenButton className="v3a-chat-icon" bookingId={booking.booking_id} label="Nhắn tin cho xưởng">
              <MessageCircle size={20} aria-hidden="true" />
            </ChatOpenButton>
          </div>}
          <div className="v3a-actions">
            {view.status === 'Booked' && <AgencyCancel bookingId={booking.booking_id} status={booking.status} experienceName={view.experienceName} dateLabel={`${view.dateLong} · ${view.range}`} />}
            <Link className="v3a-btn v3a-btn--p" href="/explore">Tìm trải nghiệm cho đoàn khác</Link>
            <Link className="v3a-btn v3a-btn--s" href={`/agency/${params.agencyId}/bookings`}>Về lịch sử đặt chỗ</Link>
          </div>
        </div>}
    </div>
  </main>
}
