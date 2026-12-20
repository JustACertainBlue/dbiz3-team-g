import { randomUUID } from 'node:crypto'
import type { SessionLike } from '../auth/session'
import { demoRepository } from '../db/application-store'
import type { BatchOperation, DemoRow } from '../demo/types'
import { loadBookingForActor } from './booking-access'
import { toBookingDetail, type BookingDetail } from './booking-detail'
import { hanoiTimestamp, systemClock, type Clock } from './clock'
import { findConflict } from './conflicts'
import { parsePriceFields } from './agreed-price'
import { BookingError, invalid, isPositiveInteger, validateConditions } from './create-booking'
import { expireDueHoldsLocked } from './expire-holds'
import { fitsOperatingHours } from './operating-hours'
import { assertSlotAndCapacity } from './slot-rules'
import { bookingEventOperations, bookingEventMessageId, timeValue } from './booking-events'
import type { BookingEventChange } from './booking-event-card'
import { withBookingLocks } from './write-lock'
import { MOVE_TOO_CLOSE_TO_HOLD, holdAfterMove } from '../provider/hold-hours'

// F-SCHED-04 Update Booking details (spec-BKG US-5). Contract: specs/011-bkg-manage/contracts/manage-booking-api.md

const EDITABLE_FIELDS = ['start_at', 'duration', 'group_size', 'agreed_price', 'price_per_guest', 'discount_percent', 'booking_conditions', 'agreed_conditions'] // #48; the two price fields: Xưởng B #3; agreed_conditions: Xưởng H12

export interface UpdateBookingResult {
  updated_booking: BookingDetail // #57: F-SCHED-07 shape
  private_schedule_synced: boolean
  public_schedule_updated: boolean
  agency_notification_message_id: string | null
  audit_log_id: string | null
}

type Changes = Partial<Record<string, { before: unknown; after: unknown }>>

function sortedJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(sortedJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${sortedJson((value as Record<string, unknown>)[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function validateFields(input: Record<string, unknown>): void {
  const keys = Object.keys(input)
  if (keys.length === 0) invalid('at least one field must be provided')
  const unknown = keys.filter(key => !EDITABLE_FIELDS.includes(key))
  if (unknown.length) invalid(`fields not editable by F-SCHED-04: ${unknown.join(', ')}`) // BR-007, #48
  if ('start_at' in input && !(typeof input.start_at === 'string' && Number.isFinite(Date.parse(input.start_at)))) invalid('start_at must be a date-time')
  if ('duration' in input && !isPositiveInteger(input.duration)) invalid('duration must be an integer > 0')
  if ('group_size' in input && !isPositiveInteger(input.group_size)) invalid('group_size must be an integer > 0')
  if ('agreed_price' in input && !(typeof input.agreed_price === 'number' && Number.isFinite(input.agreed_price) && input.agreed_price > 0)) invalid('agreed_price must be > 0')
  if ('booking_conditions' in input) validateConditions(input.booking_conditions) // #42
  if ('agreed_conditions' in input && !(typeof input.agreed_conditions === 'string' && [...input.agreed_conditions.trim()].length <= 1000)) invalid('agreed_conditions must be text of at most 1000 characters')
}

export async function updateBooking(
  session: SessionLike,
  bookingId: string,
  input: Record<string, unknown>,
  // afterConflictCheck is a test-only seam (tests/unit/bkg-race-pause.test.ts).
  options: { now?: Clock; afterConflictCheck?: () => Promise<void> } = {},
): Promise<UpdateBookingResult> {
  validateFields(input)
  const now = (options.now ?? systemClock)().getTime()
  const repository = demoRepository()

  return (await withBookingLocks({ bookingId, dueAt: new Date(now) }, async () => {
    // BR-001 first: a denied request writes nothing, not even expiry. Then expiry (#50, analyze H1) and a fresh read.
    const access = (await loadBookingForActor(session, bookingId))
    if (access.view !== 'provider') throw new BookingError('FORBIDDEN', 'Only the Local Provider of this Booking can update it')
    ;(await expireDueHoldsLocked(new Date(now), access.booking.provider_id))
    const { booking } = (await loadBookingForActor(session, bookingId))
    if (booking.status === 'Completed' || booking.status === 'Cancelled') {
      throw new BookingError('BOOKING_TERMINAL', `A ${booking.status} Booking cannot be changed`) // BR-011
    }
    // Xưởng H12 (deviation on FR-007, hàng 48): only a Booking still waiting for payment (On hold) is editable; Booked is refused, also when the status changed while the form was open.
    if (booking.status !== 'On hold') throw new BookingError('INVALID_TRANSITION', 'Chỉ sửa được đặt chỗ đang chờ thanh toán')

    const start = 'start_at' in input ? Date.parse(input.start_at as string) : Date.parse(booking.start_at)
    const duration = 'duration' in input ? (input.duration as number) : Number(booking.duration_minutes)
    const groupSize = 'group_size' in input ? (input.group_size as number) : Number(booking.group_size)
    // Xưởng B #3: per guest × guests × (1 − %) is computed here from the effective group size; a client total never accompanies it.
    const computed = parsePriceFields(input, groupSize)
    if (computed && 'error' in computed) invalid(computed.error)
    const price = computed ? computed.total : 'agreed_price' in input ? (input.agreed_price as number) : Number(booking.agreed_price_total)
    // H17: the snapshot also holds the Booking's own price, discounts and address (booking-terms.ts); only the two condition
    // keys are compared and replaced here, every other key is written back unchanged.
    const storedSnapshot = JSON.parse(booking.conditions_snapshot) as Record<string, unknown>
    const currentConditions = { notice_period_hours: storedSnapshot.notice_period_hours, cancellation_policy: storedSnapshot.cancellation_policy } as { notice_period_hours: number; cancellation_policy: Record<string, unknown> }
    const conditions = 'booking_conditions' in input
      ? (() => {
          const value = validateConditions(input.booking_conditions)
          return { notice_period_hours: value.notice_period, cancellation_policy: value.cancellation_policy }
        })()
      : currentConditions

    const experience = (await repository.where('experiences', { experience_id: booking.experience_id }))[0]
    // #7, H17: only a changed group size is checked against max_participants; a Booking made before the workshop lowered the
    // maximum keeps its group and stays editable.
    if (experience && groupSize !== Number(booking.group_size) && groupSize > Number(experience.max_participants)) invalid('group_size exceeds max_participants')

    const changes: Changes = {}
    if (start !== Date.parse(booking.start_at)) changes.start_at = { before: booking.start_at, after: hanoiTimestamp(start) }
    if (duration !== Number(booking.duration_minutes)) changes.duration = { before: Number(booking.duration_minutes), after: duration }
    if (groupSize !== Number(booking.group_size)) changes.group_size = { before: Number(booking.group_size), after: groupSize }
    if (price !== Number(booking.agreed_price_total)) changes.agreed_price = { before: Number(booking.agreed_price_total), after: price }
    if (sortedJson(conditions) !== sortedJson(currentConditions)) changes.booking_conditions = { before: currentConditions, after: conditions }

    const currentNote = (booking.agreed_conditions ?? '').trim(), nextNote = 'agreed_conditions' in input ? (input.agreed_conditions as string).trim() : currentNote
    if (nextNote !== currentNote) changes.agreed_conditions = { before: currentNote, after: nextNote }

    const changedFields = Object.keys(changes)
    if (changedFields.length === 0) {
      // #52: nothing to write, no message, null ids.
      return { updated_booking: (await toBookingDetail(booking, 'provider', new Date(now))), private_schedule_synced: true, public_schedule_updated: false, agency_notification_message_id: null, audit_log_id: null }
    }

    const startAt = hanoiTimestamp(start)
    const endAt = hanoiTimestamp(start + duration * 60_000) // BR-020
    const timeChanged = 'start_at' in changes || 'duration' in changes
    // H27: a new start keeps the hold at most until 24 h before it (never longer); refused when that moment has passed.
    let holdExpiresAt = booking.hold_expires_at
    if ('start_at' in changes) {
      const moved = holdAfterMove(Date.parse(booking.hold_expires_at), start, now)
      if (moved === null) throw new BookingError('SLOT_UNAVAILABLE', MOVE_TOO_CLOSE_TO_HOLD)
      if (moved < Date.parse(booking.hold_expires_at)) holdExpiresAt = hanoiTimestamp(moved)
    }
    const holdCut = holdExpiresAt !== booking.hold_expires_at
    if (timeChanged) {
      // #47: the whole new interval must fit the hours and not overlap another Booking, excluding itself.
      const hours = (await repository.where('provider_operating_hours', { provider_id: booking.provider_id }))
        .map(row => ({ weekday: row.weekday, local_start: row.local_start, local_end: row.local_end }))
      if (!fitsOperatingHours(hours, startAt, endAt)) throw new BookingError('SLOT_UNAVAILABLE', 'Slot Unavailable: outside the Provider operating hours')
      if (findConflict((await repository.where('bookings', { provider_id: booking.provider_id })), booking.provider_id, startAt, endAt, booking.booking_id)) {
        throw new BookingError('SLOT_UNAVAILABLE', 'Slot Unavailable: the time overlaps another Booking')
      }
      if (options.afterConflictCheck) await options.afterConflictCheck()
    }
    // Same slot + capacity rule as create. The slot rule applies only when the start moved; capacity when time or group changed.
    if (experience && (timeChanged || 'group_size' in changes)) {
      await assertSlotAndCapacity(repository, { experience, startAt, endAt, groupSize, excludeBookingId: booking.booking_id, checkSlot: 'start_at' in changes })
    }

    const at = hanoiTimestamp(now)
    const bookingChanges: Partial<DemoRow> = {
      start_at: startAt,
      duration_minutes: String(duration),
      end_at: endAt,
      group_size: String(groupSize),
      agreed_price_total: price.toFixed(2),
      conditions_snapshot: JSON.stringify({ ...storedSnapshot, ...conditions }),
      ...('agreed_conditions' in changes ? { agreed_conditions: nextNote } : {}),
      updated_at: at, // hold_expires_at is never extended (#6); H27 only shortens it when the start moves earlier
      ...(holdCut ? { hold_expires_at: holdExpiresAt } : {}),
    }
    const updated: DemoRow = { ...booking, ...bookingChanges } as DemoRow
    const auditId = randomUUID()
    const operations: BatchOperation[] = [
      { table: 'bookings', where: { booking_id: booking.booking_id }, changes: bookingChanges },
      {
        table: 'audit_logs',
        row: {
          audit_id: auditId, actor_user_id: session.userId ?? '', action: 'booking.update', target_type: 'booking',
          target_id: booking.booking_id, occurred_at: at, change_or_result: JSON.stringify(holdCut ? { ...changes, hold_expires_at: { before: booking.hold_expires_at, after: holdExpiresAt } } : changes),
        },
      }, // #27
    ]
    // H19 B: "Bạn đã cập nhật đặt chỗ" with old → new lines, only when guests, time, total or the agreed conditions really changed.
    const eventChanges: BookingEventChange[] = []
    if (timeChanged) eventChanges.push({ field: 'time', before: timeValue(booking.start_at, booking.end_at), after: timeValue(startAt, endAt) })
    if (changes.group_size) eventChanges.push({ field: 'group_size', before: String(changes.group_size.before), after: String(changes.group_size.after) })
    if (changes.agreed_price) eventChanges.push({ field: 'total', before: String(changes.agreed_price.before), after: String(changes.agreed_price.after) })
    if (changes.agreed_conditions) eventChanges.push({ field: 'conditions', before: String(changes.agreed_conditions.before), after: String(changes.agreed_conditions.after) })
    // H27: the card footnote says "Hạn giữ chỗ mới" when this edit cut the hold (not a change line of its own).
    if (eventChanges.length && holdCut) eventChanges.push({ field: 'hold', before: booking.hold_expires_at, after: holdExpiresAt })
    const eventOperations = eventChanges.length
      ? await bookingEventOperations({ booking: updated, event: 'updated', version: auditId, actorUserId: session.userId ?? '', at, changes: eventChanges })
      : []
    operations.push(...eventOperations)
    ;(await repository.applyBatch(operations)) // #44: one persist for the whole event

    return {
      updated_booking: (await toBookingDetail(updated, 'provider', new Date(now))),
      private_schedule_synced: true,
      public_schedule_updated: timeChanged,
      agency_notification_message_id: eventOperations.length ? bookingEventMessageId(booking.booking_id, 'updated', auditId) : '', // H19: the message of this edit
      audit_log_id: auditId,
    }
  }))
}
