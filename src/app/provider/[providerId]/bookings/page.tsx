import Link from 'next/link'
import { ChevronLeft, ChevronRight, Plus, Search } from 'lucide-react'
import { currentServerSession } from '@/lib/auth/server-session'
import { BookingError, canOpenCreateBooking } from '@/lib/booking/create-booking'
import { listProviderBookings, type ListedBooking } from '@/lib/booking/list-bookings'
import { holdLeftText, LIST_TABS, parseTab, providerRowPill, tabCount } from '@/lib/booking/list-tabs'
import { hanoiClock, hanoiDate } from '@/lib/time/hanoi-time'
import './list-v3.css'
import './list-h14.css'

export const dynamic = 'force-dynamic'

const PAGE = 10
const WEEKDAY = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']
const dmy = (value: string) => hanoiDate(value).split('-').reverse().join('/')
const vnd = (value: number) => `${value.toLocaleString('vi-VN')} ₫`
const GROUP_TITLE = { upcoming: 'Sắp diễn ra', past: 'Đã qua' } as const

// Screen 34 (BKG133) Lịch sử đặt chỗ of the workshop, design 08 of 09/12 (Xưởng H14): search + "Tạo đặt chỗ" on the H1 row,
// round tabs with counts, two groups ("Sắp diễn ra" nearest first, "Đã qua" newest first) sorted and paged in the database,
// one status label per row and the whole row is the link. "Cần xử lý" = On hold, soonest hold_expires_at first, not grouped.
export default async function BookingManagementPage({ params, searchParams }: { params: { providerId: string }; searchParams: { tab?: string; page?: string; q?: string; date_from?: string; date_to?: string } }) {
  const session = await currentServerSession()
  if (!(await canOpenCreateBooking(session, params.providerId))) {
    return <main className="v3l"><h1 className="v3l-h1">Lịch sử đặt chỗ</h1><p>Chỉ xưởng sở hữu hồ sơ này mới xem được danh sách đặt chỗ.</p><Link href="/login" className="v3l-btn">Đăng nhập</Link></main>
  }
  const tab = parseTab(searchParams.tab)
  const def = LIST_TABS.find(item => item.id === tab)!
  const page = Math.max(1, Number(searchParams.page) || 1)
  const q = (searchParams.q ?? '').trim().slice(0, 100)
  const base = `/provider/${params.providerId}/bookings`
  let list
  try {
    list = await listProviderBookings(session, { tab: def.todo ? 'todo' : undefined, status: def.todo ? undefined : def.status, order: 'group', q, page: String(page), page_size: String(PAGE), date_from: searchParams.date_from, date_to: searchParams.date_to })
  } catch (error) {
    return <main className="v3l"><h1 className="v3l-h1">Lịch sử đặt chỗ</h1><p role="alert">{error instanceof BookingError ? error.message : 'Không tải được danh sách đặt chỗ.'}</p></main>
  }
  const last = Math.max(1, Math.ceil(list.total_count / PAGE))
  const from = (page - 1) * PAGE
  const now = new Date()
  const keep = `${q ? `&q=${encodeURIComponent(q)}` : ''}${searchParams.date_from ? `&date_from=${encodeURIComponent(searchParams.date_from)}` : ''}${searchParams.date_to ? `&date_to=${encodeURIComponent(searchParams.date_to)}` : ''}` // search and the dashboard's calendar day
  const href = (nextTab: string, nextPage = 1) => `${base}?tab=${nextTab}&page=${nextPage}${keep}`

  // Consecutive rows of the same group share one card; the title is shown on the page that holds a row of that group.
  const sections: { title: string; rows: ListedBooking[] }[] = []
  for (const row of list.bookings) {
    const title = def.todo || !row.group ? '' : GROUP_TITLE[row.group]
    const open = sections[sections.length - 1]
    if (open && open.title === title) open.rows.push(row)
    else sections.push({ title, rows: [row] })
  }

  return <main className="v3l">
    <div className="h14-head">
      <h1 className="v3l-h1">Lịch sử đặt chỗ</h1>
      <form className="h14-search" role="search" action={base} method="get">
        <input type="hidden" name="tab" value={tab} />
        {searchParams.date_from ? <input type="hidden" name="date_from" value={searchParams.date_from} /> : null}
        {searchParams.date_to ? <input type="hidden" name="date_to" value={searchParams.date_to} /> : null}
        <Search aria-hidden="true" />
        <input type="search" name="q" defaultValue={q} maxLength={100} placeholder="Tìm công ty hoặc trải nghiệm" aria-label="Tìm công ty hoặc trải nghiệm" />
      </form>
      <Link className="v3l-btn h14-create" href={`${base}/new`}><Plus aria-hidden="true" />Tạo đặt chỗ</Link>
    </div>
    <nav className="h14-tabs" aria-label="Lọc đặt chỗ">
      {LIST_TABS.map(item => <Link key={item.id} className="h14-tab" href={href(item.id)} aria-current={item.id === tab ? 'page' : undefined}>{item.label} <b>{tabCount(item.id, list.status_counts)}</b></Link>)}
    </nav>
    {list.bookings.length === 0
      ? <p className="h14-empty">{tab === 'all' && !q ? 'Chưa có đặt chỗ.' : 'Không có đặt chỗ nào ở mục này.'}</p>
      : sections.map(section => <section key={section.title + section.rows[0].booking_id} className="h14-list-section">
        {section.title && <h2 className="h14-group">{section.title}</h2>}
        <div className="h14-list">{section.rows.map(row => {
          const day = hanoiDate(row.start_at)
          const pill = providerRowPill(row.status, row.start_at, now, row.payment_reported)
          const note = row.status === 'On hold' && row.hold_expires_at && !row.payment_reported ? `Hết giữ chỗ sau ${holdLeftText(row.hold_expires_at, now)}` : pill.note
          const weekday = WEEKDAY[new Date(`${day}T00:00:00Z`).getUTCDay()]
          return <Link key={row.booking_id} className="h14-row" href={`${base}/${row.booking_id}`} aria-label={`Mở đặt chỗ ${row.experience_name}, ${row.agency_name}, ${dmy(row.start_at)}, ${pill.label}`}>
            <span className={`h14-day${row.group === 'past' ? ' h14-day--past' : ''}`}><strong>{Number(day.slice(8, 10))}</strong><span>Th{Number(day.slice(5, 7))}</span></span>
            <span className="h14-main"><span className="h14-name">{row.experience_name}</span><span className="h14-company">{row.agency_name}</span></span>
            <span className="h14-when"><span>{weekday}, {hanoiClock(row.start_at)}–{hanoiClock(row.end_at)}</span><span>{row.group_size} khách</span></span>
            <span className="h14-status"><span className={`h14-pill h14-pill--${pill.cls}`}>{pill.label}</span>{note && <span className="h14-note">{note}</span>}</span>
            <span className="h14-money">{vnd(row.agreed_price ?? 0)}</span>
            <ChevronRight className="h14-chev" aria-hidden="true" />
          </Link>
        })}</div>
      </section>)}
    <div className="h14-foot">
      <p className="v3l-note">{list.total_count ? `Hiển thị ${from + 1}–${from + list.bookings.length} / ${list.total_count} đặt chỗ` : 'Chưa có đặt chỗ'}</p>
      <div className="h14-arrows">
        <Link className="h14-arrow" href={href(tab, page - 1)} aria-label="Trang trước" aria-disabled={page <= 1}><ChevronLeft aria-hidden="true" /></Link>
        <Link className="h14-arrow" href={href(tab, page + 1)} aria-label="Trang sau" aria-disabled={page >= last}><ChevronRight aria-hidden="true" /></Link>
      </div>
    </div>
  </main>
}
