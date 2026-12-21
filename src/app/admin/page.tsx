// ADM079 Tổng quan quản trị: spec-ADM FR-003, FR-009, FR-010 in the style of mockup v3 (screen 38). Server component: the signed-in admin decides the scope
// (HDT whole city, UBND one village); the page never accepts a village from the URL.
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { currentServerSession } from '@/lib/auth/server-session'
import { adminGuestRedirect } from './admin-page-access'
import { adminScope, loadDashboard, loadReviewQueue, hanoiToday } from '@/lib/adm/v3-loaders'
import { MAX_RANGE_DAYS, rangeDays, resolveRange } from '@/lib/adm/overview-range'
import type { TrendDirection } from '@/lib/adm/types'
import { parseDashboardView, viewQuery } from '@/lib/adm/admin-dashboard-view'
import { needsYou } from '@/lib/adm/v3-review-queue'
import { Button, Container, StatusPill } from '@/app/components/ui'
import DateRange from './_v3/DateRange'
import DashboardTabs, { percent, viDate, vnd } from './_v3/DashboardTabs'
import './_v3/admin-v3.css'

export const dynamic = 'force-dynamic'

export default async function AdminOverviewPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const session = await currentServerSession()
  const guest = adminGuestRedirect(session)
  if (guest) redirect(guest)
  const scope = adminScope(session)
  if (!scope) return <Container as="main" className="av3"><h1>Tổng quan</h1><p className="adm-lead">Đăng nhập bằng tài khoản Sở Du lịch hoặc UBND xã để xem trang này.</p><p><Link href="/login">Đăng nhập</Link></p></Container>

  const today = hanoiToday()
  const { from, to } = resolveRange(today, searchParams.from, searchParams.to)
  const view = parseDashboardView(searchParams)
  const [o, queue] = await Promise.all([loadDashboard(session, from, to, view), loadReviewQueue(session)])
  const { rows: pending, total: pendingTotal } = needsYou(queue.rows)
  const reviewHref = scope.adminType === 'UBND' ? '/admin/providers' : '/admin/agencies'

  return <Container as="main" className="av3">
    <div className="av3-head"><h1>Tổng quan</h1><Button href="/admin/users" variant="secondary" size="sm">Quản lý tài khoản</Button></div>

    <div className="av3-head adm-period">
      <p className="adm-lead">Từ {viDate(from)} đến {viDate(to)} · {rangeDays(from, to)} ngày (tối đa {MAX_RANGE_DAYS} ngày)</p>
      <DateRange from={from} to={to} keep={viewQuery({ ...view, page: 1 })} />
    </div>

    <div className="av3-kpis adm-kpis4">
      <Kpi name="Công ty lữ hành" card={o.cards.agencies} sub={`${o.cards.agencies.pending} hồ sơ đang chờ duyệt`} />
      <Kpi name="Xưởng nghề" card={o.cards.providers} sub={`${o.cards.providers.active} đang hoạt động · ${o.cards.providers.pending} chờ duyệt`} />
      <Kpi name="Đặt chỗ" card={o.cards.bookings} sub="tạo trong khoảng đã chọn" />
      <Kpi name="Đang hợp tác" card={o.cards.collaborations} sub="cặp công ty – xưởng" />
    </div>

    <div className="av3-row2 av3-row2--main">
      <section className="adm-card" aria-labelledby="av3-need">
      <div className="av3-head av3-cardhead"><h3 id="av3-need">Hồ sơ cần bạn xem</h3><Link href={reviewHref} className="av3-ul">Tất cả{pendingTotal > pending.length ? ` (${pendingTotal})` : ''} ›</Link></div>
      {pending.length === 0 ? <p className="av3-empty">Không có hồ sơ nào đang chờ.</p> : pending.map(r => <div className="av3-need" key={r.key}>
        <div className="av3-need__main"><b>{r.name}</b><span className="av3-cap">{r.subtitle}{r.note ? ` · ${r.note}` : ''}</span></div>
        <StatusPill tone="warn">{r.kindLabel}</StatusPill>
        <Link href={r.href} className="av3-ul">Xem chi tiết</Link>
      </div>)}
    </section>
      <section className="adm-card" aria-labelledby="av3-tx"><h3 id="av3-tx">Giao dịch T{o.transactions.month}/{o.transactions.year}</h3>
        <p className="av3-cap" style={{ marginTop: 6 }}>Chỉ hiện số tổng, không hiện giao dịch hay số tài khoản.</p>
        <div className="av3-txrow"><span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}><i className="av3-sw" style={{ background: '#2B663C', borderRadius: '50%' }} />Đã nhận tiền</span><b>{o.transactions.count}</b></div>
        <div className="av3-total"><b className="av3-total__label">Tổng giao dịch T{o.transactions.month}/{o.transactions.year}</b><span className="av3-total__value">{vnd(o.transactions.total)}</span></div>
      </section>
    </div>

    <div className="av3-sect"><h2>Hợp tác Xưởng nghề &amp; Công ty lữ hành</h2></div>
    <DashboardTabs data={o} view={view} range={{ from, to }} />
  </Container>
}

/** FR-003: headline value, supporting line, and the change against the period before when there is one (BR-011). */
function Kpi({ name, card, sub }: { name: string; card: { value: number; trendPct: number | null; trendDirection: TrendDirection }; sub: string }) {
  const change = card.trendPct === null ? 'Chưa có kỳ trước để so sánh'
    : card.trendDirection === 'Flat' ? 'Không đổi so với kỳ trước'
    : `${card.trendDirection === 'Up' ? '↑ Tăng' : '↓ Giảm'} ${percent(Math.abs(card.trendPct))} so với kỳ trước`
  return <section className="adm-card av3-kpi" aria-label={name}><span className="av3-kpi__name">{name}</span><span className="av3-kpi__value">{card.value}</span><span className="av3-kpi__sub">{sub}</span><span className="av3-cap adm-kpi__change">{change}</span></section>
}
