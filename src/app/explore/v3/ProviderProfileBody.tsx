// Body of the workshop profile page (H18b, 13/12): mockup 24 for the Tour Agency (DSC122) and the Guest (DSC123) on
// /explore/providers/[id], and screen 30 "Hồ sơ xưởng của tôi" (PRF127) for the owner's preview on /provider/[providerId].
// One component, as ExperienceDetailBody is for the experience detail, so a change reaches both sides at once.
// What depends on `mode` (kept exactly as the two pages drew it before the merge):
// - right of the name: round chat button (agency; a signed-out guest goes to /login?next=<this page>, H29; a signed-in actor
//   that is not a Tour Agency gets none) or preview chip + pencil (preview);
// - "Bạn và xưởng này": agency only; phone and email: never for a guest (the guest view-model has none either);
// - breadcrumb home, experience cards and "Xem tất cả" point to the owner's routes in preview;
// - "Trải nghiệm tương tự ở làng khác" is not drawn in preview (screen 30 never had it; H18b decision Q1).
import React from 'react'
import Link from 'next/link'
import { Bus, Check, Clock, Info, Languages, Mail, MapPin, MessageSquareText, PencilLine, Phone, QrCode, Users, type LucideIcon } from 'lucide-react'
import type { ProviderView } from '@/lib/explore/v3-provider'
import { showAllExperiences } from '@/lib/explore/show-all-experiences'
import PreviewChip from '@/app/provider/v3/PreviewChip'
import OwnerExperienceCard from '@/app/provider/v3/OwnerExperienceCard'
import CoverImage from './CoverImage'
import Gallery from './Gallery'
import HighlightGrid from './HighlightGrid'
import PageTabs from './PageTabs'
import { CARD_SIZES } from './image-sizes'
import ChatButton from './ChatButton'
import { CHAT_LOGIN_LABEL, chatLoginHref } from '@/app/messages/chat-open'
import ResultCard from './ResultCard'

export type ProviderProfileMode = 'agency' | 'guest' | 'preview'

const INFO_ICONS: Record<string, LucideIcon> = {
  'Địa chỉ': MapPin, 'Giờ nhận đoàn': Clock, 'Sức chứa': Users, 'Ngôn ngữ hướng dẫn': Languages, 'Đỗ xe': Bus,
  'Thanh toán': QrCode, 'Điện thoại': Phone, 'Email': Mail,
}
const CONTACT_ROWS = new Set(['Điện thoại', 'Email'])

export default function ProviderProfileBody({ view, mode, searchParams = {}, pending = false, tracker, signedIn = false, loginNext = '/' }: {
  view: ProviderView; mode: ProviderProfileMode
  /** guest mode: signed in as a workshop / UBND / Sở (no chat entry at all, H29) */
  signedIn?: boolean
  /** guest mode: this page with its query, the `next` of the login link (H29) */
  loginNext?: string
  /** agency / guest: the search query, kept on the experience cards */
  searchParams?: Record<string, string | string[] | undefined>
  /** preview: a later version waits for UBND (H18 B2) */
  pending?: boolean
  /** agency / guest: ExploreTracker, first child of the page root */
  tracker?: React.ReactNode
}) {
  const preview = mode === 'preview'
  const guest = mode === 'guest'
  const id = view.id
  const info = guest ? view.info.filter(row => !CONTACT_ROWS.has(row.label)) : view.info

  return <div className={preview ? 'v3p pv3-root' : 'v3p'}>
    {tracker}
    <div className="hab-band"><nav aria-label="Đường dẫn" className="v3-crumbs"><Link href={preview ? `/provider/${id}/dashboard` : '/explore'}>Trang chủ</Link><span aria-hidden="true">›</span><Link href={`/village/${view.villageId}`}>{view.villageTitle}</Link><span aria-hidden="true">›</span><span aria-current="page">{view.name}</span></nav></div>
    {preview && pending && <div className="hab-band"><p className="pv3-pending" role="status">Có thay đổi đang chờ UBND duyệt – trang công khai vẫn hiện bản cũ.</p></div>}
    <PageTabs items={[{ href: '#tong-quan', label: 'Tổng quan' }, { href: '#trai-nghiem', label: 'Trải nghiệm' }, { href: '#thong-tin', label: 'Thông tin & liên hệ' }, ...(view.faq.length > 0 ? [{ href: '#hoi-dap', label: 'Câu hỏi thường gặp' }] : [])]} />

    <section id="tong-quan" className="hab-band v3d-sec v3d-sec--top">
      <div className="v3p-head">
        <div className="v3p-head__who">
          <div><h1 className="v3d-h1 v3p-h1">{view.name}</h1><p className="v3d-provider"><MapPin aria-hidden="true" /><span><Link className="v3-wlink v3-wlink--plain" href={`/village/${view.villageId}`}>{view.villageTitle}</Link>{` · ${view.address}`}</span></p></div>
        </div>
        {preview
          ? <div className="v3p-head__acts">
            <PreviewChip />
            <Link href={`/provider/${id}/edit`} className="v3p-chat" aria-label="Sửa hồ sơ xưởng" title="Sửa hồ sơ xưởng"><PencilLine aria-hidden="true" /></Link>
          </div>
          : mode === 'agency'
            ? view.firstExperienceId && <ChatButton experienceId={view.firstExperienceId} className="v3p-chat" label="Nhắn tin cho xưởng"><MessageSquareText aria-hidden="true" /></ChatButton>
            : !signedIn && <Link href={chatLoginHref(loginNext)} className="v3p-chat" aria-label={CHAT_LOGIN_LABEL} title={CHAT_LOGIN_LABEL}><MessageSquareText aria-hidden="true" /></Link>}
      </div>
      <div className={`v3d-hero${view.images.length ? '' : ' v3d-hero--nogal'}`}>
        {view.images.length > 0 && <Gallery images={view.images} alt={view.name} maxWidth={804} keepOrder />}
        <aside className="v3d-side">
          <div className="v3-card v3d-owner">
            <div className="v3d-owner__who"><span className="v3d-avatar v3p-avatar" aria-hidden="true">{view.owner.initials}</span><div><p className="v3d-owner__name">{view.owner.name}</p><p className="v3-cap">{view.owner.title}</p></div></div>
            {!guest && view.owner.phone && <p className="v3d-owner__phone v3-tnum">{view.owner.phone}</p>}
            {!guest && view.owner.email && <p className="v3d-owner__mail" title={view.owner.email}>{view.owner.email}</p>}
          </div>
          {mode === 'agency' && view.together && <div className="v3d-perfect v3p-together">
            <p className="v3d-perfect__t v3p-together__t">Bạn và xưởng này</p>
            <div className="v3d-perfect__i"><Check aria-hidden="true" /><span>{view.together.count} lần đặt chỗ, lần gần nhất <b>{view.together.latest}</b> {view.together.status}</span></div>
            <Link href={view.together.href} className="v3-link v3p-together__link">Xem lịch sử đặt chỗ</Link>
          </div>}
        </aside>
      </div>

      {view.highlights.length > 0 && <section aria-labelledby="v3p-hl" className="v3d-block">
        <h2 id="v3p-hl" className="v3-h3 v3d-mb v3p-hl__h">Điểm nổi bật của xưởng</h2>
        <HighlightGrid items={view.highlights} />
      </section>}

      <div className="v3d-about">
        <div className="v3d-about__main">
          {view.about.length > 0 && <div className="v3d-stack"><h2 className="v3-h2">Giới thiệu xưởng</h2>{view.about.map((item, index) => <p key={index} className="v3d-lead v3p-lead">{item.lead && <b>{item.lead}</b>}{item.text}</p>)}</div>}
        </div>
        {view.suitableFor.length > 0 && <aside className="v3d-about__side"><h2 className="v3-h3 v3d-mb">Xưởng hợp với</h2><div className="v3d-gchips">{view.suitableFor.map(term => <span key={term} className="v3d-gchip"><Check aria-hidden="true" />{term}</span>)}</div></aside>}
      </div>
    </section>

    <section id="trai-nghiem" className="hab-band v3d-sec">
      <div className="v3-head"><div><h2 className="v3-h2">Trải nghiệm của xưởng ({view.experiences.length})</h2></div></div>
      <div className="v3p-exlist">{view.experiences.slice(0, 3).map(item => preview
        ? <OwnerExperienceCard key={item.id} item={item} href={`/provider/${id}/experiences/${item.id}`} />
        : <ResultCard key={item.id} item={item} query={searchParams} variant="provider" />)}</div>
      {/* EX-01 (test chéo 20/12): "Xem tất cả" opens the rest of this workshop's experiences here, not the search of every workshop. */}
      {showAllExperiences(view.experiences.length) && (preview ? <div className="v3-more-row"><Link href={`/provider/${id}/experiences`} className="v3-more">Xem tất cả trải nghiệm ›</Link></div>
        : <details className="v3p-allex"><summary className="v3-more">Xem tất cả trải nghiệm ({view.experiences.length}) ›</summary>
          <div className="v3p-exlist">{view.experiences.slice(3).map(item => <ResultCard key={item.id} item={item} query={searchParams} variant="provider" />)}</div></details>)}
    </section>

    {info.length > 0 && <section id="thong-tin" className="hab-band v3d-sec">
      <h2 className="v3-h2 v3d-mb">Thông tin &amp; liên hệ</h2>
      <div className="v3-card v3p-kv"><div className="v3p-kvg">{info.map(row => { const Icon = INFO_ICONS[row.label] ?? Info; return <div key={row.label} className="v3p-kvi"><Icon aria-hidden="true" /><div><b>{row.label}</b><span className={row.label === 'Email' ? 'v3p-brk' : undefined} title={row.label === 'Email' ? row.value : undefined}>{row.value}</span></div></div> })}</div></div>
    </section>}

    {!preview && view.similar.length > 0 && <section className="hab-band v3d-sec" aria-labelledby="v3p-sim">
      <div className="v3-head"><div><h2 id="v3p-sim" className="v3-h2">Trải nghiệm tương tự ở làng khác</h2></div></div>
      <div className="v3p-simgrid">{view.similar.map(card => <Link key={card.id} href={`/explore/experiences/${card.id}`} className="v3-card v3p-sim">
        <CoverImage image={card.image} fallback={card.fallbackImage} hideEmpty alt="" sizes={CARD_SIZES} className="v3p-sim__img" />
        <span className="v3p-sim__body"><span className="v3-craft">{card.craft}</span><b className="v3p-sim__name">{card.name}</b><span className="v3-cap">{[card.location.split(',')[0], card.meta.split(' · ')[0], card.meta.split(' · ')[1]?.replace('Tối đa', 'tối đa').replace('/ca', '')].filter(Boolean).join(' · ')}</span></span>
      </Link>)}</div><div className="v3-more-row"><Link href="/explore/search" className="v3-more">Xem tất cả ›</Link></div>
    </section>}

    {view.faq.length > 0 && <section id="hoi-dap" className="hab-band v3d-sec v3d-sec--last">
      <h2 className="v3-h2">Câu hỏi thường gặp về xưởng</h2>
      <div className="v3d-faqg">{[view.faq.slice(0, Math.ceil(view.faq.length / 2)), view.faq.slice(Math.ceil(view.faq.length / 2))].map((column, index) => <div key={index} className="v3d-faqc">
        {column.map(item => <details key={item.q} className="v3d-fq"><summary>{item.q}</summary><p>{item.a}</p></details>)}
      </div>)}</div>
    </section>}
  </div>
}
