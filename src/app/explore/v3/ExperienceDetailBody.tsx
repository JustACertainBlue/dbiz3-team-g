// Body of the experience detail, from the title bar to the FAQ: mockup 04 (Tour Agency), 23 (Guest) and, as a preview of 04, screen 33
// (the owner of the experience). In preview the agency's actions are drawn as the agency sees them but locked (PreviewLock,
// human review 30/11). One component, so the owner always sees what the agency sees.
import React from 'react'
import Link from 'next/link'
import { ArrowUp, Check, CircleCheck, Clock, CreditCard, Hourglass, House, Info, Lock, Mail, MapPin, MessageSquare, Phone, Sparkles, Users, WandSparkles, type LucideIcon } from 'lucide-react'
import type { DetailView, SlotRow } from '@/lib/explore/v3-detail'
import AiBox from './AiBox'
import ChatButton from './ChatButton'
import { CHAT_LOGIN_LABEL, chatLoginHref } from '@/app/messages/chat-open'
import ShareButton from './ShareButton'
import RequestButton from './RequestButton'
import HighlightGrid from './HighlightGrid'
import Gallery from './Gallery'
import { vnd } from './ExperienceCard'
import { DateField, DateSearchForm } from './DateField'
import { GuestsField } from './GuestsInput'
import SlotTable from '../experiences/[id]/SlotTable'
import PreviewLock from '@/app/provider/v3/PreviewLock'
import { experienceLoginHref } from './login-href'

export type DetailMode = 'guest' | 'agency' | 'preview'

// H20 "Thông tin & liên hệ": icons of design 12 (thiet-ke-1212), rows in the `v3p-kv` style of the workshop page.
const INFO_ICONS: Record<string, LucideIcon> = {
  'Địa điểm tổ chức': MapPin, 'Xưởng tổ chức': House, 'Giờ nhận đoàn': Clock, 'Thời lượng mỗi ca': Hourglass, 'Sức chứa': Users,
  'Ngôn ngữ hướng dẫn': MessageSquare, 'Thanh toán': CreditCard, 'Điện thoại': Phone, 'Email': Mail,
}
const LOCKED_CONTACT = 'Đăng nhập tài khoản công ty lữ hành để xem'

export default function ExperienceDetailBody({ view, mode, query, slots, week, dateLong, dateError = '', today, controls, signedIn = false, loginNext = '/' }: {
  view: DetailView; mode: DetailMode; query: { date: string; guests: number | null }; slots: SlotRow[]; week: string; dateLong: string
  /** guest mode: signed in as a workshop / UBND / Sở, so no "Đăng nhập để nhắn xưởng" (H29) */
  signedIn?: boolean
  /** guest mode: this page with its query, the `next` of the login button (H29) */
  loginNext?: string
  dateError?: string; today?: string
  /** preview: status chip and pencil, right of the name on the title row (H20, design 12/12 screen 14) */
  controls?: React.ReactNode
}) {
  const isAgency = mode !== 'guest'
  const preview = mode === 'preview'
  const lock = (node: React.ReactNode, block = false) => preview ? <PreviewLock block={block}>{node}</PreviewLock> : node
  // EX-14 (test 20/12): after signing in, the guest comes back to this experience with the same day and group size.
  const loginHref = experienceLoginHref(view.id, query)
  const aiHref = (text: string) => isAgency ? `/ai-matching?prompt=${encodeURIComponent(text)}` : loginHref
  const [providerName, ...placeParts] = view.providerLine.split(' · ')
  // H20: the workshop page of the viewer's side; the owner's preview links to their own page.
  const providerHref = preview ? `/provider/${view.providerId}` : `/explore/providers/${view.providerId}`
  const providerLink = <Link className="v3-wlink" href={providerHref}>{providerName}</Link>
  const plainProviderLink = <Link className="v3-wlink v3-wlink--plain" href={providerHref}>{providerName}</Link>
  // H18b: the owner box ("Chủ <Xưởng …>") without underline; links inside sentences keep providerLink.
  const ownerProviderLink = <Link className="v3-wlink v3-wlink--noline" href={providerHref}>{providerName}</Link>
  const providerLineNode = <>{plainProviderLink}{placeParts.length > 0 && ` · ${placeParts.join(' · ')}`}</>
  const groupTitle = view.group.guests ? `Gợi ý cho đoàn ${view.group.guests} khách của bạn` : 'Gợi ý cho đoàn của bạn'
  const titleSide = <div className="v3d-titleside">
    {lock(<ShareButton title={view.name} />)}
    <span className="v3d-from"><span className="v3-cap v3-block">Giá từ</span><span><b className="v3d-fromprice">{vnd(view.priceFrom)}</b><span className="v3-cap"> /khách</span></span></span>
    {mode === 'agency' && <span className="m-only"><RequestButton experiences={[{ id: view.id, name: view.name, max: view.maxGuests }]} date={query.date} guests={query.guests} label="Gửi yêu cầu" /></span>}
    {isAgency ? lock(<a className="hab-btn hab-btn--primary v3d-golich" href="#lich">Xem lịch &amp; đặt chỗ</a>) : <Link className="hab-btn hab-btn--primary" href={loginHref}>Đăng nhập để đặt chỗ</Link>}
  </div>
  return <>
    <section id="tong-quan" className="hab-band v3d-sec v3d-sec--top">
      {preview
        ? <div className="v3d-titlebar v3d-titlebar--preview">
          <div className="v3d-tb__row"><h1 className="v3d-h1">{view.name}</h1><div className="v3d-tb__ctl">{controls}</div></div>
          <p className="v3d-provider"><MapPin aria-hidden="true" /><span>{providerLineNode}</span></p>
          {titleSide}
        </div>
        : <div className="v3d-titlebar">
          <div><h1 className="v3d-h1">{view.name}</h1><p className="v3d-provider"><MapPin aria-hidden="true" /><span>{providerLineNode}</span></p></div>
          {titleSide}
        </div>}
      <div className={`v3d-hero${view.images.length ? '' : ' v3d-hero--nogal'}`}>
        {view.images.length > 0 && <Gallery images={view.images} alt={view.name} maxWidth={804} keepOrder />}
        <aside className="v3d-side">
          <div className="v3-card v3d-owner">
            <div className="v3d-owner__who"><span className="v3d-avatar" aria-hidden="true">{view.owner.initials}</span><div><p className="v3d-owner__name">{view.owner.name}</p><p className="v3-cap">{view.owner.title.startsWith(`Chủ ${providerName}`) ? <>Chủ {ownerProviderLink}{view.owner.title.slice(`Chủ ${providerName}`.length)}</> : view.owner.title}</p></div></div>
            {view.owner.phone && <p className="v3d-owner__phone">Điện thoại <span className="v3-tnum">{view.owner.phone}</span></p>}
            {isAgency ? lock(<ChatButton experienceId={view.id} />) : <Link className="hab-btn hab-btn--secondary hab-btn--sm" href={`/explore/providers/${view.providerId}`}>Xem hồ sơ xưởng</Link>}
            {/* H29 (decision Q5): a signed-out Guest keeps the workshop link and gets the login button back to this page. */}
            {mode === 'guest' && !signedIn && <Link className="hab-btn hab-btn--secondary hab-btn--sm" href={chatLoginHref(loginNext)}>{CHAT_LOGIN_LABEL}</Link>}
          </div>
          {lock(<form className="v3d-aimini" aria-label="Ghép tour AI" action={isAgency ? '/ai-matching' : '/login'} method="get">
            <span className="v3-aibrand"><span className="v3-dotm" aria-hidden="true"><WandSparkles /></span><b>Ghép tour AI</b></span>
            <p className="v3d-aimini__t">Kể yêu cầu của đoàn, AI gợi ý trải nghiệm hợp với đoàn.</p>
            <label className="v3d-aimini__in"><span className="v3-sr">Yêu cầu của đoàn</span><input name={isAgency ? 'prompt' : undefined} placeholder="VD: 20 học sinh, 25/11" /><button type="submit" className="v3-aisend" aria-label="Gửi cho Ghép tour AI"><ArrowUp /></button></label>
            {['Trải nghiệm cho đoàn học sinh', 'Trải nghiệm nhận đoàn 30 khách'].map(text => <Link key={text} className="v3d-aimini__q" href={aiHref(text)}><Sparkles aria-hidden="true" />{text}</Link>)}
          </form>, true)}
        </aside>
      </div>

      {view.highlights.length > 0 && <section aria-labelledby="v3d-hl" className="v3d-block">
        <h2 id="v3d-hl" className="v3-h3 v3d-mb">Điểm nổi bật của trải nghiệm</h2>
        <HighlightGrid items={view.highlights} />
      </section>}

      <section aria-labelledby="v3d-rec" className="v3d-block">
        <div className="v3d-rec">
          <h2 id="v3d-rec" className="v3d-rec__h">{groupTitle}</h2>
          <div className="v3d-rec__b">
            <div>
              <p className="v3d-rec__name">{view.group.guests ? `${view.group.guests} × ` : ''}<a href="#lich">{view.name}</a></p>
              <p className="v3d-rec__sub">{providerLink} · 1 ca {view.durationText}</p>
              {view.group.perGuest.length > 0 && <><p className="v3d-rec__each">Mỗi khách có:</p><div>{view.group.perGuest.map(item => <span key={item} className="v3-mini">{item}</span>)}</div></>}
            </div>
            <div>
              {view.group.guide && <p className="v3d-rl v3d-rl--ok"><Check aria-hidden="true" />Có nghệ nhân hướng dẫn cả buổi</p>}
              {view.group.cancel && <p className="v3d-rl"><Info aria-hidden="true" /><span><b>{view.group.cancel.split(':')[0]}:</b>{view.group.cancel.slice(view.group.cancel.indexOf(':') + 1)}</span></p>}
              <p className="v3d-rl v3d-rl--ok"><Check aria-hidden="true" /><span><b>Không cần trả trước</b>, chỉ thanh toán khi xưởng đã giữ chỗ</span></p>
            </div>
            <div className="v3d-rec__price">
              {(view.group.dateText || view.group.guests) && <p className="v3d-rec__when">{[view.group.dateText, view.group.guests ? `${view.group.guests} khách` : ''].filter(Boolean).join(' · ')}</p>}
              {view.group.price.kind === 'group' && <><b className="v3r__total">{vnd(view.group.price.total)}</b>
                {view.group.price.old !== null && <span className="v3r__old">{vnd(view.group.price.old)}</span>}
                {view.group.price.old !== null && <span className="v3r__disc v3d-save">Tiết kiệm {view.group.price.note.replace(/\D+/g, '')}% giá đoàn</span>}
                {view.group.price.old === null && view.group.price.note && <span className="v3r__nodisc">{view.group.price.note}</span>}</>}
              {view.group.price.kind === 'locked' && <><p className="v3-cap">Giá cho đoàn {view.group.guests} khách</p><Link href={loginHref} className="v3r__lock"><Lock aria-hidden="true" />Đăng nhập để xem giá đoàn</Link></>}
              {view.group.price.kind === 'from' && <><span className="v3-cap">Giá từ</span><b className="v3r__total">{vnd(view.group.price.perPerson)}<span className="v3-cap"> /khách</span></b></>}
              {isAgency
                ? <>{lock(<RequestButton experiences={[{ id: view.id, name: view.name, max: view.maxGuests }]} date={query.date} guests={query.guests} className="hab-btn hab-btn--primary v3d-req" />)}<p className="v3-cap">Đừng lo, gửi yêu cầu chưa mất phí. Xưởng nhận lời mới giữ chỗ.</p></>
                : <><Link className="hab-btn hab-btn--primary v3d-req" href={loginHref}>Đăng nhập để đặt chỗ</Link><p className="v3-cap">Chưa có tài khoản? <Link className="v3-link" href="/register">Đăng ký tài khoản công ty lữ hành</Link></p></>}
            </div>
          </div>
        </div>
      </section>

      <div className="v3d-about">
        <div className="v3d-about__main">
          {view.about.length > 0 && <div className="v3d-stack"><h2 className="v3-h2">Về trải nghiệm này</h2>{view.about.map((item, index) => <p key={index} className="v3d-lead">{item.lead && <b>{item.lead}</b>}{item.text}</p>)}</div>}
          {view.suitableFor.length > 0 && <div><h2 className="v3-h3 v3d-mb">Rất hợp cho đoàn của bạn</h2><div className="v3d-gchips">{view.suitableFor.map(term => <span key={term} className="v3d-gchip"><Check aria-hidden="true" />{term}</span>)}</div></div>}
        </div>
        {view.perfect && <aside className="v3d-about__side"><div className="v3d-perfect">
          <p className="v3d-perfect__t">{view.perfect.title}</p>
          {view.perfect.lines.map(line => <div key={line} className="v3d-perfect__i"><Clock aria-hidden="true" /><span>{line}</span></div>)}
          {view.perfect.extras.length > 0 && <><p className="v3d-perfect__t v3d-perfect__t--sm">Có thêm:</p>{view.perfect.extras.map(line => <div key={line} className="v3d-perfect__i"><Check aria-hidden="true" /><span>{line}</span></div>)}</>}
          {lock(<a className="hab-btn hab-btn--primary" href="#lich">Chọn ngày</a>)}
        </div></aside>}
      </div>
    </section>

    <section id="lich" className="hab-band v3d-sec">
      <h2 className="v3-h2">Giá &amp; lịch trống</h2>
      {lock(<DateSearchForm role="search" aria-label="Đổi ngày và số khách" className="v3-sbar v3d-change" action={`/explore/experiences/${view.id}#lich`} method="get">
        <DateField id="v3d-date" name="date" label="Chọn ngày" defaultValue={query.date} initialError={dateError} today={today} />
        <label className="v3-seg"><span className="v3-sv"><span className="v3-sl">Số khách<span className="v3-sl__x"> trong đoàn</span></span><GuestsField id="v3d-guests" name="guests" defaultValue={query.guests ? String(query.guests) : ''} max={view.maxGuests} /></span></label>
        <button type="submit" className="v3-sbtn v3d-change__btn">Thay đổi tìm kiếm</button>
      </DateSearchForm>, true)}
      <SlotTable experienceId={view.id} date={query.date} name={view.name} slots={slots} guests={query.guests} max={view.maxGuests} price={view.group.price} perGuest={view.group.perGuest} guide={view.group.guide}
        cancel={view.group.cancel} isAgency={isAgency} dateLong={dateLong} week={week} preview={preview} />
    </section>

    {view.includes.length > 0 && <section id="bao-gom" className="hab-band v3d-sec">
      <div className="v3-head"><div><h2 className="v3-h2">Bao gồm &amp; tiện ích của {view.name}</h2><p className="v3-sub">Mọi thứ đoàn nhận được trong một ca {view.durationText}, đã tính trong giá.</p></div></div>
      <div className="v3d-fac">{view.includes.map(group => <div key={group.title} className="v3d-fg"><h3>{group.title}</h3>
        {group.items.length > 0 && <ul>{group.items.map(item => <li key={item}><Check aria-hidden="true" /><span>{item}</span></li>)}</ul>}
        {group.note && <p className="v3d-gnote">{group.note}</p>}</div>)}</div>
    </section>}

    <section id="chinh-sach" className="hab-band v3d-sec">
      <div className="v3-head"><div><h2 className="v3-h2">Chính sách của xưởng</h2><p className="v3-sub">{providerLink} nhận yêu cầu riêng của đoàn, bạn ghi chú khi gửi yêu cầu đặt chỗ.</p></div></div>
      <div className="v3-card v3d-pols"><dl>{view.policies.map(policy => <div key={policy.title} className="v3d-pol"><dt>{policy.title}</dt><dd>
        {policy.title === 'Hình thức thanh toán' && <div><span className="v3d-pay v3d-pay--g">Thanh toán QR</span><span className="v3d-pay">Tài khoản của xưởng</span></div>}
        {policy.rows.map((row, index) => <React.Fragment key={index}>{row.when && <span className="v3d-pst">{row.when}</span>}<span className="v3d-pdesc">{row.what}</span></React.Fragment>)}
      </dd></div>)}</dl></div>
    </section>

    {view.info.length > 0 && <section id="thong-tin" className="hab-band v3d-sec">
      <h2 className="v3-h2 v3d-mb">Thông tin &amp; liên hệ</h2>
      <div className="v3-card v3p-kv"><div className="v3p-kvg">{view.info.map(row => { const Icon = INFO_ICONS[row.label] ?? Info; return <div key={row.label} className="v3p-kvi"><Icon aria-hidden="true" /><div><b>{row.label}</b>
        {row.label === 'Xưởng tổ chức'
          ? <span>{plainProviderLink}{row.note ? ` · ${row.note}` : ''}</span>
          : <span className={row.label === 'Email' && !row.locked ? 'v3p-brk' : undefined} title={row.label === 'Email' && !row.locked ? row.value : undefined}>{row.locked ? LOCKED_CONTACT : row.value}</span>}
      </div></div> })}</div></div>
    </section>}

    <section className="hab-band v3d-sec" aria-labelledby="v3d-ai">
      <div className="v3-head"><div><h2 id="v3d-ai" className="v3-h2">Chưa tìm được hoạt động phù hợp tại Làng {view.villageName}?</h2></div></div>
      {lock(<AiBox agency={isAgency} title="Kể cho AI nghe đoàn của bạn cần gì, AI sẽ gợi ý trải nghiệm phù hợp nhất cho đoàn."
        placeholder={`VD: đoàn 20 học sinh, muốn tự làm sản phẩm mang về…`}
        chips={[`Trải nghiệm khác ở ${view.villageName}`, 'Trải nghiệm cho 20 học sinh', 'Trải nghiệm tương tự ở làng nghề khác']} />, true)}
    </section>

    {view.faq.length > 0 && <section id="hoi-dap" className="hab-band v3d-sec v3d-sec--last">
      <h2 className="v3-h2">Câu hỏi thường gặp về {view.name}</h2>
      <div className="v3d-faqg">{[view.faq.slice(0, Math.ceil(view.faq.length / 2)), view.faq.slice(Math.ceil(view.faq.length / 2))].map((column, index) => <div key={index} className="v3d-faqc">
        {column.map(item => <details key={item.q} className="v3d-fq"><summary>{item.q}</summary><p>{item.a}</p></details>)}
      </div>)}</div>
    </section>}
  </>
}
