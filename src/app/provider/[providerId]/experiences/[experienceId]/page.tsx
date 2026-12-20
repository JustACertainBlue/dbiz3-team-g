// Screen 33 (EXP068): "Chi tiết trải nghiệm của xưởng". Mockup hab-mockup-v3/png/33: the public detail (mockup 04) as the owner
// sees it (H20: no "Xem trước" chip; status and pencil on the title row). An experience that is not on the public catalog (archived, provider not verified) keeps the previous page.
import React from 'react'
import Link from 'next/link'
import { PencilLine } from 'lucide-react'
import { currentServerSession } from '@/lib/auth/server-session'
import { hanoiDate } from '@/lib/booking/clock'
import { paymentsEnabled } from '@/lib/flags'
import { detailView, slotRows, weekNote } from '@/lib/explore/v3-detail'
import { loadExperienceSlots, loadExploreRuntime } from '@/lib/explore/seed-repository'
import { parseSearch } from '@/lib/explore/v3-search'
import PageTabs from '@/app/explore/v3/PageTabs'
import ExperienceDetailBody from '@/app/explore/v3/ExperienceDetailBody'
import LegacyExperienceDetail from './LegacyExperienceDetail'
import '@/app/explore/v3/explore-v3.css'
import '../../../v3/provider-v3.css'

export const dynamic = 'force-dynamic'
type Params = Record<string, string | string[] | undefined>
const LONG = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']
const longDate = (date: string) => `${LONG[new Date(`${date}T00:00:00Z`).getUTCDay()]}, ${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`
const DEFAULT_GUESTS = 10

export default async function ProviderExperienceDetail({ params, searchParams }: { params: { providerId: string; experienceId: string }; searchParams: Params }) {
  const session = await currentServerSession()
  const owner = session.authenticated && session.role === 'Local_Provider' && session.providerId === params.providerId
  const seed = owner ? await loadExploreRuntime() : null
  const slotData = seed ? await loadExperienceSlots() : []
  const query = parseSearch(searchParams)
  // An agency-shaped viewer shows the group price; nothing is looked up for the placeholder id.
  const viewer = { kind: 'agency', agencyId: '__provider-owner__' } as const
  const first = seed ? detailView(seed, params.experienceId, viewer, { date: '', guests: null }, slotData, paymentsEnabled()) : null
  if (!seed || !first || first.providerId !== params.providerId) return <LegacyExperienceDetail params={params} />

  const guests = query.guests ?? Math.min(DEFAULT_GUESTS, first.maxGuests)
  // Day shown: the chosen one, else the nearest day from tomorrow that still has a free slot.
  let date = query.date
  if (!date) {
    for (let step = 1; step <= 30 && !date; step++) {
      const day = hanoiDate(Date.now() + step * 86_400_000)
      if (slotRows(seed, slotData, first.id, day, guests).length) date = day
    }
  }
  const view = detailView(seed, params.experienceId, viewer, { date, guests }, slotData, paymentsEnabled()) ?? first
  const slots = date ? slotRows(seed, slotData, view.id, date, guests, Date.now()) : []
  const week = date ? weekNote(seed, view.providerId, date) : ''
  const id = params.providerId
  const base = `/provider/${id}/experiences`

  return <div className="v3p pv3-root">
    <div className="hab-band"><nav aria-label="Đường dẫn" className="v3-crumbs"><Link href={`/provider/${id}/dashboard`}>Tổng quan</Link><span aria-hidden="true">›</span><Link href={base}>Trải nghiệm của xưởng</Link><span aria-hidden="true">›</span><span aria-current="page">{view.name}</span></nav></div>
    <PageTabs items={[{ href: '#tong-quan', label: 'Tổng quan' }, { href: '#lich', label: 'Giá & lịch trống' }, { href: '#bao-gom', label: 'Bao gồm & tiện ích' }, { href: '#chinh-sach', label: 'Chính sách' }, ...(view.info.length > 0 ? [{ href: '#thong-tin', label: 'Thông tin & liên hệ' }] : []), ...(view.faq.length > 0 ? [{ href: '#hoi-dap', label: 'Câu hỏi thường gặp' }] : [])]} />

    <ExperienceDetailBody view={view} mode="preview" query={{ date, guests }} slots={slots} week={week} dateLong={date ? longDate(date) : ''} controls={<>
      <span className="pv3-pill-on" role="status">Đang hiển thị công khai</span>
      <Link className="pv3-iconbtn pv3-iconbtn--ring" href={`${base}/${view.id}/edit`} aria-label="Sửa trải nghiệm" title="Sửa trải nghiệm"><PencilLine aria-hidden="true" /></Link>
    </>} />
  </div>
}
