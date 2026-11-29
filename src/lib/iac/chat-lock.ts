import { demoRepository } from '../db/application-store'
import { chatKey, pairKey } from '../db/lock-keys'

// Chat writes lock the pair (and the Chat): the Booking events of BKG write the same pair Chat while holding
// provider → booking → pair, so a pair key is the one point where Chat and Booking writers meet (IAC FR-001).
// Not re-entrant across different keys: code already inside a lock calls the …Locked / plan helpers directly.
export type ChatLockTarget =
  | { agencyId: string; providerId: string; chatSessionId?: string }
  | { chatSessionId: string }

export async function withChatWriteLock<T>(target: ChatLockTarget, fn: () => Promise<T> | T): Promise<T> {
  let { chatSessionId } = target as { chatSessionId?: string }
  let agencyId = (target as { agencyId?: string }).agencyId
  let providerId = (target as { providerId?: string }).providerId
  if (!agencyId || !providerId) {
    const chat = chatSessionId ? (await demoRepository().where('chat_sessions', { chat_session_id: chatSessionId }))[0] : undefined
    if (!chat) return fn() // unknown Chat: the caller's own lookup reports NOT_FOUND; nothing to write or lock
    agencyId = chat.agency_id; providerId = chat.provider_id
  }
  // pair + chat only: a Chat writer never needs the Provider's booking key (it must not, order provider → … → pair).
  return demoRepository().atomic([pairKey(agencyId, providerId), ...(chatSessionId ? [chatKey(chatSessionId)] : [])], async () => fn())
}
