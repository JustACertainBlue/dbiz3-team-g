// Screen 30 (PRF127 + entry to PRF128): "Hồ sơ xưởng của tôi". Mockup hab-mockup-v3/png/30: the owner sees the same page as
// screen 24 plus an edit button, links to their own experience pages and the workshop calendar (compact month grid).
// Anyone else (UBND review panel), and a profile that is not published yet, get the previous page unchanged.
import React from 'react'
import Link from 'next/link'
import { Bus, Check, Clock, Info, Languages, Mail, MapPin, PencilLine, Phone, QrCode, Users, type LucideIcon } from 'lucide-react'
import { currentServerSession } from '@/lib/auth/server-session'
import { paymentsEnabled } from '@/lib/flags'
import { loadExploreRuntime, loadProviderCalendarSeed } from '@/lib/explore/seed-repository'
import { pendingRevision, providerView } from '@/lib/explore/v3-provider'
import { defaultCalendarDay, monthCalendar } from '@/lib/explore/v3-provider'
import Gallery from '@/app/explore/v3/Gallery'
import HighlightGrid from '@/app/explore/v3/HighlightGrid'
import PageTabs from '@/app/explore/v3/PageTabs'
import ChatButton from '@/app/explore/v3/ChatButton'
import { showAllExperiences } from '@/lib/explore/show-all-experiences'
import PreviewChip from '../v3/PreviewChip'
import PreviewLock from '../v3/PreviewLock'
import LegacyProviderProfile from './LegacyProviderProfile'
import OwnerExperienceCard from '../v3/OwnerExperienceCard'
import MonthCalendar from '@/app/explore/providers/[id]/MonthCalendar'
import '@/app/explore/v3/explore-v3.css'
import '../v3/provider-v3.css'

export const dynamic = 'force-dynamic'

const INFO_ICONS: Record<string, LucideIcon> = { 'Địa chỉ': MapPin, 'Giờ nhận đoàn': Clock, 'Sức chứa': Users, 'Ngôn ngữ hướng dẫn': Languages, 'Đỗ xe': Bus, 'Thanh toán': QrCode, 'Điện thoại': Phone, 'Email': Mail }

export default async function ProviderProfilePage({ params, searchParams = {} }: { params: { providerId: string }; searchParams?: Record<string, string | string[] | undefined> }) {
  const session = await currentServerSession()
  const owner = session.authenticated && session.role === 'Local_Provider' && session.providerId === params.providerId
  const seed = owner ? await loadExploreRuntime() : null
  // An agency-shaped viewer makes the view show the group prices and contact lines; nothing is looked up for the placeholder id.
  const view = seed ? providerView(seed, params.providerId, { kind: 'agency', agencyId: '__provider-owner__' }, new Date(), paymentsEnabled()) : null
  if (!view) return <LegacyProviderProfile params={params} />

  const id = params.providerId
  const waiting = pendingRevision(seed!, id) // H18 B2: a later version waits for UBND while this page shows the published one
  // "Lịch trống" is the calendar of screen 24 in preview mode (decision A1): bookings and opening hours of this provider only.
  const calendarSeed = await loadProviderCalendarSeed(id)
  const now = new Date()
  const chosen = defaultCalendarDay(calendarSeed, id, '', now)
  const thang = typeof searchParams.thang === 'string' && /^\d{4}-\d{2}$/.test(searchParams.thang) ? searchParams.thang
    : (chosen || new Date(now.getTime() + 7 * 3_600_000).toISOString()).slice(0, 7)
  const month = monthCalendar(calendarSeed, id, thang, now)

  return <div className="v3p pv3-root">
    <div className="hab-band"><nav aria-label="Đường dẫn" className="v3-crumbs"><Link href={`/provider/${id}/dashboard`}>Trang chủ</Link><span aria-hidden="true">›</span><Link href={`/village/${view.villageId}`}>{view.villageTitle}</Link><span aria-hidden="true">›</span><span aria-current="page">{view.name}</span></nav></div>
    {waiting && <div className="hab-band"><p className="pv3-pending" role="status">Có thay đổi đang chờ UBND duyệt – trang công khai vẫn hiện bản cũ.</p></div>}
    <PageTabs items={[{ href: '#tong-quan', label: 'Tổng quan' }, { href: '#trai-nghiem', label: 'Trải nghiệm' }, { href: '#lich', label: 'Lịch trống' }, { href: '#thong-tin', label: 'Thông tin & liên hệ' }, ...(view.faq.length > 0 ? [{ href: '#hoi-dap', label: 'Câu hỏi thường gặp' }] : [])]} />

    <section id="tong-quan" className="hab-band v3d-sec v3d-sec--top">
      <div className="v3p-head">
        <div className="v3p-head__who">
          <span className="v3p-mark" aria-hidden="true">{view.initials}</span>
          <div><p className="v3d-eyebrow">{view.eyebrow}</p><h1 className="v3d-h1 v3p-h1">{view.name}</h1><p className="v3d-provider">{view.address}</p></div>
        </div>
        <div className="v3p-head__acts">
          <PreviewChip />
          <Link href={`/provider/${id}/edit`} className="v3p-chat" aria-label="Sửa hồ sơ xưởng" title="Sửa hồ sơ xưởng"><PencilLine aria-hidden="true" /></Link>
        </div>
      </div>
      <div className={`v3d-hero${view.images.length ? '' : ' v3d-hero--nogal'}`}>
        {view.images.length > 0 && <Gallery images={view.images} alt={view.name} maxWidth={804} keepOrder />}
        <aside className="v3d-side"><div className="v3-card v3d-owner">
          <div className="v3d-owner__who"><span className="v3d-avatar v3p-avatar" aria-hidden="true">{view.owner.initials}</span><div><p className="v3d-owner__name">{view.owner.name}</p><p className="v3-cap">{view.owner.title}</p></div></div>
          {view.owner.phone && <p className="v3d-owner__phone v3-tnum">{view.owner.phone}</p>}
          {view.owner.email && <p className="v3d-owner__mail" title={view.owner.email}>{view.owner.email}</p>}
        </div></aside>
      </div>

      {view.highlights.length > 0 && <section aria-labelledby="v3p-hl" className="v3d-block">
        <h2 id="v3p-hl" className="v3-h3 v3d-mb v3p-hl__h">Điểm nổi bật của xưởng</h2>
        <HighlightGrid items={view.highlights} />
      </section>}

      <div className="v3d-about">
        <div className="v3d-about__main">{view.about.length > 0 && <div className="v3d-stack"><h2 className="v3-h2">Giới thiệu xưởng</h2>{view.about.map((item, index) => <p key={index} className="v3d-lead v3p-lead">{item.lead && <b>{item.lead}</b>}{item.text}</p>)}</div>}</div>
        {view.suitableFor.length > 0 && <aside className="v3d-about__side"><h2 className="v3-h3 v3d-mb">Xưởng hợp với</h2><div className="v3d-gchips">{view.suitableFor.map(term => <span key={term} className="v3d-gchip"><Check aria-hidden="true" />{term}</span>)}</div></aside>}
      </div>
    </section>

    <section id="trai-nghiem" className="hab-band v3d-sec">
      <div className="v3-head"><div><h2 className="v3-h2">Trải nghiệm của xưởng ({view.experiences.length})</h2></div></div>
      <div className="v3p-exlist">{view.experiences.slice(0, 3).map(item => <OwnerExperienceCard key={item.id} item={item} href={`/provider/${id}/experiences/${item.id}`} />)}</div>
      {showAllExperiences(view.experiences.length) && <div className="v3-more-row"><Link href={`/provider/${id}/experiences`} className="v3-more">Xem tất cả trải nghiệm ›</Link></div>}
    </section>

    <section id="lich" className="hab-band v3d-sec">
      <h2 className="v3-h2 v3d-mb">Lịch trống</h2>
      <MonthCalendar month={month} basePath={`/provider/${id}`} isAgency preview initial={chosen} experiences={view.experiences.map(item => ({ id: item.id, name: item.name, max: Number(seed?.experiences.find(row => row.experience_id === item.id)?.max_participants) || undefined }))} />
    </section>

    {view.info.length > 0 && <section id="thong-tin" className="hab-band v3d-sec">
      <h2 className="v3-h2 v3d-mb">Thông tin &amp; liên hệ</h2>
      <div className="v3-card v3p-kv"><div className="v3p-kvg">{view.info.map(row => { const Icon = INFO_ICONS[row.label] ?? Info; return <div key={row.label} className="v3p-kvi"><Icon aria-hidden="true" /><div><b>{row.label}</b><span className={row.label === 'Email' ? 'v3p-brk' : undefined} title={row.label === 'Email' ? row.value : undefined}>{row.value}</span></div></div> })}</div></div>
    </section>}

    {view.faq.length > 0 && <section id="hoi-dap" className="hab-band v3d-sec v3d-sec--last">
      <h2 className="v3-h2">Câu hỏi thường gặp về xưởng</h2>
      <div className="v3d-faqg">{[view.faq.slice(0, Math.ceil(view.faq.length / 2)), view.faq.slice(Math.ceil(view.faq.length / 2))].map((column, index) => <div key={index} className="v3d-faqc">
        {column.map(item => <details key={item.q} className="v3d-fq"><summary>{item.q}</summary><p>{item.a}</p></details>)}
      </div>)}</div>
    </section>}
  </div>
}
