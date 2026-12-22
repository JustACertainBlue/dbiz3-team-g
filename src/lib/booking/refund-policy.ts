export type RefundStatus = 'none' | 'pending' | 'sent' | 'received'

export interface AgreedCancellationRule {
  beforeHours: number
  refundPercent: number
}

export interface AgreedCancellationPolicy {
  rules: AgreedCancellationRule[]
  notes: string
}

export type CancellationRefundEvaluation =
  | {
      ok: true
      paidAmount: number
      refundPercent: number
      refundAmount: number
      nonRefundableAmount: number
      refundStatus: RefundStatus
      beforeDeadline: boolean
      deadlineAt: string | null
      /** Percentage promised by the rule that `deadlineAt` belongs to (also after it was missed). */
      deadlinePercent?: number
      /** The Agency reported this payment but the workshop never confirmed it (On hold): the refund is a request. */
      paymentUnconfirmed: boolean
    }
  | {
      ok: false
      message: string
    }

const HOUR_MS = 3_600_000
const round2 = (value: number) => Math.round(value * 100) / 100

/**
 * Parses the agreed cancellation policy from bookings.conditions_snapshot.
 * Supports both legacy `{ before_hours, refund_percent }` and `{ rules: [{ threshold_hours, fee_percentage }] }`.
 * Never invents a default percentage or deadline when the snapshot is missing or malformed.
 */
export function parseAgreedCancellationPolicy(conditionsSnapshot: string | undefined | null): AgreedCancellationPolicy | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(conditionsSnapshot ?? '')
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const policy = (parsed as Record<string, unknown>).cancellation_policy
  if (!policy || typeof policy !== 'object' || Array.isArray(policy)) return null
  const raw = policy as Record<string, unknown>

  const rules: AgreedCancellationRule[] = []
  if (Array.isArray(raw.rules)) {
    for (const item of raw.rules) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue
      const row = item as Record<string, unknown>
      const hours = Number(row.threshold_hours)
      const fee = Number(row.fee_percentage)
      if (Number.isFinite(hours) && hours >= 0 && Number.isFinite(fee) && fee >= 0 && fee <= 100) {
        rules.push({ beforeHours: hours, refundPercent: round2(100 - fee) })
      }
    }
  }

  if (raw.before_hours !== undefined && raw.refund_percent !== undefined) {
    const hours = Number(raw.before_hours)
    const refund = Number(raw.refund_percent)
    if (Number.isFinite(hours) && hours >= 0 && Number.isFinite(refund) && refund >= 0 && refund <= 100) {
      rules.push({ beforeHours: hours, refundPercent: round2(refund) })
    }
  }

  if (rules.length === 0) return null
  // Highest threshold_hours first so multi-tier policies match the strictest applicable window first.
  rules.sort((a, b) => b.beforeHours - a.beforeHours)
  return { rules, notes: typeof raw.notes === 'string' ? raw.notes : '' }
}

/**
 * Authoritative actual paid booking amount.
 * Only a Booked booking has confirmed payment; On hold bookings have 0 confirmed payment.
 */
export function actualPaidBookingAmount(booking: { status?: string; agreed_price_total?: string }): number {
  if (booking.status !== 'Booked') return 0
  const total = Number(booking.agreed_price_total)
  return Number.isFinite(total) && total > 0 ? Math.round(total) : 0
}

/** The payment the Tour Agency reported ("Hoàn tất thanh toán") on a Booking the workshop has not confirmed yet; 0 when none. */
export function reportedPaymentAmount(booking: { status?: string; agreed_price_total?: string; paid_reported_at?: string }): number {
  if (booking.status !== 'On hold' || !booking.paid_reported_at) return 0
  return actualPaidBookingAmount({ status: 'Booked', agreed_price_total: booking.agreed_price_total })
}

/** True when the workshop confirmed the money at some point: On hold → Booked is in the status history. */
export const paymentWasConfirmed = (history: readonly { to_status?: string }[]) => history.some(row => row.to_status === 'Booked')

/**
 * Evaluates cancellation refund eligibility and amount on the server from the booking's confirmed payment
 * and immutable conditions_snapshot. Never defaults to 80% or 24 hours.
 */
export function evaluateCancellationRefund(input: {
  booking: { status?: string; agreed_price_total?: string; conditions_snapshot?: string; start_at?: string; paid_reported_at?: string }
  actor: 'provider' | 'agency'
  now: Date
}): CancellationRefundEvaluation {
  const { booking, actor, now } = input
  // jade, 22/12: a payment the Agency reported counts when the Agency itself cancels before the workshop confirmed it.
  const reported = actor === 'agency' ? reportedPaymentAmount(booking) : 0
  const paymentUnconfirmed = reported > 0
  const paidAmount = reported || actualPaidBookingAmount(booking)

  if (paidAmount <= 0) {
    return {
      ok: true,
      paidAmount: 0,
      refundPercent: 0,
      refundAmount: 0,
      nonRefundableAmount: 0,
      refundStatus: 'none',
      beforeDeadline: true,
      deadlineAt: null,
      paymentUnconfirmed: false,
    }
  }

  if (actor === 'provider') {
    return {
      ok: true,
      paidAmount,
      refundPercent: 100,
      refundAmount: paidAmount,
      nonRefundableAmount: 0,
      refundStatus: 'pending',
      beforeDeadline: true,
      deadlineAt: null,
      paymentUnconfirmed: false,
    }
  }

  const startMs = Date.parse(booking.start_at ?? '')
  if (!Number.isFinite(startMs)) {
    return { ok: false, message: 'Đặt chỗ chưa có thời gian bắt đầu hợp lệ để tính thời hạn hoàn tiền.' }
  }

  const policy = parseAgreedCancellationPolicy(booking.conditions_snapshot)
  if (!policy) {
    return { ok: false, message: 'Đặt chỗ chưa có thỏa thuận tỷ lệ hoàn tiền và thời hạn hủy hợp lệ.' }
  }

  const nowMs = now.getTime()
  const matched = policy.rules.find(rule => nowMs < startMs - rule.beforeHours * HOUR_MS)
  const primaryDeadlineMs = startMs - policy.rules[policy.rules.length - 1].beforeHours * HOUR_MS
  const deadlinePercent = (matched ?? policy.rules[policy.rules.length - 1]).refundPercent
  const deadlineAt = new Date(matched ? startMs - matched.beforeHours * HOUR_MS : primaryDeadlineMs).toISOString()

  if (!matched) {
    return {
      ok: true,
      paidAmount,
      refundPercent: 0,
      refundAmount: 0,
      nonRefundableAmount: paidAmount,
      refundStatus: 'none',
      beforeDeadline: false,
      deadlineAt,
      deadlinePercent,
      paymentUnconfirmed,
    }
  }

  const refundAmount = Math.min(paidAmount, Math.max(0, Math.round((paidAmount * matched.refundPercent) / 100)))
  const nonRefundableAmount = Math.max(0, paidAmount - refundAmount)
  return {
    ok: true,
    paidAmount,
    refundPercent: matched.refundPercent,
    refundAmount,
    nonRefundableAmount,
    refundStatus: refundAmount > 0 ? 'pending' : 'none',
    beforeDeadline: true,
    deadlineAt,
    deadlinePercent,
    paymentUnconfirmed,
  }
}

export function formatAgreedPolicySummary(conditionsSnapshot: string | undefined | null): string {
  const policy = parseAgreedCancellationPolicy(conditionsSnapshot)
  if (!policy) return ''
  return policy.rules
    .map(rule => `Báo trước ${rule.beforeHours} giờ, hoàn ${rule.refundPercent}%`)
    .join('; ')
}
