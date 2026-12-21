// Client-safe helpers on the session a page has read. The server checks every request again (iac/chat-access.ts requireChatActor).
import type { SessionContext } from './session'

/** The previous object when nothing changed, so effects that depend on the session do not run again on every page change. */
export function keepSession(current: SessionContext | null, next: SessionContext | null): SessionContext | null {
  return JSON.stringify(current) === JSON.stringify(next) ? current : next
}

/** Only a signed-in Tour Agency or Local Provider has Chat; for anyone else /api/iac/chats answers 403. */
export const canUseChat = (session: SessionContext | null): boolean =>
  Boolean(session?.authenticated && (session.role === 'Tour_Agency' || session.role === 'Local_Provider'))
