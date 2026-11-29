import { demoRepository } from '../db/application-store'
import { bookingKey, chatKey, pairKey, providerKey } from '../db/lock-keys'

// Booking and Chat writes lock only what their invariant needs (egress round 3; replaces the 13-table lock and the
// in-process queue). Acquisition order is fixed by db/lock-keys.ts: provider → booking → pair → chat_session.
//
//   provider:<id>   no overlapping On hold/Booked Bookings of one Provider (also EXCLUDE gist in the schema), slot
//                   capacity, Experience edits, hold expiry of that Provider
//   booking:<id>    one Booking's status transition (compare-and-set on `status`)
//   pair:<a>:<p>    at most one Active Chat per pair (also chat_one_active_pair_uq); every writer of the pair's Chat
//   chat:<id>       one Chat (send, close, attach)
//
// Two writers on different Providers / pairs never wait for each other; two writers on one Provider always do.
export interface BookingLockPlan {
  providerId?: string
  /** A Booking that exists already; its Provider and Agency are read when not given. */
  bookingId?: string
  agencyId?: string
  chatSessionId?: string
  /** Also lock the due On hold Bookings of `providerId` (and their pairs) so the expiry that runs first can write them. */
  dueAt?: Date
}

export async function bookingLockKeys(plan: BookingLockPlan): Promise<string[]> {
  const repository = demoRepository()
  let { providerId, agencyId } = plan
  if (plan.bookingId && (!providerId || !agencyId)) {
    const booking = (await repository.where('bookings', { booking_id: plan.bookingId }))[0]
    if (booking) { providerId ??= booking.provider_id; agencyId ??= booking.agency_id }
  }
  const keys: string[] = []
  if (providerId) keys.push(providerKey(providerId))
  if (plan.bookingId) keys.push(bookingKey(plan.bookingId))
  if (agencyId && providerId) keys.push(pairKey(agencyId, providerId))
  if (plan.chatSessionId) keys.push(chatKey(plan.chatSessionId))
  if (plan.dueAt && providerId) {
    for (const due of await repository.dueHolds(plan.dueAt, providerId)) keys.push(bookingKey(due.booking_id), pairKey(due.agency_id, providerId))
  }
  return keys
}

/** Runs `fn` in one database transaction holding exactly the keys of `plan` (re-entrant for the same keys). */
export async function withBookingLocks<T>(plan: BookingLockPlan, fn: () => Promise<T> | T): Promise<T> {
  const keys = await bookingLockKeys(plan)
  const result = await demoRepository().atomic(keys, async () => fn())
  // Inside the lock only this Provider's due holds expire (another Provider's key may not be taken here). Before round 3
  // every Booking write also expired everyone's due holds, so keep that observable behaviour: sweep the rest after
  // the lock is released, one Provider at a time. A failed sweep never fails the write that already committed.
  if (plan.dueAt) {
    try { await (await import('./expire-holds')).expireDueHolds(plan.dueAt) } catch { /* the 60 s timer retries */ }
  }
  return result
}
