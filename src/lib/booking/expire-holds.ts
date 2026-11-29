import { randomUUID } from 'node:crypto'
import { demoRepository } from '../db/application-store'
import { HOLD_HOURS } from '../provider/hold-hours'
import { bookingUpdateOperations } from './agency-sync'
import { schedulerDecision } from '../scheduler-flag'
import { hanoiTimestamp } from './clock'
import { withBookingWriteLock } from './write-lock'

// Automatic expiry after HOLD_HOURS (72 h, one constant in lib/provider/hold-hours.ts) (BR-004, #40, #45, #46, #50, AC-BKG-EXPIRY).
export const EXPIRY_REASON = 'Hết hạn giữ chỗ'
const TIMER_MS = 60_000

// Cancels every On hold whose hold has ended. Takes no lock: callers already inside
// withBookingWriteLock use this one, because the lock is not re-entrant (analyze H1).
// Each Booking is one event: Booking, history and Booking Update message in one persist (#44).
export async function expireDueHoldsLocked(now: Date): Promise<string[]> {
  const repository = demoRepository()
  const at = hanoiTimestamp(now.getTime())
  // The WHERE runs in SQL (egress audit): only due On hold rows leave the database, never the whole table.
  const due = await repository.dueHolds(now)
  for (const booking of due) {
    const cancelled = { ...booking, status: 'Cancelled', updated_at: at }
    ;(await repository.applyBatch([
      { table: 'bookings', match: row => row.booking_id === booking.booking_id && row.status === 'On hold', changes: { status: 'Cancelled', updated_at: at } },
      {
        table: 'booking_status_history',
        row: { history_id: randomUUID(), booking_id: booking.booking_id, from_status: 'On hold', to_status: 'Cancelled', changed_by: '', changed_at: at, reason: EXPIRY_REASON },
      },
      ...(await bookingUpdateOperations(cancelled, at)).operations,
    ]))
  }
  return due.map(row => row.booking_id)
}

// Locking variant for the timer, read paths and tests.
export async function expireDueHolds(now: Date): Promise<string[]> {
  // Quiet path: nothing due → no advisory locks, no transaction, no write (the common case on every tick and page read).
  if (!(await demoRepository().dueHolds(now)).length) return []
  return (await withBookingWriteLock(async () => (await expireDueHoldsLocked(now))))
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
    console.info(`[hab] hold-expiry scanner off (${decision.reason}); reads still expire due holds`)
    return false
  }
  console.info(`[hab] hold-expiry scanner on (${decision.reason}; hold ${HOLD_HOURS} h, every ${TIMER_MS / 1000} s)`)
  globalThis.__habBookingExpiryTimer = setInterval(async () => {
    ;(await expireDueHolds(new Date()).catch(() => undefined))
  }, TIMER_MS)
  globalThis.__habBookingExpiryTimer.unref?.()
  return true
}
