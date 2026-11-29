// Advisory lock keys for write paths (egress round 3, replaces the table-name locks "hab:<table>").
//
// ACQUISITION ORDER (fixed, enforced by orderLockKeys; every lock() call sorts with it):
//   provider  →  booking  →  pair  →  chat_session  →  everything else  →  legacy table names
// Within one rank keys sort as plain strings. A code path that holds a lock must never ask for a key of a
// lower rank than one it already holds; it declares all its keys up front instead.
//
//   provider:<provider_id>              all Booking/Experience writes of one Provider (time overlap, capacity, edits)
//   booking:<booking_id>                one Booking's status/history
//   pair:<agency_id>:<provider_id>      the Agency–Provider Chat pair (at most one Active Chat, chat_one_active_pair_uq)
//   chat:<chat_session_id>              one Chat's messages, close, attachments
//   user:<user_id>                      one account (lock/unlock, password change, login)
//   email:<lower(email)>                account / registration e-mail uniqueness
//   village:<village_id> / village-name:<lower(name)>   one UBND per village, new village by name
//   rl:<key>                            one auth rate-limit bucket
//   registration:<id> / tax:<tax_id>    registration lifecycle, Tax ID uniqueness
//
// Keys without ':' are legacy table-name locks and take the old "hab:<table>" path (reported by the store).
const RANK: Record<string, number> = { provider: 1, booking: 2, pair: 3, chat: 4 }
const rankOf = (key: string): number => {
  const colon = key.indexOf(':')
  if (colon < 0) return 9
  return RANK[key.slice(0, colon)] ?? 5
}
export const isLegacyLockKey = (key: string): boolean => !key.includes(':')

/** De-duplicates and sorts keys into the fixed acquisition order. */
export function orderLockKeys(keys: readonly string[]): string[] {
  return [...new Set(keys)].sort((a, b) => rankOf(a) - rankOf(b) || (a < b ? -1 : a > b ? 1 : 0))
}

export const providerKey = (providerId: string) => `provider:${providerId}`
export const bookingKey = (bookingId: string) => `booking:${bookingId}`
export const pairKey = (agencyId: string, providerId: string) => `pair:${agencyId}:${providerId}`
export const chatKey = (chatSessionId: string) => `chat:${chatSessionId}`
export const userKey = (userId: string) => `user:${userId}`
export const emailKey = (email: string) => `email:${email.trim().toLowerCase()}`
export const villageKey = (villageId: string) => `village:${villageId}`
export const villageNameKey = (name: string) => `village-name:${name.trim().toLocaleLowerCase('vi')}`
export const rateLimitKey = (key: string) => `rl:${key}`
export const registrationKey = (id: string) => `registration:${id}`
export const taxKey = (taxId: string) => `tax:${taxId}`
export const matchingKey = (matchingSessionId: string) => `matching:${matchingSessionId}`
export const agencyKey = (agencyId: string) => `agency:${agencyId}`
