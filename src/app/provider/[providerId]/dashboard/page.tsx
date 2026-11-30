// Screen 29 (DSH018): "Tổng quan xưởng". Mockup hab-mockup-v3/png/29. The booking numbers only read existing data.
import Link from 'next/link'
import { currentServerSession } from '@/lib/auth/server-session'
import { canOpenCreateBooking } from '@/lib/booking/create-booking'
import { hanoiDate } from '@/lib/booking/clock'
import { demoRepository } from '@/lib/db/application-store'
import { Button } from '@/app/components/ui'
import { hoursByWeekday, hoursSummary, monthDays, providerStats, upcomingBookings } from '@/lib/provider/month-calendar'
import { monthWindow } from '@/lib/provider/month-window'
import { formatReceived, receivedViaQr } from '@/lib/provider/qr-received'
import MonthCalendar from '../../v3/MonthCalendar'
import '../../v3/provider-v3.css'

export const dynamic = 'force-dynamic'

export default async function ProviderDashboardPage({ params }: { params: { providerId: string } }) {
  const session = await currentServerSession()
  if (!(await canOpenCreateBooking(session, params.providerId))) {
    return <main className="pv3-page"><h1 className="pv3-h1">Tổng quan xưởng</h1><p>Chỉ Local Provider sở hữu hồ sơ này mới xem được Dashboard.</p><Button href="/login">Đăng nhập</Button></main>
  }
  const repository = demoRepository()
  // Keyed reads (egress): this provider's rows only, never a whole table.
  const id = params.providerId
  const [profile, account, own, ownExperiences, hours, reviews, transitions] = await Promise.all([
    repository.where('provider_profiles', { provider_id: id }).then(rows => rows[0]), (session.userId ? repository.where('user_accounts', { user_id: session.userId }) : Promise.resolve([])).then(rows => rows[0]),
    repository.where('bookings', { provider_id: id }), repository.where('experiences', { provider_id: id }),
    repository.where('provider_operating_hours', { provider_id: id }), repository.where('provider_verification_reviews', { provider_id: id }),
    repository.where('booking_status_history', { from_status: 'On hold', to_status: 'Booked' }),
  ])
  const now = Date.now(), today = hanoiDate(now)
  const { from, to } = monthWindow(today)
  const agencyIds = Array.from(new Set(own.filter(row => (row.status === 'On hold' || row.status === 'Booked') && Date.parse(row.start_at) >= Date.parse(`${from}T00:00:00+07:00`)).map(row => row.agency_id).filter((value): value is string => Boolean(value))))
  const agencies = (await Promise.all(agencyIds.map(agencyId => repository.where('agency_profiles', { agency_id: agencyId })))).flat()
  const ownIds = new Set(own.map(row => row.booking_id))
  const history = transitions.filter(row => ownIds.has(row.booking_id))
  const stats = providerStats({ bookings: own, experiences: ownExperiences }, id, now)
  const cells = monthDays({ hours, bookings: own, experiences: ownExperiences, agencies }, from, to, today)
  const upcoming = upcomingBookings({ bookings: own, experiences: ownExperiences, agencies }, id, now)
  const revision = reviews.filter(row => row.provider_id === params.providerId && row.version_no === profile?.current_version_no && row.revision_comments).sort((a, b) => b.reviewed_at.localeCompare(a.reviewed_at))[0]
  const name = account?.full_name
  return <main className="pv3-page">
    <div className="pv3-head"><h1 className="pv3-h1">{name ? `Chào ${name}` : 'Tổng quan xưởng'}</h1>
      <div className="pv3-head__btns"><Button variant="secondary" size="sm" href={`/provider/${id}`}>Xem hồ sơ xưởng</Button><Button variant="secondary" size="sm" href={`/provider/${id}/experiences`}>Xem trải nghiệm</Button></div></div>
    {revision && <p className="pv3-notice" role="status"><strong>UBND yêu cầu bổ sung hồ sơ:</strong> {revision.revision_comments} <Link className="pv3-link" href={`/provider/${id}/edit`}>Cập nhật hồ sơ ›</Link></p>}
    <section className="pv3-stats" aria-label="Số liệu">
      <div className="pv3-stat"><span className="pv3-stat__t">Đoàn sắp tới (30 ngày)</span><b className="pv3-stat__v">{stats.upcomingGroups} đoàn · {stats.upcomingGuests} khách</b></div>
      <div className="pv3-stat"><span className="pv3-stat__t">Đã nhận qua QR tháng {Number(today.slice(5, 7))}</span><b className="pv3-stat__v">{formatReceived(receivedViaQr({ bookings: own, history }, params.providerId, today.slice(0, 7)))}</b></div>
      <Link className="pv3-stat" href={`/provider/${id}/experiences`}><span className="pv3-stat__t">Trải nghiệm đang hiển thị</span><b className="pv3-stat__v">{stats.activeExperiences}</b></Link>
    </section>
    <div id="lich" className="pv3-head pv3-head--cal"><h2 className="pv3-h2">Lịch xưởng</h2><div className="pv3-head__btns"><Button size="sm" href={`/provider/${id}/bookings/new`}>+ Tạo đặt chỗ</Button></div></div>
    <div className="pv3-dash">
      <MonthCalendar cells={cells} today={today} variant="full" hoursByWeekday={hoursByWeekday(hours)}
        bookingHref={`/provider/${id}/bookings/__ID__`} bookingsHref={`/provider/${id}/bookings`} scheduleHref={`/provider/${id}/dashboard#lich`} />
      <aside className="pv3-hours"><div className="pv3-hours__head"><h3>Giờ mở cửa</h3>
        <Link className="pv3-iconbtn" href={`/provider/${id}/edit`} aria-label="Sửa giờ mở cửa"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg></Link></div>
        <dl>{hoursSummary(hours).map(row => <div key={row.days}><dt>{row.days}</dt><dd>{row.text}</dd></div>)}</dl></aside>
    </div>
    <section className="pv3-upcoming" aria-labelledby="upcoming-title">
      <h2 id="upcoming-title" className="pv3-h2">Đoàn sắp tới</h2>
      {upcoming.length === 0 ? <p className="pv3-upcoming__empty">Chưa có đoàn sắp tới.</p>
        : <ul>{upcoming.map(row => <li key={row.bookingId}><Link className="pv3-upcoming__row" href={`/provider/${id}/bookings/${row.bookingId}`}>
          <span className="pv3-upcoming__when">{row.date.split('-').reverse().join('/')} · {row.time}</span><span>{row.experience}</span><span>{row.company}</span><span>{row.guests} khách</span><span className="pv3-upcoming__state">{row.label}</span></Link></li>)}</ul>}
      <Link className="pv3-link pv3-upcoming__more" href={`/provider/${id}/bookings`}>Xem lịch sử đặt chỗ ›</Link>
    </section>
  </main>
}
