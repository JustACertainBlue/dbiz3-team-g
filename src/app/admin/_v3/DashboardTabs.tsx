// ADM079, the part under the cards: "Biểu đồ" (spec-ADM FR-009 trend and status, chat funnel), "Xếp hạng" (FR-010 top 10 pairs) and
// "Danh sách đặt chỗ" (FR-009 booking table). Read-only: no row opens a Booking (BR-012, BR-013). Server component; a tab,
// a sort and a page are links, so only the open tab is read and the view can be shared or reloaded.
import Link from 'next/link'
import { BOOKING_COLUMNS, BOOKINGS_PER_PAGE, bookingSortHref, dashboardHref, type BookingColumn, type DashboardView, type Period } from '@/lib/adm/admin-dashboard-view'
import type { Dashboard } from '@/lib/adm/v3-loaders'
import type { OverviewStatus } from '@/lib/adm/v3-overview'
import { hanoiDate } from '@/lib/time/hanoi-time'
import { Pagination, StatusPill, Tabs } from '@/app/components/ui'
import type { PillTone } from '@/app/components/ui/StatusPill'

const COLORS: Record<OverviewStatus, string> = { Completed: '#165235', Booked: '#86C49A', 'On hold': '#E0928A', Cancelled: '#C9C4B5' }
const NAMES: Record<string, string> = { Completed: 'Hoàn thành tour', Booked: 'Đã thanh toán', 'On hold': 'Chờ thanh toán', Cancelled: 'Đã huỷ' }
const TONES: Record<string, PillTone> = { Completed: 'success', Booked: 'success', 'On hold': 'warn', Cancelled: 'neutral' }
const HEADINGS: Record<BookingColumn, string> = { date: 'Ngày tour', agency: 'Công ty lữ hành', provider: 'Xưởng nghề', experience: 'Trải nghiệm', status: 'Trạng thái', price: 'Giá' }
const EMPTY = 'Chưa có đặt chỗ trong khoảng thời gian này.'
export const viDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`
export const vnd = (n: number) => `${n.toLocaleString('vi-VN')} đ`
export const percent = (n: number) => `${n.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`

export default function DashboardTabs({ data, view, range }: { data: Dashboard; view: DashboardView; range: Period }) {
  return <>
    <div className="av3-tabs"><Tabs label="Hợp tác Xưởng nghề và Công ty lữ hành" scroll={false} items={[
      { href: dashboardHref(range, { tab: 'charts' }), label: 'Biểu đồ', active: view.tab === 'charts' },
      { href: dashboardHref(range, { tab: 'ranking' }), label: 'Xếp hạng', active: view.tab === 'ranking' },
      { href: dashboardHref(range, { tab: 'bookings' }), label: 'Danh sách đặt chỗ', active: view.tab === 'bookings' },
    ]} /></div>
    {view.tab === 'charts' && <Charts data={data} />}
    {data.pairs && <Pairs rows={data.pairs} view={view} range={range} />}
    {data.table && <Bookings table={data.table} view={view} range={range} />}
  </>
}

function Charts({ data }: { data: Dashboard }) {
  const total = data.statuses.reduce((sum, s) => sum + s.count, 0)
  const steps = [['Cuộc trò chuyện mới', data.funnel.chats, '#165235'], ['Có đặt chỗ', data.funnel.withBooking, '#3A6B52'], ['Đã thanh toán', data.funnel.paid, '#5A8570'], ['Hoàn thành tour', data.funnel.completed, '#7B9A8B']] as const
  return <>
    <section className="adm-card adm-gap" aria-labelledby="adm-trend"><h3 id="adm-trend">Đặt chỗ mới theo ngày</h3>
      {total === 0 ? <p className="av3-empty">{EMPTY}</p> : <TrendLine points={data.trend} />}
    </section>
    <div className="av3-row2">
      <section className="adm-card" aria-labelledby="adm-status"><h3 id="adm-status">Trạng thái đặt chỗ</h3>
        {total === 0 ? <p className="av3-empty">{EMPTY}</p> : <div className="adm-status">
          <Donut parts={data.statuses.map(s => ({ share: s.count / total, color: COLORS[s.status] }))} total={total} />
          <ul className="adm-status__list">{data.statuses.map(s => <li key={s.status}><i className="av3-sw" style={{ background: COLORS[s.status] }} /><span>{NAMES[s.status]}</span><b>{s.count}</b><span className="adm-status__pct">{percent(s.pct)}</span></li>)}</ul>
        </div>}
      </section>
      <section className="adm-card" aria-labelledby="av3-funnel"><h3 id="av3-funnel">Từ trò chuyện đến hoàn thành tour</h3>
        <p className="av3-cap" style={{ marginTop: 8 }}>Tính theo cuộc trò chuyện mới giữa công ty lữ hành và xưởng.</p>
        <div className="av3-fns">{steps.map(([label, n, color]) => <div className="av3-fn" key={label}><span>{label}</span><span className="av3-fn__track"><i className="av3-fn__fill" style={{ width: `${(n / Math.max(1, data.funnel.chats)) * 100}%`, background: color }} /></span><b>{n}</b></div>)}</div>
        <p className="adm-lead">{data.funnel.chats === 0 ? 'Chưa có cuộc trò chuyện mới trong khoảng này.' : `Cứ 100 cuộc trò chuyện thì khoảng ${data.funnel.bookingsPer100Chats} cuộc thành đặt chỗ.`}</p>
      </section>
    </div>
  </>
}

/** FR-009 (2): line chart, one point per day. Hovering a day shows its number (CSS only); a screen reader gets every day with bookings. */
function TrendLine({ points }: { points: Dashboard['trend'] }) {
  const W = 1100, H = 250, left = 40, right = 24, top = 26, bottom = 32
  const peak = Math.max(...points.map(p => p.count)), step = Math.max(1, Math.ceil(peak / 4)), max = step * Math.ceil(peak / step)
  const single = points.length === 1, slot = (W - left - right) / Math.max(1, points.length - 1), every = Math.ceil(points.length / 8)
  const x = (i: number) => (single ? (left + W - right) / 2 : left + i * slot)
  const y = (n: number) => top + (1 - n / max) * (H - top - bottom)
  const day = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`
  return <svg className="adm-trend" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Đặt chỗ mới theo ngày. ${points.filter(p => p.count > 0).map(p => `${day(p.day)}: ${p.count}`).join(', ')}. Các ngày khác không có.`}>
    {Array.from({ length: max / step + 1 }, (_, i) => i * step).map(n => <g key={n}><line className="adm-trend__grid" x1={left} x2={W - right} y1={y(n)} y2={y(n)} /><text x={left - 10} y={y(n) + 5} textAnchor="end">{n}</text></g>)}
    {points.map((p, i) => (i % every === 0 ? <text key={p.day} x={x(i)} y={H - 8} textAnchor="middle">{day(p.day)}</text> : null))}
    <polyline className="adm-trend__line" points={points.map((p, i) => `${x(i)},${y(p.count)}`).join(' ')} />
    {points.map((p, i) => <g key={p.day} className="adm-trend__day">
      <rect x={x(i) - slot / 2} y={0} width={slot} height={H - bottom} fill="transparent" />
      <circle cx={x(i)} cy={y(p.count)} r={5} className={single ? 'adm-trend__only' : undefined} />
      <text x={Math.min(Math.max(x(i), left + 36), W - right - 36)} y={y(p.count) - 10} textAnchor="middle">{`${day(p.day)}: ${p.count}`}</text>
    </g>)}
  </svg>
}

/** FR-009 (1): the numbers are in the list next to it, so the ring itself is hidden from screen readers. */
function Donut({ parts, total }: { parts: Array<{ share: number; color: string }>; total: number }) {
  const R = 60, C = 2 * Math.PI * R, gap = parts.filter(p => p.share > 0).length > 1 ? 2 : 0
  let start = 0
  return <svg className="adm-donut" viewBox="0 0 160 160" aria-hidden="true">
    {parts.map(p => {
      const at = start
      start += p.share * C
      return p.share > 0 && <circle key={p.color} cx="80" cy="80" r={R} fill="none" stroke={p.color} strokeWidth="24" strokeDasharray={`${Math.max(1, p.share * C - gap)} ${C}`} strokeDashoffset={-at} transform="rotate(-90 80 80)" />
    })}
    <text x="80" y="82" textAnchor="middle" className="adm-donut__total">{total}</text><text x="80" y="101" textAnchor="middle" className="adm-donut__unit">đặt chỗ</text>
  </svg>
}

function Pairs({ rows, view, range }: { rows: NonNullable<Dashboard['pairs']>; view: DashboardView; range: Period }) {
  return <section className="adm-card av3-panel" aria-labelledby="adm-pairs">
    <div className="av3-head adm-panelhead"><div><h3 id="adm-pairs">{view.pairSort === 'Recency' ? '10 cặp hợp tác gần đây nhất' : '10 cặp hợp tác nhiều nhất'}</h3><p className="av3-cap">Chỉ tính đặt chỗ đã thanh toán và đã hoàn thành tour.</p></div>
      <div className="adm-sort" role="group" aria-label="Sắp xếp">{([['Frequency', 'Nhiều nhất'], ['Recency', 'Gần đây nhất']] as const).map(([sort, label]) =>
        <Link key={sort} href={dashboardHref(range, { tab: 'ranking', pairSort: sort })} scroll={false} aria-current={view.pairSort === sort ? 'true' : undefined}>{label}</Link>)}</div></div>
    {rows.length === 0 ? <p className="av3-empty adm-pad">Chưa có cặp hợp tác nào trong khoảng thời gian này.</p> : <div className="av3-table-wrap"><table className="av3-table av3-table--stack">
      <thead><tr><th scope="col">Hạng</th><th scope="col">Công ty lữ hành</th><th scope="col">Xưởng nghề</th><th scope="col" className="adm-num">Số đặt chỗ</th><th scope="col" className="adm-num">Ngày tour gần nhất</th></tr></thead>
      <tbody>{rows.map((r, i) => <tr key={`${r.agencyId}|${r.providerId}`}><td data-label="Hạng">{i + 1}</td><td data-label="Công ty lữ hành"><b>{r.agency}</b></td><td data-label="Xưởng nghề">{r.provider}</td><td data-label="Số đặt chỗ" className="adm-num"><b>{r.bookings}</b></td><td data-label="Ngày tour gần nhất" className="adm-num">{viDate(r.lastDate)}</td></tr>)}</tbody>
    </table></div>}
  </section>
}

function Bookings({ table, view, range }: { table: NonNullable<Dashboard['table']>; view: DashboardView; range: Period }) {
  const page = (n: number) => ({ href: dashboardHref(range, { ...view, page: n }) }), first = (table.page - 1) * BOOKINGS_PER_PAGE
  const arrow = view.dir === 'asc' ? '↑' : '↓'
  return <section className="adm-card av3-panel" aria-labelledby="adm-bookings">
    <div className="av3-head adm-panelhead"><div><h3 id="adm-bookings">Danh sách đặt chỗ</h3><p className="av3-cap">Đặt chỗ được tạo trong khoảng thời gian đã chọn. Bấm tên cột để sắp xếp.</p></div></div>
    {table.total === 0 ? <p className="av3-empty adm-pad">{EMPTY}</p> : <>
      <div className="av3-table-wrap"><table className="av3-table av3-table--stack">
        <thead><tr>{BOOKING_COLUMNS.map(by => <th key={by} scope="col" className={by === 'price' ? 'adm-num' : undefined} aria-sort={view.by !== by ? undefined : view.dir === 'asc' ? 'ascending' : 'descending'}>
          <Link href={bookingSortHref(range, view, by)} scroll={false} className="adm-th">{HEADINGS[by]}<span aria-hidden="true">{view.by === by ? arrow : '↕'}</span></Link></th>)}</tr></thead>
        <tbody>{table.rows.map(r => <tr key={r.id}><td data-label={HEADINGS.date} className="adm-nowrap">{viDate(hanoiDate(r.date))}</td><td data-label={HEADINGS.agency}><b>{r.agency}</b></td><td data-label={HEADINGS.provider}>{r.provider}</td><td data-label={HEADINGS.experience}>{r.experience}</td>
          <td data-label={HEADINGS.status}><StatusPill tone={TONES[r.status]}>{NAMES[r.status] ?? r.status}</StatusPill></td><td data-label={HEADINGS.price} className="adm-num adm-nowrap">{vnd(r.price)}</td></tr>)}</tbody>
      </table></div>
      <div className="av3-panel__foot"><Pagination scroll={false} from={first + 1} to={first + table.rows.length} total={table.total} unit="đặt chỗ" prev={table.page > 1 ? page(table.page - 1) : undefined} next={table.page < table.pages ? page(table.page + 1) : undefined} /></div>
    </>}
  </section>
}
