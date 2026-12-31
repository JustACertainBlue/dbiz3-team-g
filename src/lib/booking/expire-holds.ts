import { randomUUID } from 'node:crypto'
import { demoRepository } from '../db/application-store'
import { HOLD_HOURS } from '../provider/hold-hours'
import { schedulerDecision } from '../scheduler-flag'
import { hanoiTimestamp } from './clock'
import { logger } from '../log'
import { recordExpiryRun, setDbUp } from '../observability/metrics'
import { withBookingLocks } from './write-lock'
import { bookingEventMessageId, bookingEventOperations } from './booking-events'
import { findActivePairChat } from '../iac/chat-pairs'

// Automatic expiry at hold_expires_at = min(created + HOLD_HOURS, start − 24 h) (H27; constants in lib/provider/hold-hours.ts) (BR-004, #40, #45, #46, #50, AC-BKG-EXPIRY).
// A booking whose payment the Tour Agency reported is never due (jade, 31/12): it stays On hold until the workshop confirms or a side cancels.
export const EXPIRY_REASON = 'Hết hạn giữ chỗ'
const TIMER_MS = 60_000

// Cancels the On hold Bookings whose hold has ended (one Provider's when `providerId` is given). Takes no lock:
// callers already inside withBookingLocks({ providerId, dueAt }) use this one; that plan locked exactly these
// Bookings and their pairs (analyze H1). Callers expire only their own Provider's holds, so they never need another
// Provider's key.
// Each Booking is one event: Booking, history and the system chat message "Đặt chỗ đã tự huỷ…" in one persist (#44, H19 B).
// The message is built from the due row the SQL query already returned: no extra scan, no new job.
export async function expireDueHoldsLocked(now: Date, providerId?: string): Promise<string[]> {
  const repository = demoRepository()
  const at = hanoiTimestamp(now.getTime())
  // The WHERE runs in SQL (egress audit): only due On hold rows leave the database, never the whole table.
  const due = await repository.dueHolds(now, providerId)
  for (const booking of due) {
    ;(await repository.applyBatch([
      { table: 'bookings', where: { booking_id: booking.booking_id, status: 'On hold' }, changes: { status: 'Cancelled', updated_at: at } },
      {
        table: 'booking_status_history',
        row: { history_id: randomUUID(), booking_id: booking.booking_id, from_status: 'On hold', to_status: 'Cancelled', changed_by: '', changed_at: at, reason: EXPIRY_REASON },
      },
      ...(await bookingEventOperations({ booking: { ...booking, status: 'Cancelled', updated_at: at }, event: 'expired', actorUserId: '', at })),
    ]))
  }
  return due.map(row => row.booking_id)
}

// Locking variant for the timer, read paths and tests.
// `observe` receives true/false for the due-holds query itself (hab_db_up): it ran, or it failed to reach the database.
export async function expireDueHolds(now: Date, observe?: (databaseUp: boolean) => void): Promise<string[]> {
  // Quiet path: nothing due → no advisory locks, no transaction, no write (the common case on every tick and page read).
  let due: Awaited<ReturnType<ReturnType<typeof demoRepository>['dueHolds']>>
  try { due = await demoRepository().dueHolds(now); observe?.(true) } catch (error) { observe?.(false); throw error }
  if (!due.length) return []
  // One lock set per Provider (provider → booking → pair): Providers expire independently.
  const expired: string[] = []
  for (const providerId of new Set(due.map(row => row.provider_id))) {
    expired.push(...(await withBookingLocks({ providerId, dueAt: now }, () => expireDueHoldsLocked(now, providerId))))
  }
  return expired
}

// H23 (decision of Khánh Linh 13/12): "Đặt chỗ sắp hết thời gian giữ chỗ", for the Tour Agency only, once per Booking.
export const REMINDER_WINDOW_HOURS = 24
const REMINDER_VERSION = '1'

/**
 * Sends the hold reminder for every On hold Booking with no payment report whose hold ends in (now, now + 24 h]. Never late: a hold
 * that has already ended is outside the range (the expiry cancels it instead), and every condition is checked again inside the lock.
 * Once per Booking: the message id is (booking_id, hold_reminder, 1); the ids already written are skipped with ONE keyed read.
 * Never opens a chat (Khánh Linh 13/12, unlike the other H19 events): no Active chat of the pair → skipped, info log, nothing written.
 * Egress: one indexed range query on bookings (none leave the database when nothing is in the window), no lock when nothing is new.
 */
export const remindEndingHolds = (now: Date): Promise<string[]> => remind(now, 'hold_reminder')

/** jade, 31/12: the same reminder, once and in the same 24 h, to the workshop when the payment was reported but not confirmed. */
export const remindUnconfirmedPayments = (now: Date): Promise<string[]> => remind(now, 'payment_reminder')

async function remind(now: Date, event: 'hold_reminder' | 'payment_reminder'): Promise<string[]> {
  const reported = event === 'payment_reminder'
  const repository = demoRepository()
  const windowEnd = new Date(now.getTime() + REMINDER_WINDOW_HOURS * 3_600_000)
  const candidates = await repository.holdsEndingBetween(now, windowEnd, reported)
  if (!candidates.length) return []
  const messageIdOf = (bookingId: string) => bookingEventMessageId(bookingId, event, REMINDER_VERSION)
  const written = new Set((await repository.where('chat_messages', { message_id: candidates.map(row => messageIdOf(row.booking_id)) })).map(row => row.message_id))
  const sent: string[] = []
  for (const candidate of candidates.filter(row => !written.has(messageIdOf(row.booking_id)))) {
    // provider → booking → pair, the keys expire-holds and the other booking writers take for this Booking and its Chat.
    const done = await withBookingLocks({ providerId: candidate.provider_id, bookingId: candidate.booking_id, agencyId: candidate.agency_id }, async () => {
      const booking = (await repository.where('bookings', { booking_id: candidate.booking_id }))[0]
      const ends = Date.parse(booking?.hold_expires_at ?? '')
      if (!booking || booking.status !== 'On hold' || !!booking.paid_reported_at !== reported || !(ends > now.getTime() && ends <= windowEnd.getTime())) return false
      // Checked under the pair key, so no chat can open or close between this read and the write.
      if (!(await findActivePairChat(booking.agency_id, booking.provider_id))) {
        logger.info('hold-reminder skipped: no active chat', { booking_id: booking.booking_id })
        return false
      }
      const operations = await bookingEventOperations({ booking, event, version: REMINDER_VERSION, actorUserId: '', at: hanoiTimestamp(now.getTime()) })
      if (!operations.length) return false
      await repository.applyBatch(operations)
      return true
    })
    if (done) sent.push(candidate.booking_id)
  }
  return sent
}

// One scanner tick. Never throws: a failure is logged (redacted), counted, sets hab_db_up 0, and the timer keeps running.
export async function runExpiryTick(now: Date = new Date()): Promise<void> {
  try {
    const expired = await expireDueHolds(now, setDbUp)
    recordExpiryRun('ok', expired.length)
  } catch (error) {
    recordExpiryRun('error', 0)
    logger.error('hold-expiry tick failed', {}, error)
  }
  // H23: the hold reminder rides on the same tick (no new job or timer). After the expiry, so a hold that ended is cancelled, never
  // reminded. Its own guard: a failed reminder never changes the expiry metrics; the next tick retries (the message id stays the same).
  try {
    await remindEndingHolds(now)
    await remindUnconfirmedPayments(now)
  } catch (error) {
    logger.error('hold-reminder tick failed', {}, error)
  }
}

declare global {
  // eslint-disable-next-line no-var
  var __habBookingExpiryTimer: ReturnType<typeof setInterval> | undefined
}

// One timer per dev-server process (#50); never under tests (analyze M1).
export function startExpiryTimer(env: Record<string, string | undefined> = process.env): boolean {
  if (env.NODE_ENV === 'test' || globalThis.__habBookingExpiryTimer) return false
  const decision = schedulerDecision(env)
  if (!decision.enabled) {
    logger.info('hold-expiry scanner off; reads still expire due holds', { reason: decision.reason })
    return false
  }
  logger.info('hold-expiry scanner on', { reason: decision.reason, hold_hours: HOLD_HOURS, every_s: TIMER_MS / 1000 })
  globalThis.__habBookingExpiryTimer = setInterval(() => { void runExpiryTick() }, TIMER_MS)
  globalThis.__habBookingExpiryTimer.unref?.()
  return true
}
