// The one place the hold length is defined (BKG BR-004, UI v3 integration 21/11): booking creation, the expiry scanner
// (lib/booking/expire-holds.ts), the explore texts and the workshop form (screen 32, read-only) all import it. Pure, so client code may too.
export const HOLD_HOURS = 72
/** Older name used by the workshop form and its test. */
export const PROVIDER_HOLD_HOURS = HOLD_HOURS

// H27 (spec-BKG BR-004, AC-BKG-HOLD-SHORT, AC-BKG-HOLD-MOVE since #406): the hold never runs past 24 h before the slot,
// as Booking.com / GetYourGuide close payment before the day:  hold = min(created + 72 h, start − 24 h).
export const HOLD_CUTOFF_HOURS = 24
const HOUR = 3_600_000
export const TOO_CLOSE_TO_HOLD = `Ca này bắt đầu trong vòng ${HOLD_CUTOFF_HOURS} giờ nên không thể giữ chỗ chờ thanh toán. Hãy nhắn công ty lữ hành để thống nhất.`
export const MOVE_TOO_CLOSE_TO_HOLD = `Ca mới bắt đầu trong vòng ${HOLD_CUTOFF_HOURS} giờ nên không thể giữ chỗ chờ thanh toán. Hãy chọn ca khác hoặc nhắn công ty lữ hành để thống nhất.`

/** The last moment a hold may run for a slot starting at `startMs`. */
export const holdCutoff = (startMs: number) => startMs - HOLD_CUTOFF_HOURS * HOUR

/** Hold end of a booking created at `createdMs` for a slot at `startMs`; null when the slot starts within 24 h (no hold possible). */
export function holdEndsAt(createdMs: number, startMs: number): number | null {
  const cutoff = holdCutoff(startMs)
  if (cutoff <= createdMs) return null
  return Math.min(createdMs + HOLD_HOURS * HOUR, cutoff)
}

/** Hold after the workshop moves the booking to `newStartMs`: never longer than now; null when the new slot starts within 24 h. */
export function holdAfterMove(currentHoldMs: number, newStartMs: number, nowMs: number): number | null {
  const cutoff = holdCutoff(newStartMs)
  if (cutoff <= nowMs) return null
  return Math.min(currentHoldMs, cutoff)
}

// H28 (derived from BR-004 / FR-003, not stated by the spec for requests): a request for a slot the workshop could not hold is
// refused, so the Tour Agency cannot send one for a slot starting within 24 h or already started.
export const REQUEST_TOO_CLOSE = `Ca này bắt đầu trong vòng ${HOLD_CUTOFF_HOURS} giờ nên không gửi được yêu cầu. Hãy nhắn xưởng để trao đổi.`

/** 'started' when the slot has begun, 'soon' when it starts within 24 h (no hold possible), else 'open'. */
export function slotTiming(nowMs: number, startMs: number): 'started' | 'soon' | 'open' {
  if (startMs <= nowMs) return 'started'
  return holdEndsAt(nowMs, startMs) === null ? 'soon' : 'open'
}
