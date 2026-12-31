import { randomUUID } from 'node:crypto'
import type { SessionLike } from '../auth/session'
import { demoRepository } from '../db/application-store'
import { loadBookingForActor } from './booking-access'
import { hanoiTimestamp, systemClock, type Clock } from './clock'
import { BookingError, invalid } from './create-booking'
import { expireDueHoldsLocked } from './expire-holds'
import { assertTransition } from './transitions'
import { bookingEventMessageId, bookingEventOperations } from './booking-events'
import { evaluateCancellationRefund, type RefundStatus } from './refund-policy'
import { withBookingLocks } from './write-lock'

// F-SCHED-05 Booking status transitions (spec-BKG US-5, FR-005).
// Edges and roles live in ./transitions. On hold → Booked only while now < hold_expires_at (#45),
// or at any later time when the Tour Agency reported the payment (such a hold never expires).
// Completed is reached only through F-SCHED-06 (AC-BKG-COMPLETE).

export interface StatusHistoryEntry {
  from_status: string
  to_status: string
  changed_by: string
  changed_at: string
  reason: string
}

export interface ChangeStatusResult {
  booking_status: string
  status_history_entry: StatusHistoryEntry
  schedules_synced: boolean
  agency_notification_message_id: string
  refund_status?: RefundStatus
  refund_percentage?: number
  refund_amount?: number
}

export async function changeBookingStatus(
  session: SessionLike,
  bookingId: string,
  input: Record<string, unknown>,
  options: { now?: Clock } = {},
): Promise<ChangeStatusResult> {
  const target = input.target_status
  if (target !== 'Booked' && target !== 'Cancelled') invalid('target_status must be Booked or Cancelled')
  const reason = typeof input.cancellation_reason === 'string' ? input.cancellation_reason.trim() : ''
  if (target === 'Cancelled' && !reason) invalid('cancellation_reason is required to cancel') // #10
  const now = (options.now ?? systemClock)().getTime()
  const repository = demoRepository()

  return (await withBookingLocks({ bookingId, dueAt: new Date(now) }, async () => {
    // BR-001 first: only the owning Provider or Agency may open the Booking; a denied request writes nothing.
    // Then expiry, so a confirm at or after hold_expires_at (no payment report) finds the Booking already Cancelled (#45, #50), and a fresh read.
    const first = (await loadBookingForActor(session, bookingId))
    ;(await expireDueHoldsLocked(new Date(now), first.booking.provider_id))
    const { booking, view } = (await loadBookingForActor(session, bookingId))
    // One guard for edges and roles (BR-011, UI v3 decisions #1, #5): the Agency may only cancel an On hold Booking.
    assertTransition({ actor: view, from: booking.status, to: target, reason })

    const refundEval = target === 'Cancelled'
      ? evaluateCancellationRefund({ booking, actor: view, now: new Date(now) })
      : null
    if (refundEval && !refundEval.ok) {
      throw new BookingError('VALIDATION_ERROR', refundEval.message)
    }

    const at = hanoiTimestamp(now)
    const entry: StatusHistoryEntry = {
      from_status: booking.status, to_status: target, changed_by: session.userId ?? '', changed_at: at,
      reason: target === 'Cancelled' ? reason : '',
    }
    const bookingChanges: Record<string, string> = { status: target, updated_at: at }
    if (refundEval && refundEval.ok) {
      bookingChanges.refund_status = refundEval.refundStatus
      bookingChanges.refund_percentage = String(refundEval.refundPercent)
      bookingChanges.refund_amount = refundEval.refundAmount.toFixed(2)
    }
    // H19 B: the side that acted ("Bạn đã xác nhận nhận tiền…", "… đã huỷ đặt chỗ" + reason) in the same persist.
    const event = target === 'Booked' ? 'booked' : view === 'agency' ? 'cancelled_agency' : 'cancelled_provider'
    const eventOperations = await bookingEventOperations({
      booking: { ...booking, ...bookingChanges },
      event,
      actorUserId: session.userId ?? '',
      at,
      reason: entry.reason,
      ...(refundEval && refundEval.ok ? {
        paidAmount: refundEval.paidAmount,
        refundPercent: refundEval.refundPercent,
        refundAmount: refundEval.refundAmount,
        beforeDeadline: refundEval.beforeDeadline,
        paymentUnconfirmed: refundEval.paymentUnconfirmed,
      } : {}),
    })
    // BR-019, #44: status, history and message in one persist.
    ;(await repository.applyBatch([
      { table: 'bookings', where: { booking_id: booking.booking_id, status: booking.status }, changes: bookingChanges },
      { table: 'booking_status_history', row: { history_id: randomUUID(), booking_id: booking.booking_id, ...entry } },
      ...eventOperations,
    ]))
    return {
      booking_status: target,
      status_history_entry: entry,
      schedules_synced: true,
      agency_notification_message_id: bookingEventMessageId(booking.booking_id, event),
      ...(refundEval && refundEval.ok ? {
        refund_status: refundEval.refundStatus,
        refund_percentage: refundEval.refundPercent,
        refund_amount: refundEval.refundAmount,
      } : {}),
    }
  }))
}
