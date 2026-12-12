import { toSessionContext, type SessionLike } from '../auth/session'
import { demoRepository } from '../db/application-store'
import { EMPTY } from '../db/scope'
import { hanoiTimestamp, systemClock, type Clock } from './clock'
import { BookingError, invalid } from './create-booking'
import { expireDueHoldsLocked } from './expire-holds'
import { withBookingLocks } from './write-lock'
import { bookingEventOperations } from './booking-events'

// Screen 06 "Hoàn tất đặt chỗ" (UI v3, Part B step 3): the Tour Agency saves who is booking and reports the payment.
// H6b: the report is the column bookings.paid_reported_at (first press only), no chat message. No payment gateway
// exists, so the status does not change; the Provider presses "Đã nhận tiền" (On hold → Booked).
const PHONE = /^[0-9+().\s-]{6,32}$/

export interface BookerInfo { contact_name: string; contact_phone: string; note?: string }

export async function confirmBookerInfo(session: SessionLike, bookingId: string, input: Record<string, unknown>, options: { now?: Clock } = {}): Promise<void> {
  const actor = await toSessionContext(session)
  if (!actor.authenticated || actor.role !== 'Tour_Agency' || !actor.agencyId) throw new BookingError('FORBIDDEN', 'Only the Tour Agency of this Booking can save booker information')
  const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
  const name = text(input.contact_name), phone = text(input.contact_phone), note = text(input.note)
  if (!name) invalid('contact_name is required')
  if ([...name].length > 120) invalid('contact_name is longer than 120 characters')
  if (!PHONE.test(phone)) invalid('contact_phone is not a valid phone number')
  if ([...note].length > 1000) invalid('note is longer than 1000 characters')
  const now = (options.now ?? systemClock)()
  const repository = demoRepository()
  await withBookingLocks({ bookingId, dueAt: now }, async () => {
    const found = (await repository.where('bookings', { booking_id: bookingId }))[0]
    if (!found) throw new BookingError('NOT_FOUND', 'Booking not found')
    if (found.agency_id !== actor.agencyId) throw new BookingError('FORBIDDEN', 'Only the Tour Agency of this Booking can save booker information')
    await expireDueHoldsLocked(now, found.provider_id)
    const booking = (await repository.where('bookings', { booking_id: bookingId }))[0]!
    if (booking.status !== 'On hold') throw new BookingError(booking.status === 'Cancelled' || booking.status === 'Completed' ? 'BOOKING_TERMINAL' : 'INVALID_TRANSITION', `Booker information is saved while the Booking is On hold, not ${booking.status}`)
    const at = hanoiTimestamp(now.getTime())
    const changes = { contact_name: name, contact_phone: phone, note, updated_at: at }
    // The report time is written only while it is still empty (conditional update, under the booking lock):
    // a repeat press still saves the info but keeps the first time.
    // H19 B: the first report also writes "Công ty đã báo hoàn tất thanh toán" (one message: a repeat finds paid_reported_at set,
    // and the message id of (booking, paid) is fixed, so even two presses at once write it once).
    await repository.applyBatch([
      { table: 'bookings', where: { booking_id: bookingId, status: 'On hold' }, changes },
      ...(booking.paid_reported_at ? [] : [
        { table: 'bookings', where: { booking_id: bookingId, status: 'On hold', paid_reported_at: EMPTY }, changes: { paid_reported_at: at } },
        ...(await bookingEventOperations({ booking: { ...booking, ...changes, paid_reported_at: at }, event: 'paid', actorUserId: actor.userId ?? '', at })),
      ]),
    ])
  })
}
