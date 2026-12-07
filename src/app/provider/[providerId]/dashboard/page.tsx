// Screen 29 (DSH018): "Tổng quan xưởng". Design of 07/12 (thiet-ke-0712/03-tong-quan.html, Xưởng H5) replaces mockup v3 29. The booking numbers only read existing data.
import Link from 'next/link'
import { currentServerSession } from '@/lib/auth/server-session'
import { canOpenCreateBooking } from '@/lib/booking/create-booking'
import { hanoiDate } from '@/lib/booking/clock'
import { demoRepository } from '@/lib/db/application-store'
import { Button } from '@/app/components/ui'
import { holdBanner } from '@/lib/provider/dashboard-h5'
import { hoursByWeekday, hoursSummary, monthDays, providerStats, upcomingBookings } from '@/lib/provider/month-calendar'
import { monthWindow } from '@/lib/provider/month-window'
import { receivedViaQr } from '@/lib/provider/qr-received'
import MonthCalendar from '../../v3/MonthCalendar'
import '../../v3/provider-v3.css'

export const dynamic = 'force-dynamic'

const svg = (children: React.ReactNode, size = 18, width = 1.8) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>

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
  const banner = holdBanner({ bookings: own, agencies, experiences: ownExperiences }, id, now)
  const revision = reviews.filter(row => row.provider_id === params.providerId && row.version_no === profile?.current_version_no && row.revision_comments).sort((a, b) => b.reviewed_at.localeCompare(a.reviewed_at))[0]
  const name = account?.full_name
  const received = receivedViaQr({ bookings: own, history }, id, today.slice(0, 7))
  const summary = hoursSummary(hours)
  const openText = summary.filter(row => row.text !== 'Nghỉ').map(row => `${row.days} ${row.text}`).join('; ')
  return <main className="pv3-page pv3-h5">
    <div className="pv3-h5-head"><h1 className="pv3-h5-h1">{name ? `Chào ${name}` : 'Tổng quan xưởng'}</h1>
      <Link className="pv3-h5-ib" href={`/provider/${id}`} aria-label="Xem hồ sơ xưởng" title="Xem hồ sơ xưởng">{svg(<><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>)}</Link>
      <Link className="pv3-h5-primary" href={`/provider/${id}/bookings/new`}>{svg(<path d="M12 5v14M5 12h14" />, 16, 2)}Tạo đặt chỗ</Link></div>
    {revision && <p className="pv3-notice" role="status"><strong>UBND yêu cầu bổ sung hồ sơ:</strong> {revision.revision_comments} <Link className="pv3-link" href={`/provider/${id}/edit`}>Cập nhật hồ sơ ›</Link></p>}
    {banner && <div className="pv3-h5-hold" role="status">{svg(<><circle cx="12" cy="12" r="9" /><path d="M12 7v6M12 16h.01" /></>)}
      <span><strong>{banner.count} đặt chỗ chờ thanh toán</strong> · {banner.company}, {banner.underOneHour ? 'sắp hết giữ chỗ (dưới 1 giờ)' : `hết giữ chỗ sau ${banner.hoursLeft} giờ`}</span>
      <Link href={banner.count === 1 ? `/provider/${id}/bookings/${banner.bookingId}` : `/provider/${id}/bookings?tab=hold`}>Xem</Link></div>}
    <section className="pv3-h5-month" aria-labelledby="month-title">
      <h2 id="month-title" className="pv3-h5-h2 pv3-h5-h2--plain">Tháng {today.slice(5, 7)}/{today.slice(0, 4)}</h2>
      <div className="pv3-h5-stats">
        <div className="pv3-h5-stat"><span className="pv3-h5-stat__t">Đoàn trong 30 ngày tới</span><strong className="pv3-h5-stat__v">{stats.upcomingGroups} <span>đoàn · {stats.upcomingGuests} khách</span></strong></div>
        <div className="pv3-h5-stat"><span className="pv3-h5-stat__t">Đã nhận tiền</span><strong className="pv3-h5-stat__v">{received.toLocaleString('vi-VN')} <span>₫</span></strong></div>
        <div className="pv3-h5-stat"><span className="pv3-h5-stat__t">Trải nghiệm đang hiện</span><strong className="pv3-h5-stat__v">{stats.activeExperiences}</strong></div>
      </div>
    </section>
    <div className="pv3-h5-cols">
      <section className="pv3-h5-card pv3-h5-main" aria-label="Đoàn sắp tới">
        <h2 className="pv3-h5-h2">Đoàn sắp tới<Link className="pv3-h5-more" href={`/provider/${id}/bookings`}>Lịch sử đặt chỗ ›</Link></h2>
        {upcoming.length === 0 ? <p className="pv3-h5-empty">Chưa có đoàn sắp tới.{openText ? ` Xưởng đang nhận đoàn ${openText}.` : ''}</p>
          : upcoming.map(row => <Link key={row.bookingId} className="pv3-h5-trip" href={`/provider/${id}/bookings/${row.bookingId}`}>
            <span className="pv3-h5-trip__date"><span>{row.weekday}</span><strong>{row.day}</strong></span>
            <span className="pv3-h5-trip__body"><strong>{row.company}</strong><span>{row.experience} · {row.slot} {row.time}–{row.endTime} · {row.guests} khách</span></span>
            <span className={`pv3-h5-pill pv3-h5-pill--${row.status === 'On hold' ? 'hold' : 'booked'}`}>{row.label}</span></Link>)}
      </section>
      <div className="pv3-h5-side">
        <section className="pv3-h5-card">
          <MonthCalendar cells={cells} today={today} variant="mini" hoursByWeekday={hoursByWeekday(hours)}
            bookingHref={`/provider/${id}/bookings/__ID__`} bookingsHref={`/provider/${id}/bookings`} scheduleHref={`/provider/${id}/dashboard`} />
        </section>
        <section className="pv3-h5-card">
          <h2 className="pv3-h5-h2">Giờ nhận đoàn<Link className="pv3-h5-ib pv3-h5-ib--s" href={`/provider/${id}/edit`} aria-label="Sửa giờ nhận đoàn" title="Sửa giờ nhận đoàn">{svg(<path d="M4 20h4L19 9l-4-4L4 16z" />, 16)}</Link></h2>
          {summary.map(row => <div key={row.days} className={`pv3-h5-hrow${row.text === 'Nghỉ' ? ' is-off' : ''}`}><span>{row.days}</span><strong>{row.text}</strong></div>)}
        </section>
      </div>
    </div>
  </main>
}
