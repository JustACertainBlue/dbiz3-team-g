import { randomUUID } from 'node:crypto'
import type { SessionLike } from '../auth/session'
import { demoRepository } from '../db/application-store'
import { loadBookingForActor } from './booking-access'
import { bookingEventMessageId, bookingEventOperations } from './booking-events'
import { hanoiTimestamp, systemClock, type Clock } from './clock'
import { BookingError, invalid } from './create-booking'
import { paymentWasConfirmed, type RefundStatus } from './refund-policy'
import { withBookingLocks } from './write-lock'

export type RefundAction = 'mark_sent' | 'confirm_received' | 'mark_not_received'

export interface RefundActionResult {
  booking_id: string
  refund_status: RefundStatus
  refund_amount: number
  refund_percentage: number
  acted_at: string
  message_id: string
}

/**
 * Two-step manual refund lifecycle for a cancelled paid booking:
 * 1. Local Provider confirms refund sent (`pending` -> `sent`).
 * 2. Travel Agency confirms receipt (`sent` -> `received`).
 * Or, whichever side cancelled, when the Agency only reported the payment and the workshop never confirmed it, the workshop answers that no money
 * arrived (`pending` -> `none`, amount 0; the amount asked for stays in the audit log).
 * Uses `withBookingLocks` and compare-and-set on `refund_status` to prevent duplicate/concurrent transitions.
 */
export async function processBookingRefund(
  session: SessionLike,
  bookingId: string,
  action: unknown,
  options: { now?: Clock } = {},
): Promise<RefundActionResult> {
  if (action !== 'mark_sent' && action !== 'confirm_received' && action !== 'mark_not_received') {
    invalid('action must be mark_sent, confirm_received or mark_not_received')
  }
  const now = (options.now ?? systemClock)().getTime()
  const repository = demoRepository()

  return withBookingLocks({ bookingId, dueAt: new Date(now) }, async () => {
    const { booking, view } = await loadBookingForActor(session, bookingId)
    if (booking.status !== 'Cancelled') {
      throw new BookingError('INVALID_TRANSITION', 'Chỉ có thể xử lý hoàn tiền cho đặt chỗ đã hủy.')
    }

    const refundAmount = Number(booking.refund_amount ?? 0)
    const refundPercent = Number(booking.refund_percentage ?? 0)
    const currentStatus = (booking.refund_status || 'none') as RefundStatus

    if (action === 'mark_not_received' && view !== 'provider') {
      throw new BookingError('FORBIDDEN', 'Chỉ xưởng cung cấp mới có thể báo chưa nhận được tiền.')
    }
    if (!(refundAmount > 0) || currentStatus === 'none') {
      throw new BookingError('INVALID_TRANSITION', 'Đặt chỗ này không có khoản tiền cần hoàn lại.')
    }

    const at = hanoiTimestamp(now)
    const actorUserId = session.userId ?? ''

    if (action === 'mark_not_received') {
      if (currentStatus !== 'pending') {
        throw new BookingError('INVALID_TRANSITION', 'Khoản hoàn tiền này đã được xác nhận trước đó.')
      }
      if (paymentWasConfirmed(await repository.where('booking_status_history', { booking_id: booking.booking_id }))) {
        throw new BookingError('INVALID_TRANSITION', 'Xưởng đã xác nhận nhận tiền cho đặt chỗ này nên không thể báo chưa nhận được tiền.')
      }
      const changes: Record<string, string> = { refund_status: 'none', refund_percentage: '0', refund_amount: '0.00', updated_at: at }
      const eventOperations = await bookingEventOperations({
        booking: { ...booking, ...changes }, event: 'refund_not_received', actorUserId, at, paidAmount: Number(booking.agreed_price_total),
      })
      await repository.applyBatch([
        { table: 'bookings', where: { booking_id: booking.booking_id, status: 'Cancelled', refund_status: 'pending' }, changes },
        {
          table: 'audit_logs',
          row: {
            audit_id: randomUUID(),
            actor_user_id: actorUserId,
            action: 'booking.refund_not_received',
            target_type: 'booking',
            target_id: booking.booking_id,
            occurred_at: at,
            change_or_result: JSON.stringify({ refund_status: { before: currentStatus, after: 'none' }, refund_amount: { before: refundAmount, after: 0 }, refund_percentage: { before: refundPercent, after: 0 } }),
          },
        },
        ...eventOperations,
      ])
      return {
        booking_id: booking.booking_id, refund_status: 'none', refund_amount: 0, refund_percentage: 0, acted_at: at,
        message_id: bookingEventMessageId(booking.booking_id, 'refund_not_received'),
      }
    }

    if (action === 'mark_sent') {
      if (view !== 'provider') {
        throw new BookingError('FORBIDDEN', 'Chỉ xưởng cung cấp mới có thể xác nhận đã hoàn tiền.')
      }
      if (currentStatus !== 'pending') {
        throw new BookingError('INVALID_TRANSITION', 'Khoản hoàn tiền này đã được xác nhận trước đó.')
      }

      const changes: Record<string, string> = {
        refund_status: 'sent',
        refund_sent_at: at,
        refund_sent_by: actorUserId,
        updated_at: at,
      }
      const eventOperations = await bookingEventOperations({
        booking: { ...booking, ...changes },
        event: 'refund_sent',
        actorUserId,
        at,
        refundAmount,
        refundPercent,
      })
      await repository.applyBatch([
        { table: 'bookings', where: { booking_id: booking.booking_id, status: 'Cancelled', refund_status: 'pending' }, changes },
        {
          table: 'audit_logs',
          row: {
            audit_id: randomUUID(),
            actor_user_id: actorUserId,
            action: 'booking.refund_sent',
            target_type: 'booking',
            target_id: booking.booking_id,
            occurred_at: at,
            change_or_result: JSON.stringify({ refund_status: { before: currentStatus, after: 'sent' }, refund_amount: refundAmount, refund_percentage: refundPercent }),
          },
        },
        ...eventOperations,
      ])
      return {
        booking_id: booking.booking_id,
        refund_status: 'sent',
        refund_amount: refundAmount,
        refund_percentage: refundPercent,
        acted_at: at,
        message_id: bookingEventMessageId(booking.booking_id, 'refund_sent'),
      }
    }

    if (view !== 'agency') {
      throw new BookingError('FORBIDDEN', 'Chỉ công ty du lịch mới có thể xác nhận đã nhận tiền hoàn lại.')
    }
    if (currentStatus !== 'sent') {
      throw new BookingError(
        'INVALID_TRANSITION',
        currentStatus === 'pending'
          ? 'Xưởng chưa xác nhận đã hoàn tiền cho đặt chỗ này.'
          : 'Bạn đã xác nhận nhận tiền hoàn lại trước đó.',
      )
    }

    const changes: Record<string, string> = {
      refund_status: 'received',
      refund_received_at: at,
      refund_received_by: actorUserId,
      updated_at: at,
    }
    const eventOperations = await bookingEventOperations({
      booking: { ...booking, ...changes },
      event: 'refund_received',
      actorUserId,
      at,
      refundAmount,
      refundPercent,
    })
    await repository.applyBatch([
      { table: 'bookings', where: { booking_id: booking.booking_id, status: 'Cancelled', refund_status: 'sent' }, changes },
      {
        table: 'audit_logs',
        row: {
          audit_id: randomUUID(),
          actor_user_id: actorUserId,
          action: 'booking.refund_received',
          target_type: 'booking',
          target_id: booking.booking_id,
          occurred_at: at,
          change_or_result: JSON.stringify({ refund_status: { before: currentStatus, after: 'received' }, refund_amount: refundAmount, refund_percentage: refundPercent }),
        },
      },
      ...eventOperations,
    ])
    return {
      booking_id: booking.booking_id,
      refund_status: 'received',
      refund_amount: refundAmount,
      refund_percentage: refundPercent,
      acted_at: at,
      message_id: bookingEventMessageId(booking.booking_id, 'refund_received'),
    }
  })
}
