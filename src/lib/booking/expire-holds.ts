import { randomUUID } from 'node:crypto'
import { demoRepository } from '../db/application-store'
import { HOLD_HOURS } from '../provider/hold-hours'
import { schedulerDecision } from '../scheduler-flag'
import { hanoiTimestamp } from './clock'
import { logger } from '../log'
import { recordExpiryRun, setDbUp } from '../observability/metrics'
import { withBookingLocks } from './write-lock'
import { bookingEventOperations } from './booking-events'

// Automatic expiry after HOLD_HOURS (72 h, one constant in lib/provider/hold-hours.ts) (BR-004, #40, #45, #46, #50, AC-BKG-EXPIRY).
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

// One scanner tick. Never throws: a failure is logged (redacted), counted, sets hab_db_up 0, and the timer keeps running.
export async function runExpiryTick(now: Date = new Date()): Promise<void> {
  try {
    const expired = await expireDueHolds(now, setDbUp)
    recordExpiryRun('ok', expired.length)
  } catch (error) {
    recordExpiryRun('error', 0)
    logger.error('hold-expiry tick failed', {}, error)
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
