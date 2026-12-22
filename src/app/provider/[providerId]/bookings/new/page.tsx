import Link from 'next/link'
import { currentServerSession } from '@/lib/auth/server-session'
import { demoRepository } from '@/lib/db/application-store'
import { canOpenCreateBooking } from '@/lib/booking/create-booking'
import { activeAgencyById } from '@/lib/booking/agency-search'
import { loadProviderFormData } from '@/lib/booking/create-form-data'
import { parseBookingRequest } from '@/lib/booking/request-card'
import { hanoiTimestamp } from '@/lib/booking/clock'
import CreateBookingForm, { type ExperienceOption, type SlotOption } from './CreateBookingForm'
import './create-v3.css'

export const dynamic = 'force-dynamic'

// Screen 35 (BKG134) Tạo đặt chỗ (F-SCHED-03), mockup 19/11. Xưởng H8 (08/12): every Approved Tour Agency can be chosen; the box searches them
// on the server (/api/bkg/agencies), so the page only resolves the company it was opened for (?agency_id= or the chat of the request card).
// Every read is keyed by this Provider (Xưởng B): no whole-table repository read.
export default async function CreateBookingPage({ params, searchParams }: { params: { providerId: string }; searchParams: { agency_id?: string; request?: string; chat?: string } }) {
  const session = (await currentServerSession())
  if (!(await canOpenCreateBooking(session, params.providerId))) {
    return <main className="v3b-wrap"><h1 className="v3b-h1">Tạo đặt chỗ</h1><p>Chỉ xưởng sở hữu hồ sơ này mới tạo được đặt chỗ.</p><Link href="/login" className="v3b-btn v3b-btn--p">Đăng nhập</Link></main>
  }
  const now = new Date()
  const data = await loadProviderFormData(params.providerId, now)
  const experiences: ExperienceOption[] = data.experiences.map(({ slots: _slots, ...row }) => row)
  const slots: SlotOption[] = data.experiences.flatMap(row => row.slots.map(slot => ({ experience_id: row.experience_id, start: slot.start, end: slot.end, label: slot.label, weekdays: slot.weekdays })))
  // From a request card of the chat: prefill experience, date, time and guests (the note is copied by the server).
  const repository = demoRepository()
  const message = searchParams.request ? await repository.where('chat_messages', { message_id: searchParams.request, message_kind: 'Quote Request' }) : []
  const card = message[0] ? parseBookingRequest(message[0].text) : null
  let requestChat = message[0] && card ? (await repository.where('chat_sessions', { chat_session_id: message[0].chat_session_id }))[0] : undefined
  if (requestChat && requestChat.provider_id !== params.providerId) requestChat = undefined
  // H19 C: a request that already has a booking cannot be used again (the server refuses it too).
  const made = requestChat && card ? (await repository.where('bookings', { source_request_message_id: searchParams.request! }))[0] : undefined
  // H19 A3: "Tạo đặt chỗ" in the chat header (?chat=): the company of that chat, and its experience when it has one (Q6).
  let headerChat = !requestChat && searchParams.chat ? (await repository.where('chat_sessions', { chat_session_id: searchParams.chat }))[0] : undefined
  if (headerChat && headerChat.provider_id !== params.providerId) headerChat = undefined
  const chatExperience = headerChat && experiences.some(row => row.experience_id === headerChat!.experience_id) ? headerChat.experience_id : ''
  const initialAgency = await activeAgencyById(requestChat?.agency_id || headerChat?.agency_id || searchParams.agency_id || '')
  const fromRequest = !!(card && requestChat)
  const locked = fromRequest ? { agency: true, experience: true } : headerChat ? { agency: true, experience: !!chatExperience } : undefined
  const initial = card && requestChat ? { experienceId: card.experience_id, date: card.date, time: card.slot_start, guests: String(card.group_size) }
    : chatExperience ? { experienceId: chatExperience } : undefined
  return <main className="v3b-wrap">
    <Link href={`/provider/${params.providerId}/bookings`} className="v3b-back">‹ Lịch sử đặt chỗ</Link>
    <h1 className="v3b-h1">Tạo đặt chỗ</h1>
    {made
      ? <p className="v3b-card">Đã tạo đặt chỗ từ yêu cầu này. <Link href={`/provider/${params.providerId}/bookings/${made.booking_id}`}>Xem đặt chỗ</Link></p>
      : <CreateBookingForm providerId={params.providerId} experiences={experiences} initialAgency={initialAgency ?? undefined} slots={slots} requestMessageId={fromRequest ? searchParams.request : undefined}
        sourceChatId={(requestChat ?? headerChat)?.chat_session_id}
        availability={{ hours: data.hours, bookings: data.bookings, nowIso: hanoiTimestamp(now.getTime()) }}
        initial={initial} locked={locked} requestNote={fromRequest ? card!.note : undefined} />}
  </main>
}
