// Pure view helpers for COM048 (Tour Agency) / COM065 (Local Provider), design wave 4 screen 4 (Figma "Màn 4").
// Content stays inside the screen specs: element #5 Active / Closed, #3 list with unread count, #4 chronological
// messages, COM048 #8–#10 (Close Chat, Bookings, Schedule), COM065 #8–#10 (Create booking, Close Chat, Bookings).
import { hanoiClock, hanoiDate } from '@/lib/time/hanoi-time'
import { fold } from '@/lib/text/fold'
import { POLL_INTERVAL_MS } from '@/lib/client/poller'

/** Avatar text from the organization name: first letters of the last two words ("Xưởng gốm Minh Châu" → "MC"). */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return '?'
  if (words.length === 1) return [...words[0]].slice(0, 2).join('').toUpperCase()
  return words.slice(-2).map(word => [...word][0]).join('').toUpperCase()
}


const previousDay = (date: string) => {
  const day = new Date(`${date}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() - 1)
  return day.toISOString().slice(0, 10)
}
const dayMonth = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`

/** Time in the conversation list, Hanoi time: "10:42" today, "Hôm qua", otherwise "14/10". */
export function listTime(value: string | undefined, now: Date): string {
  const date = hanoiDate(value)
  if (!date) return ''
  const today = hanoiDate(now)
  if (date === today) return hanoiClock(value)
  if (date === previousDay(today)) return 'Hôm qua'
  return dayMonth(date)
}

/** Second line of a conversation in the list (design 07/12 screen 04): "<trải nghiệm> · <thời gian>", plus " · Đã đóng" for a Closed Chat. */
export function listLine(
  chat: { experience_name: string; last_message_preview?: string; last_message_at?: string; chat_status: string },
  now: Date,
): string {
  const topic = chat.experience_name || chat.last_message_preview || 'Hội thoại mới'
  const parts = [topic, listTime(chat.last_message_at, now)]
  if (chat.chat_status !== 'Active') parts.push('Đã đóng')
  return parts.filter(Boolean).join(' · ')
}

/** Day separator in the message log, Hanoi time: "Hôm nay, 18/10", "Hôm qua, 17/10", otherwise "30/09/2026". */
export function dayLabel(value: string, now: Date): string {
  const date = hanoiDate(value)
  const today = hanoiDate(now)
  if (date === today) return `Hôm nay, ${dayMonth(date)}`
  if (date === previousDay(today)) return `Hôm qua, ${dayMonth(date)}`
  return `${dayMonth(date)}/${date.slice(0, 4)}`
}

/** Splits the chronological history into Hanoi days without reordering it. */
export function groupByDay<T extends { sent_at: string }>(messages: T[], now: Date): { date: string; label: string; items: T[] }[] {
  const groups: { date: string; label: string; items: T[] }[] = []
  for (const message of messages) {
    const date = hanoiDate(message.sent_at)
    const last = groups[groups.length - 1]
    if (last && last.date === date) last.items.push(message)
    else groups.push({ date, label: dayLabel(message.sent_at, now), items: [message] })
  }
  return groups
}

export type ChatAction = { key: 'create_booking' | 'view_experience'; label: string; href: string }

/**
 * Header buttons of the thread (screen 25, decision 21/11; H19 design 10): "Đóng hội thoại", "Đặt chỗ" and "Lịch" are gone for both
 * roles. The Local Provider has "Tạo đặt chỗ": with the open chat it opens the form for that chat (?chat=, the page locks the company
 * and, when the chat has one, the experience). The Tour Agency has "Xem trải nghiệm" when the chat has an experience.
 */
export function chatActions(
  session: { role: string | null; agencyId?: string | null; providerId?: string | null }, _status: string,
  chat?: { chatSessionId: string; experienceId: string },
): ChatAction[] {
  if (session.role === 'Local_Provider') {
    const query = chat?.chatSessionId ? `?chat=${encodeURIComponent(chat.chatSessionId)}` : ''
    return [{ key: 'create_booking', label: 'Tạo đặt chỗ', href: `/provider/${session.providerId}/bookings/new${query}` }]
  }
  if (session.role === 'Tour_Agency' && chat?.experienceId) {
    return [{ key: 'view_experience', label: 'Xem trải nghiệm', href: `/explore/experiences/${encodeURIComponent(chat.experienceId)}` }]
  }
  return []
}

/** Third line of a list row (design 10): the last message, "Bạn: " before the reader's own text (an automatic card is its own title). */
export function listPreview(chat: { last_message_preview?: string; last_message_mine?: boolean; last_message_kind?: string }): string {
  const text = chat.last_message_preview ?? ''
  if (!text) return ''
  return chat.last_message_mine && chat.last_message_kind !== 'Booking Update' ? `Bạn: ${text}` : text
}

// #158: a poll fetches the latest page of the open Chat. Messages the user already loaded with
// "older messages" stay; new ones are appended; status fields (Closed) come from the latest page.
export function mergeLatestPage<M extends { message_id: string }, H extends { chat_session_id: string; message_history: M[]; has_more_messages: boolean }>(
  current: H | null, latest: H,
): H {
  if (!current || current.chat_session_id !== latest.chat_session_id) return latest
  const latestIds = new Set(latest.message_history.map(message => message.message_id))
  const first = latest.message_history[0]?.message_id
  const firstIndex = first === undefined ? -1 : current.message_history.findIndex(message => message.message_id === first)
  if (firstIndex <= 0) return latest
  const older = current.message_history.slice(0, firstIndex).filter(message => !latestIds.has(message.message_id))
  return { ...latest, message_history: [...older, ...latest.message_history], has_more_messages: current.has_more_messages }
}

// Egress round 5: a poll fetches only what changed (server cursors); these helpers rebuild exactly what the old full poll showed.
/** Size of the page the old poll re-read (HISTORY_PAGE_SIZE of chat-service, BR-015). */
export const LATEST_PAGE_SIZE = 50
/** Safety net: every 20th poll (about 5 minutes at 15 s) reloads the list and the latest page in full, as the old poll did. */
export const FULL_RELOAD_EVERY_POLLS = 20

/** Full or delta poll: the first one, every FULL_RELOAD_EVERY_POLLS-th one, and one after a gap of more than 1.5 intervals
 *  (the tab was hidden, so it just became visible again) reload in full. */
export function pollKind(previous: { count: number; at: number } | null, now: number, intervalMs = POLL_INTERVAL_MS): { kind: 'full' | 'delta'; next: { count: number; at: number } } {
  const full = !previous || now - previous.at > intervalMs * 1.5 || previous.count + 1 >= FULL_RELOAD_EVERY_POLLS
  return { kind: full ? 'full' : 'delta', next: { count: full ? 0 : previous.count + 1, at: now } }
}

type PolledMessage = { message_id: string; sent_at: string; message_kind: string; booking_id?: string; booking_state?: unknown; request_booking_id?: string }
const historyOrder = (a: PolledMessage, b: PolledMessage) => (Date.parse(a.sent_at) - Date.parse(b.sent_at)) || a.message_id.localeCompare(b.message_id)

/**
 * A thread poll answer merged into what the client shows. New messages (and those of the overlap window) replace any copy the
 * client has (message_id), everything is sorted again (Q6), the cards of the latest page take the current booking state (the old
 * poll re-read that page), status fields come from the answer. null = reload the latest page in full (50 or more new messages,
 * as the old poll then replaced the page, or another Chat).
 */
export function mergeUpdates<M extends PolledMessage, H extends { chat_session_id: string; message_history: M[]; has_more_messages: boolean }>(
  current: H | null,
  updates: { chat_session_id: string; chat_status: string; closed_at?: string; closed_by_name?: string; message_history: M[]; card_states: Record<string, unknown>; request_bookings: Record<string, string>; poll_cursor: string },
): (H & { poll_cursor: string }) | null {
  if (!current || current.chat_session_id !== updates.chat_session_id || updates.message_history.length >= LATEST_PAGE_SIZE) return null
  const fresh = new Set(updates.message_history.map(message => message.message_id))
  const merged = [...current.message_history.filter(message => !fresh.has(message.message_id)), ...updates.message_history].sort(historyOrder)
  const latestFrom = Math.max(0, merged.length - LATEST_PAGE_SIZE)
  const patched = merged.map((message, index) => {
    if (index < latestFrom) return message
    if (message.message_kind === 'Booking Update') {
      const { booking_state: _old, ...rest } = message
      const state = message.booking_id ? updates.card_states[message.booking_id] : undefined
      return (state ? { ...rest, booking_state: state } : rest) as M
    }
    if ('request_booking_id' in message) return { ...message, request_booking_id: updates.request_bookings[message.message_id] ?? '' }
    return message
  })
  const { message_history: _messages, card_states: _states, request_bookings: _requests, poll_cursor, chat_session_id: _id, ...status } = updates
  const { closed_at: _closedAt, closed_by_name: _closedBy, ...kept } = current as H & { closed_at?: string; closed_by_name?: string }
  return { ...kept, ...status, message_history: patched, poll_cursor } as unknown as H & { poll_cursor: string }
}

/** A list poll answer (summary of every Chat + entries of the changed ones) as the full list; null = reload it in full. */
export function mergeChatChanges<C extends { chat_session_id: string; chat_status: string; unread_count: number }>(
  current: readonly C[],
  changes: { chat_summary: Array<{ chat_session_id: string; chat_status: string; unread_count: number }>; changed_chats: C[] },
): C[] | null {
  const fresh = new Map(changes.changed_chats.map(chat => [chat.chat_session_id, chat])), known = new Map(current.map(chat => [chat.chat_session_id, chat]))
  const result: C[] = []
  for (const row of changes.chat_summary) {
    const entry = fresh.get(row.chat_session_id) ?? known.get(row.chat_session_id)
    if (!entry) return null
    result.push({ ...entry, chat_status: row.chat_status, unread_count: row.unread_count })
  }
  return result
}

/** Screen 25 search box: keeps the chats whose organization, participant or experience contains the text (no case, no accents). */
export function filterChats<T extends { organization: string; participant_name: string; experience_name: string }>(chats: readonly T[], query: string): T[] {
  const needle = fold(query)
  if (!needle) return [...chats]
  return chats.filter(chat => [chat.organization, chat.participant_name, chat.experience_name].some(field => fold(field).includes(needle)))
}

/**
 * BK-01 (test chéo 20/12): a booking request from a company that never wrote to the workshop opens a NEW Chat. The poll lists it,
 * but the screen stayed on the Chat already open, so the request card showed only after a reload. Returns the newest Chat of the
 * polled list that the client did not know and that has unread messages ('' when none, and always '' on the first load).
 */
export function incomingNewChat(known: ReadonlySet<string>, list: readonly { chat_session_id: string; unread_count: number }[]): string {
  if (!known.size) return ''
  return list.find(chat => !known.has(chat.chat_session_id) && chat.unread_count > 0)?.chat_session_id ?? ''
}
