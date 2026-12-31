import Link from 'next/link'
import { redirect } from 'next/navigation'
import { loadProviderBooking } from '../load-provider-booking'
import { demoRepository } from '@/lib/db/application-store'
import EditBookingForm from './EditBookingForm'
import { parseSlots } from '@/lib/explore/vocabulary'
import { bookingTerms } from '@/lib/booking/booking-terms'
import { editBlockedRedirect } from '@/lib/booking/edit-form-logic'
import { statusText, statusTone } from '@/lib/booking/provider-detail-view'
import '../provider-booking-h9.css'

export const dynamic = 'force-dynamic'

// Screen BKG144 Sửa đặt chỗ (F-SCHED-04), design 07-sua-dat-cho (09/12). Only "Chờ thanh toán" (On hold) is editable: any other status goes back to the detail page.
// Egress: every read is keyed by this booking or its experience; no whole table.
export default async function EditBookingPage({ params }: { params: { providerId: string; bookingId: string } }) {
  const detail = await loadProviderBooking(params.providerId, params.bookingId)
  if (!detail) {
    return <main className="h9"><h1>Sửa đặt chỗ</h1><p>Chỉ xưởng sở hữu đặt chỗ này mới sửa được.</p><Link href="/login">Đăng nhập</Link></main>
  }
  const back = `/provider/${params.providerId}/bookings/${params.bookingId}`
  const blocked = editBlockedRedirect(detail.status, back)
  if (blocked) redirect(blocked)
  const repository = demoRepository()
  const booking = (await repository.where('bookings', { booking_id: params.bookingId }))[0]
  const experienceId = booking?.experience_id ?? ''
  let slotRows: Awaited<ReturnType<typeof repository.where>> = []
  try { slotRows = experienceId ? await repository.where('experience_slots', { experience_id: experienceId }) : [] } catch { slotRows = [] }
  const experience = experienceId ? (await repository.where('experiences', { experience_id: experienceId }))[0] : undefined
  const maxGuests = Number(experience?.max_participants) || null
  const ruleRows = experienceId ? await repository.where('experience_discount_rules', { experience_id: experienceId }) : []
  // H17: the Booking's own list price and Group Discount rules (conditions_snapshot), the Experience only for a missing key.
  const terms = booking && experience ? bookingTerms({ experience_id: experienceId, conditions_snapshot: booking.conditions_snapshot }, experience, ruleRows) : undefined
  const pricing = terms ? { listPrice: terms.perGuest, rules: terms.rules } : undefined
  const slots = parseSlots(slotRows).map(slot => ({ start: slot.start, end: slot.end, label: slot.label }))
  const company = detail.agency_contact?.company_name ?? ''
  return <main className="h12">
    <Link href={back} className="h9-back">‹ Chi tiết đặt chỗ</Link>
    <div className="h9-head__title">
      <h1>Sửa đặt chỗ</h1>
      <span className={`h9-badge h9-badge--${statusTone(detail.status)}`}>{statusText(detail.status, detail.payment_reported)}</span>
    </div>
    <p className="h12-sub">{[company, detail.experience_name].filter(Boolean).join(' · ')}</p>
    <EditBookingForm detail={detail} backHref={back} slots={slots} maxGuests={maxGuests} pricing={pricing} agreedConditions={booking?.agreed_conditions ?? ''} />
  </main>
}
