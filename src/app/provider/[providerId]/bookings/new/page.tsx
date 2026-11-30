import Link from 'next/link'
import { currentServerSession } from '@/lib/auth/server-session'
import { demoRepository } from '@/lib/db/application-store'
import { canOpenCreateBooking } from '@/lib/booking/create-booking'
import { chattedAgencies } from '@/lib/booking/chatted-agencies'
import { loadProviderFormData } from '@/lib/booking/create-form-data'
import { parseBookingRequest } from '@/lib/booking/request-card'
import { hanoiTimestamp } from '@/lib/booking/clock'
import CreateBookingForm, { type ExperienceOption, type SlotOption } from './CreateBookingForm'
import './create-v3.css'

export const dynamic = 'force-dynamic'

// Screen 35 (BKG134) Tạo đặt chỗ (F-SCHED-03), mockup 19/11. Only Tour Agencies that already chatted with the Provider
// are offered (UI v3 decision #1). The default values come from the chat request card when `?yeu_cau=` is not used: none.
// Every read is keyed by this Provider (Xưởng B): no whole-table repository read.
export default async function CreateBookingPage({ params, searchParams }: { params: { providerId: string }; searchParams: { agency_id?: string; request?: string } }) {
  const session = (await currentServerSession())
  if (!(await canOpenCreateBooking(session, params.providerId))) {
    return <main className="v3b-wrap"><h1 className="v3b-h1">Tạo đặt chỗ</h1><p>Chỉ xưởng sở hữu hồ sơ này mới tạo được đặt chỗ.</p><Link href="/login" className="v3b-btn v3b-btn--p">Đăng nhập</Link></main>
  }
  const now = new Date()
  const data = await loadProviderFormData(params.providerId, now)
  const experiences: ExperienceOption[] = data.experiences.map(({ slots: _slots, ...row }) => row)
  const slots: SlotOption[] = data.experiences.flatMap(row => row.slots.map(slot => ({ experience_id: row.experience_id, start: slot.start, end: slot.end, label: slot.label, weekdays: slot.weekdays })))
  // From a request card of the chat: prefill experience, date, time and guests (the note is copied by the server).
  const message = searchParams.request ? await demoRepository().where('chat_messages', { message_id: searchParams.request, message_kind: 'Quote Request' }) : []
  const card = message[0] ? parseBookingRequest(message[0].text) : null
  const agencies = await chattedAgencies(params.providerId)
  return <main className="v3b-wrap">
    <Link href={`/provider/${params.providerId}/bookings`} className="v3b-back">‹ Lịch sử đặt chỗ</Link>
    <h1 className="v3b-h1">Tạo đặt chỗ</h1>
    <CreateBookingForm providerId={params.providerId} experiences={experiences} agencies={agencies} slots={slots} initialAgencyId={searchParams.agency_id} requestMessageId={card ? searchParams.request : undefined}
      availability={{ hours: data.hours, bookings: data.bookings, nowIso: hanoiTimestamp(now.getTime()) }}
      initial={card ? { experienceId: card.experience_id, date: card.date, time: card.slot_start, guests: String(card.group_size) } : undefined} />
  </main>
}
