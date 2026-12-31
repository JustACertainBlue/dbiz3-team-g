import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { resolveViewer } from '../../../../lib/explore/catalog';
import { detailView, slotRows, weekNote } from '../../../../lib/explore/v3-detail';
import { loadExperienceSlots, loadExploreRuntime } from '../../../../lib/explore/seed-repository';
import { localTodayYmd, validateFutureDate } from '../../../../lib/explore/date';
import { parseSearch } from '../../../../lib/explore/v3-search';
import { currentServerSession } from '../../../../lib/auth/server-session';
import { paymentsEnabled } from '../../../../lib/flags';
import ExploreTracker from '../../ExploreTracker';
import SearchBar from '../../v3/SearchBar';
import PageTabs from '../../v3/PageTabs';
import MobileDetailTop from '../../v3/MobileDetailTop';
import ExperienceDetailBody from '../../v3/ExperienceDetailBody';
import { pathWithQuery } from '@/app/messages/chat-open';
import '../../v3/explore-v3.css';

export const dynamic = 'force-dynamic';

type Params = Record<string, string | string[] | undefined>;

// UI v3 Đợt 1: DSC033 Tour Agency = mockup 04, DSC124 Guest = mockup 23 (human decisions 2026-11-18 #3, #4, #5, #9, #10).
export default async function ExperienceEntry({ params, searchParams }: { params: { id: string }; searchParams: Params }) {
  // H24: catalog, session and slots are independent; read them in parallel.
  const [seed, session, slotData] = await Promise.all([loadExploreRuntime(), currentServerSession(), loadExperienceSlots()]);
  const viewer = resolveViewer(seed, session.role === 'Tour_Agency' ? session.agencyId : null, true);
  const isAgency = viewer.kind === 'agency';
  const rawQuery = parseSearch(searchParams);
  const today = localTodayYmd();
  const dateState = validateFutureDate(rawQuery.date, today);
  const query = dateState.error ? { ...rawQuery, date: '' } : rawQuery;
  const view = detailView(seed, params.id, viewer, { date: query.date, guests: query.guests }, slotData, paymentsEnabled());
  if (!view) notFound();
  const slots = slotRows(seed, slotData, view.id, query.date, query.guests, Date.now());
  const week = query.date ? weekNote(seed, view.providerId, query.date) : '';
  const dateLong = query.date ? `${view.group.dateText.split(' ')[0]} ${view.group.dateText.split(' ')[1]}, ${query.date.slice(8, 10)}/${query.date.slice(5, 7)}/${query.date.slice(0, 4)}` : '';

  return <div className={`v3p m-detail${view.images.length ? '' : ' m-detail--nophoto'}`}>
    <MobileDetailTop title={view.name} fallback="/explore/search" />
    <ExploreTracker demoAgencyId={isAgency ? viewer.agencyId : undefined} detailExperienceId={view.id} />
    <div className="hab-band v3s-top">
      <SearchBar q={query.q} date={dateState.validDate} dateError={dateState.error} today={today} guests={query.guests ? String(query.guests) : ''} label="Sửa tìm kiếm" />
      <nav aria-label="Đường dẫn" className="v3-crumbs"><Link href="/explore">Trang chủ</Link><span aria-hidden="true">›</span><Link href="/explore/search">Khám phá</Link><span aria-hidden="true">›</span><Link href={`/village/${view.villageId}`}>{view.villageName}</Link><span aria-hidden="true">›</span><span aria-current="page">{view.name}</span></nav>
    </div>
    <PageTabs stickyAgency={isAgency} items={[{ href: '#tong-quan', label: 'Tổng quan' }, { href: '#lich', label: 'Giá & lịch trống' }, { href: '#bao-gom', label: 'Bao gồm & tiện ích' }, { href: '#chinh-sach', label: 'Chính sách' }, ...(view.info.length > 0 ? [{ href: '#thong-tin', label: 'Thông tin & liên hệ' }] : []), ...(view.faq.length > 0 ? [{ href: '#hoi-dap', label: 'Câu hỏi thường gặp' }] : [])]} />

    <ExperienceDetailBody view={view} mode={isAgency ? 'agency' : 'guest'} signedIn={session.authenticated} loginNext={pathWithQuery(`/explore/experiences/${params.id}`, { ...searchParams, date: dateState.error ? undefined : searchParams.date })} query={query} slots={slots} week={week} dateLong={dateLong} dateError={dateState.error} today={today} />
  </div>;
}
