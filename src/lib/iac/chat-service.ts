import { filterAsync } from '@/lib/db/async-collections'
import { parseBookingRequest, requestPreview } from '../booking/request-card'
import { eventPreview, eventVisibleTo, parseBookingEvent, type BookingState, type Viewer } from '../booking/booking-event-card'
import { randomUUID } from 'node:crypto'
import type { SessionContext } from '../auth/session'
import { demoRepository } from '../db/application-store'
import type { BatchOperation, DemoRow } from '../demo/types'
import { ChatError, isParticipant, requireChatActor, requireParticipant, type ChatActor } from './chat-access'
import { chatFileStore, classifyFile, storageKeyOf, validateBatch, type IncomingFile } from './chat-files'
import { withChatWriteLock } from './chat-lock'
import { messageOperations, nextSentAt, pairChatPlan, pairUserIds, type ChatSource, type PairContext } from './chat-pairs'

// IAC F-CHAT-01..03 (spec-IAC FR-001..FR-003). Every function: authorize → validate → lock →
// read/write; a denied or invalid request writes nothing (lesson #15).

export const MESSAGE_MAX_CODE_POINTS = 4000 // FR-002, spec-IAC #25
export const HISTORY_PAGE_SIZE = 50 // BR-015
const PREVIEW_CODE_POINTS = 120
export const ATTACHMENT_PREVIEW_PREFIX = 'Tệp đính kèm: ' // #48
export const SEED_FILE_MISSING = 'Tệp mẫu không có nội dung.' // #40
const SYSTEM_SENDER = 'Hệ thống'

type Clock = () => Date
const systemClock: Clock = () => new Date()

export interface OpenChatInput {
  source: ChatSource
  experienceId?: string
  matchingSessionId?: string
  quoteRequestId?: string
  bookingId?: string
}

export interface OpenChatResult {
  chat_session_id: string
  chat_status: 'Active'
  is_new_session: boolean
}

/** The Agency–Provider pair and context of an open request, after authorization and validation. */
export async function resolveOpenTarget(actor: ChatActor, input: OpenChatInput): Promise<Omit<PairContext, 'at'>> {
  const repository = demoRepository()
  if (input.source === 'Booking') {
    if (!input.bookingId) throw new ChatError('VALIDATION_ERROR', 'booking_id is required when source = Booking')
    const booking = (await repository.where('bookings', { booking_id: input.bookingId }))[0]
    if (!booking) throw new ChatError('NOT_FOUND', 'Booking not found')
    const own = actor.role === 'Tour_Agency' ? booking.agency_id === actor.agencyId : booking.provider_id === actor.providerId
    if (!own) throw new ChatError('FORBIDDEN', 'The Booking belongs to another participant')
    return { agencyId: booking.agency_id, providerId: booking.provider_id, source: 'Booking', bookingId: booking.booking_id, experienceId: booking.experience_id }
  }
  // FR-001, Q5: a Local Provider starts a Chat only from its own Booking in this slice.
  if (actor.role !== 'Tour_Agency') throw new ChatError('FORBIDDEN', 'A Local Provider can open a Chat only from its own Booking')
  if (input.source === 'Quote Request') throw new ChatError('VALIDATION_ERROR', 'source Quote Request is not supported yet')
  if (!input.experienceId) throw new ChatError('VALIDATION_ERROR', 'experience_id is required')
  if (input.source === 'AI Matching' && !input.matchingSessionId) throw new ChatError('VALIDATION_ERROR', 'matching_session_id is required when source = AI Matching')
  const experience = input.experienceId ? (await repository.where('experiences', { experience_id: input.experienceId })).find(row => !row.archived_at) : undefined
  if (!experience) throw new ChatError('NOT_FOUND', 'Experience not found')
  const provider = (await repository.where('provider_profiles', { provider_id: experience.provider_id }))[0]
  if (!provider || provider.verification_status !== 'Verified') throw new ChatError('PROVIDER_UNAVAILABLE', 'Provider is not available')
  return {
    agencyId: actor.agencyId, providerId: provider.provider_id, source: input.source,
    matchingSessionId: input.matchingSessionId, experienceId: experience.experience_id, quoteRequestId: input.quoteRequestId,
  }
}

/** F-CHAT-01: open the pair's Active Chat or create it (FR-001, BR-004, BR-021, spec-IAC #19, #21, #24). */
export async function openChat(
  session: SessionContext,
  input: OpenChatInput,
  // afterPairCheck is a test-only seam: an async pause between the pair check and the write (lesson #13).
  options: { now?: Clock; afterPairCheck?: () => Promise<void> } = {},
): Promise<OpenChatResult> {
  const actor = requireChatActor(session)
  const target = (await resolveOpenTarget(actor, input))
  const at = (options.now ?? systemClock)().toISOString()
  return (await withChatWriteLock({ agencyId: target.agencyId, providerId: target.providerId }, async () => {
    const plan = (await pairChatPlan({ ...target, at }))
    if (options.afterPairCheck) await (await options.afterPairCheck())
    ;(await demoRepository().applyBatch(plan.operations))
    return { chat_session_id: plan.chat.chat_session_id, chat_status: 'Active' as const, is_new_session: plan.isNew }
  }))
}

function codePoints(text: string): number {
  return [...text].length
}

/** The other participant of the pair (recipient of the sender's message). */
async function recipientOf(chat: DemoRow, senderUserId: string): Promise<string> {
  const { agencyUserId, providerUserId } = (await pairUserIds(chat.agency_id, chat.provider_id))
  return senderUserId === agencyUserId ? providerUserId : agencyUserId
}

/** F-CHAT-02: send a text message (FR-002, BR-006, BR-017, BR-021, spec-IAC #25, #26). */
export async function sendMessage(
  session: SessionContext,
  chatSessionId: string,
  text: unknown,
  // afterStatusCheck is a test-only seam between the Active check and the write (spec-IAC #38, lesson #13).
  options: { now?: Clock; afterStatusCheck?: () => Promise<void> } = {},
) {
  return withChatWriteLock({ chatSessionId }, async()=>{
  const chat = await requireParticipant(session, chatSessionId)
  const senderUserId = session.userId!
  const trimmed = typeof text === 'string' ? text.trim() : ''
  if (!trimmed) throw new ChatError('VALIDATION_ERROR', 'Message cannot be empty')
  if (codePoints(trimmed) > MESSAGE_MAX_CODE_POINTS) throw new ChatError('VALIDATION_ERROR', `Message is longer than ${MESSAGE_MAX_CODE_POINTS} characters`)
  {
    const current = (await demoRepository().where('chat_sessions', { chat_session_id: chatSessionId }))[0]!
    if (current.status !== 'Active') throw new ChatError('CHAT_CLOSED', 'This Chat is closed; start a new Chat to continue')
    if (options.afterStatusCheck) await options.afterStatusCheck()
    const sentAt = (await nextSentAt(chatSessionId, (options.now ?? systemClock)().toISOString()))
    const message: DemoRow = {
      message_id: randomUUID(), chat_session_id: chatSessionId, sender_user_id: senderUserId, text: trimmed,
      message_kind: 'User Text', experience_id: current.experience_id, quote_request_id: current.quote_request_id,
      booking_id: current.booking_id, sent_at: sentAt,
    }
    ;(await demoRepository().applyBatch((await messageOperations(chatSessionId, message, (await recipientOf(chat, senderUserId))))))
    return { message_id: message.message_id, sent_at: sentAt, last_message_timestamp: sentAt }
  }
  })
}

/** History order (Q6): sent_at, then message_id. */
const historyOrder = (a: DemoRow, b: DemoRow) => (Date.parse(a.sent_at) - Date.parse(b.sent_at)) || a.message_id.localeCompare(b.message_id)

/** Messages of a Chat in history order: sent_at, then message_id (Q6). */
async function orderedMessages(chatSessionId: string): Promise<DemoRow[]> {
  return (await demoRepository().where('chat_messages', { chat_session_id: chatSessionId })).sort(historyOrder)
}

async function fullName(userId: string): Promise<string> {
  return (await demoRepository().where('user_accounts', { user_id: userId }))[0]?.full_name ?? ''
}

/** Egress round 5: full names of several users in one keyed read (two columns). */
async function fullNames(userIds: readonly string[]): Promise<Map<string, string>> {
  const ids = [...new Set(userIds.filter(Boolean))]
  if (!ids.length) return new Map()
  return new Map((await demoRepository().select('user_accounts', { where: { user_id: ids }, columns: ['user_id', 'full_name'] })).map(row => [row.user_id, row.full_name ?? '']))
}

// spec-IAC #22: counterpart user's full_name and organization, for several Chats with one read per table (egress round 5).
async function counterparts(actor: ChatActor, chats: readonly DemoRow[]): Promise<Map<string, { participant_name: string; organization: string }>> {
  const repository = demoRepository()
  const result = new Map<string, { participant_name: string; organization: string }>()
  if (!chats.length) return result
  if (actor.role === 'Tour_Agency') {
    const providerIds = [...new Set(chats.map(chat => chat.provider_id))]
    const providers = new Map((await repository.where('provider_profiles', { provider_id: providerIds })).map(row => [row.provider_id, row]))
    const published = [...providers.values()].filter(row => row.published_version_no).map(row => ({ provider_id: row.provider_id, version_no: row.published_version_no }))
    const versions = published.length ? await repository.select('provider_profile_versions', { where: published, columns: ['provider_id', 'version_no', 'business_name'] }) : []
    const names = await fullNames([...providers.values()].map(row => row.user_id))
    for (const chat of chats) {
      const provider = providers.get(chat.provider_id)
      const version = provider && versions.find(row => row.provider_id === provider.provider_id && row.version_no === provider.published_version_no)
      result.set(chat.chat_session_id, { participant_name: names.get(provider?.user_id ?? '') ?? '', organization: version?.business_name ?? '' })
    }
    return result
  }
  const agencies = new Map((await repository.where('agency_profiles', { agency_id: [...new Set(chats.map(chat => chat.agency_id))] })).map(row => [row.agency_id, row]))
  const names = await fullNames([...agencies.values()].map(row => row.user_id))
  for (const chat of chats) {
    const agency = agencies.get(chat.agency_id)
    result.set(chat.chat_session_id, { participant_name: names.get(agency?.user_id ?? '') ?? '', organization: agency?.company_name ?? '' })
  }
  return result
}

export interface ChatListEntry {
  chat_session_id: string
  chat_status: 'Active' | 'Closed'
  participant_name: string
  organization: string
  /** Experience of the chat context (screen 25 second line); '' when the chat has none. */
  experience_name: string
  /** H19: id of that experience ("Xem trải nghiệm" of the company, the locked experience of "Tạo đặt chỗ"); '' when none. */
  experience_id: string
  last_message_preview?: string
  /** H19 (design 10): the last message is the reader's own → the list writes "Bạn: " before it (not before an automatic card). */
  last_message_mine?: boolean
  last_message_kind?: string
  last_message_at?: string
  unread_count: number
}

/** Egress round 5: one row per Chat of the list, in list order: what a poll and the header badge need. */
export interface ChatSummaryRow {
  chat_session_id: string
  chat_status: 'Active' | 'Closed'
  unread_count: number
}

/**
 * Egress round 5 (A): the list reads at most this many newest messages per Chat (one windowed query for all Chats) to find the
 * last one the reader may see. Only Booking Update cards can be hidden (H6b plain-text ones, H23 hold reminders for the
 * workshop) and they come one per booking step, so 5 almost always holds a visible one; a Chat whose 5 newest are all hidden
 * is read further, alone.
 */
export const LIST_LATEST_MESSAGES = 5
/** Egress round 5 (B, C): a poll re-reads this much time before its cursor, so a message sent earlier but committed after the
 *  last poll still arrives; the client drops the ones it already has (message_id) and sorts again (Q6). */
export const POLL_OVERLAP_MS = 60_000
const LIST_CHAT_COLUMNS = ['chat_session_id', 'agency_id', 'provider_id', 'status', 'started_at', 'last_message_at', 'closed_at', 'experience_id'] as const
const CARD_BOOKING_COLUMNS = ['booking_id', 'status', 'paid_reported_at', 'hold_expires_at', 'source_request_message_id', 'refund_status'] as const

/** Cursor a poll sends back: the server time the response was read at and the newest message id the client was given. */
export function serverCursor(at: Date, messageId = ''): string {
  return `${at.toISOString()}~${messageId}`
}
function cursorTime(cursor: string): Date {
  const parts = cursor.split('~'), time = Date.parse(parts[0] ?? '')
  if (parts.length !== 2 || !/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(parts[0]) || Number.isNaN(time) || !/^[0-9a-f-]{0,36}$/i.test(parts[1])) {
    throw new ChatError('VALIDATION_ERROR', 'poll cursor is not valid')
  }
  return new Date(time - POLL_OVERLAP_MS)
}

/** The Chats of the reader's side of the pair it takes part in (BR-002, BR-016), in list order, with its participant rows. */
async function ownChats(actor: ChatActor): Promise<{ chats: DemoRow[]; own: Map<string, DemoRow> }> {
  const repository = demoRepository()
  const activity = (chat: DemoRow) => Date.parse(chat.last_message_at || chat.started_at)
  // H22 egress: only the chats the viewer takes part in (participant rows by user_id, then those sessions by key). The side-of-
  // the-pair rule of isParticipant is applied here, on the participant rows already read (round 5: no read per Chat).
  const own = new Map((await repository.where('chat_participants', { user_id: actor.userId })).map(row => [row.chat_session_id, row]))
  const candidates = own.size ? await repository.select('chat_sessions', { where: { chat_session_id: [...own.keys()] }, columns: LIST_CHAT_COLUMNS }) : []
  const chats = candidates
    .filter(chat => actor.role === 'Tour_Agency' ? chat.agency_id === actor.agencyId : chat.provider_id === actor.providerId)
    .sort((a, b) => (activity(b) - activity(a)) || a.chat_session_id.localeCompare(b.chat_session_id))
  return { chats, own }
}

/** List entries of `chats` (already in list order): K newest messages per Chat in one query, names and experiences by key. */
async function listEntries(actor: ChatActor, chats: readonly DemoRow[], own: Map<string, DemoRow>): Promise<ChatListEntry[]> {
  if (!chats.length) return []
  const repository = demoRepository(), viewer = viewerOf(actor.role)
  const ids = chats.map(chat => chat.chat_session_id)
  const experienceIds = [...new Set(chats.map(chat => chat.experience_id).filter(Boolean))]
  const [recent, people, experiences] = await Promise.all([
    repository.recentChatMessages({ chatIds: ids, limit: LIST_LATEST_MESSAGES }),
    counterparts(actor, chats),
    experienceIds.length ? repository.select('experiences', { where: { experience_id: experienceIds }, columns: ['experience_id', 'name'] }) : Promise.resolve([] as DemoRow[]),
  ])
  const byChat = new Map<string, DemoRow[]>()
  for (const row of recent) (byChat.get(row.chat_session_id) ?? byChat.set(row.chat_session_id, []).get(row.chat_session_id)!).push(row)
  const experienceName = new Map(experiences.map(row => [row.experience_id, row.name ?? '']))
  return Promise.all(chats.map(async chat => {
    const newest = (byChat.get(chat.chat_session_id) ?? []).sort(historyOrder)
    let latest = newest.filter(isVisible(viewer)).at(-1)
    if (!latest && newest.length === LIST_LATEST_MESSAGES) latest = (await visibleMessages(chat.chat_session_id, viewer)).at(-1)
    const entry: ChatListEntry = {
      chat_session_id: chat.chat_session_id,
      chat_status: chat.status as 'Active' | 'Closed',
      ...(people.get(chat.chat_session_id) ?? { participant_name: '', organization: '' }),
      experience_name: chat.experience_id ? experienceName.get(chat.experience_id) ?? '' : '',
      experience_id: chat.experience_id || '',
      unread_count: Number(own.get(chat.chat_session_id)?.unread_count || 0),
    }
    const preview = latest && (await previewOf(latest, actor))
    if (preview) entry.last_message_preview = [...preview].slice(0, PREVIEW_CODE_POINTS).join('')
    if (latest) { entry.last_message_mine = !!latest.sender_user_id && latest.sender_user_id === actor.userId; entry.last_message_kind = latest.message_kind }
    if (chat.last_message_at) entry.last_message_at = chat.last_message_at
    return entry
  }))
}

/** F-CHAT-03 Chat list (FR-003, BR-002, BR-013, BR-016). */
export async function listChats(session: SessionContext): Promise<ChatListEntry[]> {
  const actor = requireChatActor(session)
  const { chats, own } = await ownChats(actor)
  return listEntries(actor, chats, own)
}

/** Egress round 5 (D): the list as summary rows (status, unread), from the participant rows and light Chat columns only. */
export async function chatSummary(session: SessionContext): Promise<ChatSummaryRow[]> {
  const actor = requireChatActor(session)
  const { chats, own } = await ownChats(actor)
  return chats.map(chat => ({ chat_session_id: chat.chat_session_id, chat_status: chat.status as 'Active' | 'Closed', unread_count: Number(own.get(chat.chat_session_id)?.unread_count || 0) }))
}

/**
 * Egress round 5 (C): a list poll. The summary of every Chat (order, status, unread) plus full entries only for the Chats that
 * started, got a message or closed since the cursor (minus POLL_OVERLAP_MS). The client rebuilds the list from both.
 */
export async function listChatChanges(session: SessionContext, cursor: string): Promise<{ chat_summary: ChatSummaryRow[]; changed_chats: ChatListEntry[]; poll_cursor: string }> {
  const actor = requireChatActor(session)
  const since = cursorTime(cursor).getTime(), at = new Date()
  const { chats, own } = await ownChats(actor)
  const changed = chats.filter(chat => [chat.last_message_at, chat.started_at, chat.closed_at].some(value => value && Date.parse(value) > since))
  return {
    chat_summary: chats.map(chat => ({ chat_session_id: chat.chat_session_id, chat_status: chat.status as 'Active' | 'Closed', unread_count: Number(own.get(chat.chat_session_id)?.unread_count || 0) })),
    changed_chats: await listEntries(actor, changed, own),
    poll_cursor: serverCursor(at),
  }
}

// spec-IAC #48: a message without text that has attachments previews as its file names.
async function previewOf(message: DemoRow, actor: ChatActor): Promise<string | undefined> {
  const request = message.message_kind === 'Quote Request' ? parseBookingRequest(message.text) : null
  if (request) return requestPreview(request) // UI v3: the stored JSON is never shown as text
  const event = message.message_kind === 'Booking Update' ? parseBookingEvent(message.text) : null
  if (event) return eventPreview(event, actor.role === 'Tour_Agency' ? 'agency' : 'provider') // H19: the card title of this reader
  if (message.text) return message.text
  const names = ((await attachmentsOf([message.message_id])).get(message.message_id) ?? []).map(a => a.file_name)
  return names.length ? `${ATTACHMENT_PREVIEW_PREFIX}${names.join(', ')}` : undefined
}

// H6b (decision 08/12) hid every Booking Update message. H19 (decision 12/12) writes them again, as automatic cards whose text is
// the booking_event JSON; the plain-text ones written before H6b stay hidden, in the thread and as the list preview. Nothing is deleted.
// H23: an event card for the Tour Agency only (the hold reminder) is hidden from the workshop, in the thread and as the list preview.
const viewerOf = (role: ChatActor['role']): Viewer => role === 'Tour_Agency' ? 'agency' : 'provider'
const isVisible = (viewer: Viewer) => (message: DemoRow) => {
  if (message.message_kind !== 'Booking Update') return true
  const event = parseBookingEvent(message.text)
  return event !== null && eventVisibleTo(event.event, viewer)
}
async function visibleMessages(chatSessionId: string, viewer: Viewer): Promise<DemoRow[]> {
  return (await orderedMessages(chatSessionId)).filter(isVisible(viewer))
}

type CardContext = { states: Map<string, BookingState>; madeFrom: Map<string, string> }
const stateOf = (row: DemoRow): BookingState => ({ status: row.status, paid_reported: !!row.paid_reported_at, hold_expires_at: row.hold_expires_at, ...(row.refund_status ? { refund_status: row.refund_status } : {}) })

/**
 * H19: what the cards of one page need to know NOW (buttons follow the current state, not the state when the message was sent):
 * the state of each booking named by an event card, and the booking made from each request card. Two keyed reads at most
 * (WHERE booking_id = ANY(…), WHERE source_request_message_id = ANY(…)), only when the page holds such cards: no table scan.
 */
async function cardContext(page: readonly DemoRow[]): Promise<CardContext> {
  const repository = demoRepository()
  const bookingIds = [...new Set(page.filter(m => m.message_kind === 'Booking Update' && m.booking_id).map(m => m.booking_id))]
  const requestIds = page.filter(m => m.message_kind === 'Quote Request' && parseBookingRequest(m.text)).map(m => m.message_id)
  const [bookings, linked] = await Promise.all([
    bookingIds.length ? repository.where('bookings', { booking_id: bookingIds }) : Promise.resolve([] as DemoRow[]),
    requestIds.length ? repository.where('bookings', { source_request_message_id: requestIds }) : Promise.resolve([] as DemoRow[]),
  ])
  return {
    states: new Map(bookings.map(row => [row.booking_id, stateOf(row)])),
    madeFrom: new Map(linked.map(row => [row.source_request_message_id, row.booking_id])),
  }
}

type AttachmentItem = { attachment_id: string; file_name: string; file_type: string; file_size: number }
/** Attachments of several messages: one read of chat_attachments and one of stored_files (egress round 5: not one per message). */
async function attachmentsOf(messageIds: readonly string[]): Promise<Map<string, AttachmentItem[]>> {
  const result = new Map<string, AttachmentItem[]>()
  if (!messageIds.length) return result
  const repository = demoRepository()
  const links = await repository.where('chat_attachments', { message_id: [...new Set(messageIds)] })
  const fileIds = [...new Set(links.map(row => row.file_id).filter(Boolean))]
  const files = new Map((fileIds.length ? await repository.where('stored_files', { file_id: fileIds }) : []).map(row => [row.file_id, row]))
  for (const row of links) {
    const file = row.file_id ? files.get(row.file_id) : undefined
    ;(result.get(row.message_id) ?? result.set(row.message_id, []).get(row.message_id)!).push({ attachment_id: row.attachment_id, file_name: file?.file_name ?? '', file_type: file?.media_type ?? '', file_size: Number(file?.file_size_bytes || 0) })
  }
  return result
}

type PageContext = CardContext & { names: Map<string, string>; attachments: Map<string, AttachmentItem[]> }
async function pageContext(page: readonly DemoRow[], cards?: CardContext): Promise<PageContext> {
  const [card, names, attachments] = await Promise.all([cards ?? cardContext(page), fullNames(page.map(message => message.sender_user_id)), attachmentsOf(page.map(message => message.message_id))])
  return { ...card, names, attachments }
}

function historyItem(message: DemoRow, context: PageContext) {
  const bookingState = message.message_kind === 'Booking Update' ? context.states.get(message.booking_id) : undefined
  const requestCard = message.message_kind === 'Quote Request' && parseBookingRequest(message.text) !== null
  const cards: { booking_state?: BookingState; request_booking_id?: string } = {
    ...(bookingState ? { booking_state: bookingState } : {}), // H19: current state of the booking of an automatic card
    ...(requestCard ? { request_booking_id: context.madeFrom.get(message.message_id) ?? '' } : {}), // H19: booking made from a request card
  }
  return {
    ...cards,
    message_id: message.message_id,
    message_kind: message.message_kind,
    text: message.text,
    sender_name: message.sender_user_id ? (context.names.get(message.sender_user_id) ?? '') : SYSTEM_SENDER,
    sender_user_id: message.sender_user_id || '', // H16: the thread decides own vs counterpart and runs by id, not by display name
    sent_at: message.sent_at,
    experience_id: message.experience_id, // spec-IAC #28
    booking_id: message.booking_id, // spec-IAC #28
    attachments: context.attachments.get(message.message_id) ?? [],
  }
}

/**
 * BR-017, spec-IAC #23: opening or polling a Chat marks it read (unread 0, last_read_message_id = newest message). Egress
 * round 5: written only when something would change (unread > 0, or a message newer than the last one read); the newest id is
 * read again under the Chat write lock (one row), so a message that arrives meanwhile is the one marked.
 */
async function markRead(chat: DemoRow, userId: string, newestSeen: DemoRow | undefined): Promise<void> {
  const own = (await demoRepository().where('chat_participants', { chat_session_id: chat.chat_session_id, user_id: userId }))[0]
  if (!own || (Number(own.unread_count || 0) === 0 && (own.last_read_message_id || '') === (newestSeen?.message_id ?? (own.last_read_message_id || '')))) return
  await withChatWriteLock({ agencyId: chat.agency_id, providerId: chat.provider_id, chatSessionId: chat.chat_session_id }, async () => {
    const newest = (await demoRepository().recentChatMessages({ chatIds: [chat.chat_session_id], limit: 1 }))[0]
    ;(await demoRepository().applyBatch([{
      table: 'chat_participants',
      where: { chat_session_id: chat.chat_session_id, user_id: userId },
      changes: { unread_count: '0', last_read_message_id: newest?.message_id ?? '' },
    }]))
  })
}

/**
 * F-CHAT-03 history (BR-014, BR-015, Q6): 50 messages oldest → newest, older pages by before_cursor.
 * The first page resets the reader's unread count (BR-017, spec-IAC #23) and carries the poll cursor (egress round 5).
 */
export async function getChatHistory(session: SessionContext, chatSessionId: string, query: { beforeCursor?: string } = {}): Promise<ChatHistory> {
  const at = new Date()
  const chat = (await requireParticipant(session, chatSessionId))
  const userId = session.userId!
  const all = await orderedMessages(chatSessionId)
  const messages = all.filter(isVisible(viewerOf(requireChatActor(session).role)))
  let end = messages.length
  if (query.beforeCursor !== undefined) {
    end = messages.findIndex(row => row.message_id === query.beforeCursor)
    if (end < 0) throw new ChatError('VALIDATION_ERROR', 'before_cursor is not a message of this Chat')
  }
  const start = Math.max(0, end - HISTORY_PAGE_SIZE)
  const page = messages.slice(start, end)
  if (query.beforeCursor === undefined) await markRead(chat, userId, all.at(-1))
  const context = await pageContext(page)
  const result: ChatHistory = {
    chat_session_id: chat.chat_session_id,
    chat_status: chat.status as 'Active' | 'Closed',
    message_history: page.map(message => historyItem(message, context)),
    has_more_messages: start > 0,
  }
  // spec-IAC #34: who closed a Closed Chat and when.
  if (chat.status === 'Closed') {
    result.closed_at = chat.closed_at
    result.closed_by_name = (await fullName(chat.closed_by))
  }
  if (query.beforeCursor === undefined) result.poll_cursor = serverCursor(at, page.at(-1)?.message_id ?? '')
  return result
}

export interface ChatHistory {
  chat_session_id: string
  chat_status: 'Active' | 'Closed'
  message_history: ReturnType<typeof historyItem>[]
  has_more_messages: boolean
  closed_at?: string
  closed_by_name?: string
  /** Egress round 5: the cursor of the next poll (first page only). */
  poll_cursor?: string
}

export interface ChatUpdates {
  chat_session_id: string
  chat_status: 'Active' | 'Closed'
  closed_at?: string
  closed_by_name?: string
  /** Messages sent after the cursor time minus POLL_OVERLAP_MS, oldest → newest (Q6); some the client may already have. */
  message_history: ReturnType<typeof historyItem>[]
  /** H19: current state of every booking of the Chat's pair, so the cards the client already shows follow it. */
  card_states: Record<string, BookingState>
  /** H19: booking made from each request card of the pair (message_id → booking_id). */
  request_bookings: Record<string, string>
  poll_cursor: string
}

/**
 * Egress round 5 (B): a thread poll. Only the messages after the cursor (with POLL_OVERLAP_MS of overlap), the current state of
 * the pair's bookings for the cards (light columns), and the read mark written only when it changes. The first page and
 * "older messages" stay getChatHistory.
 */
export async function getChatUpdates(session: SessionContext, chatSessionId: string, cursor: string): Promise<ChatUpdates> {
  const at = new Date()
  const chat = (await requireParticipant(session, chatSessionId))
  const since = cursorTime(cursor)
  const repository = demoRepository()
  const [raw, pair] = await Promise.all([
    repository.recentChatMessages({ chatIds: [chatSessionId], after: since.toISOString() }),
    repository.select('bookings', { where: { agency_id: chat.agency_id, provider_id: chat.provider_id }, columns: CARD_BOOKING_COLUMNS }),
  ])
  raw.sort(historyOrder)
  const fresh = raw.filter(isVisible(viewerOf(requireChatActor(session).role)))
  await markRead(chat, session.userId!, raw.at(-1))
  const cards: CardContext = { states: new Map(pair.map(row => [row.booking_id, stateOf(row)])), madeFrom: new Map(pair.filter(row => row.source_request_message_id).map(row => [row.source_request_message_id, row.booking_id])) }
  const context = await pageContext(fresh, cards)
  const result: ChatUpdates = {
    chat_session_id: chat.chat_session_id,
    chat_status: chat.status as 'Active' | 'Closed',
    message_history: fresh.map(message => historyItem(message, context)),
    card_states: Object.fromEntries(cards.states),
    request_bookings: Object.fromEntries(cards.madeFrom),
    poll_cursor: serverCursor(at, fresh.at(-1)?.message_id ?? cursor.split('~')[1]),
  }
  if (chat.status === 'Closed') {
    result.closed_at = chat.closed_at
    result.closed_by_name = (await fullName(chat.closed_by))
  }
  return result
}

export const CLOSE_REASON_MAX_CODE_POINTS = 500 // spec-IAC #30
export const CLOSE_SUCCESS_MESSAGE = 'Đã đóng hội thoại. Lịch sử vẫn được lưu; lần trao đổi sau sẽ mở hội thoại mới.' // #32

/**
 * F-CHAT-04 Close Chat (FR-004, BR-019, BR-020, BR-021, spec-IAC #29–#31, #37, #38): either participant;
 * Active → Closed with closed_at / closed_by; one audit_logs row with the optional reason; no message,
 * no unread change. closed_at is never earlier than the latest message (schema chat_message_not_closed).
 */
export async function closeChat(
  session: SessionContext,
  chatSessionId: string,
  input: { closeReason?: unknown },
  // afterStatusCheck is a test-only seam between the Active check and the write (lesson #13).
  options: { now?: Clock; afterStatusCheck?: () => Promise<void> } = {},
) {
  return withChatWriteLock({ chatSessionId }, async()=>{
  await requireParticipant(session, chatSessionId)
  const userId = session.userId!
  if (input.closeReason !== undefined && input.closeReason !== null && typeof input.closeReason !== 'string') {
    throw new ChatError('VALIDATION_ERROR', 'close_reason must be text')
  }
  const reason = typeof input.closeReason === 'string' ? input.closeReason.trim() : ''
  if (codePoints(reason) > CLOSE_REASON_MAX_CODE_POINTS) {
    throw new ChatError('VALIDATION_ERROR', `close_reason is longer than ${CLOSE_REASON_MAX_CODE_POINTS} characters`)
  }
  {
    const current = (await demoRepository().where('chat_sessions', { chat_session_id: chatSessionId }))[0]!
    if (current.status !== 'Active') throw new ChatError('CHAT_CLOSED', 'This Chat is already closed')
    if (options.afterStatusCheck) await options.afterStatusCheck()
    const now = (options.now ?? systemClock)().getTime()
    const latest = (await orderedMessages(chatSessionId)).at(-1)
    const closedAt = new Date(Math.max(now, latest ? Date.parse(latest.sent_at) : now)).toISOString()
    const change: Record<string, string> = { from: 'Active', to: 'Closed' }
    if (reason) change.close_reason = reason
    ;(await demoRepository().applyBatch([
      { table: 'chat_sessions', where: { chat_session_id: chatSessionId }, changes: { status: 'Closed', closed_at: closedAt, closed_by: userId } },
      {
        table: 'audit_logs',
        row: {
          audit_id: randomUUID(), actor_user_id: userId, action: 'chat.close', target_type: 'chat_session',
          target_id: chatSessionId, occurred_at: closedAt, change_or_result: JSON.stringify(change),
        },
      },
    ]))
    return {
      chat_session_id: chatSessionId, chat_status: 'Closed' as const, closed_at: closedAt, closed_by: userId,
      success_message: CLOSE_SUCCESS_MESSAGE,
    }
  }
  })
}

export interface AttachmentOutput {
  attachment_id: string
  file_name: string
  file_type: string
  file_size: number
}

/**
 * F-CHAT-05 send attachments (FR-005, BR-003, BR-008–BR-010, BR-021, spec-IAC #39, #41–#47):
 * authorize → validate every file → write the files → lock: re-check Active, write one Attachment
 * message with its stored_files / chat_attachments rows in one batch. Any failure after the files were
 * written removes them, so a refused or failed action leaves nothing (#46).
 */
export async function sendAttachments(
  session: SessionContext,
  chatSessionId: string,
  files: readonly IncomingFile[],
  // Test-only seams (lesson #13): afterFilesWritten pauses between the file write and the lock;
  // failRecords runs inside the lock right before the record write.
  options: { now?: Clock; afterFilesWritten?: () => Promise<void>; failRecords?: () => void } = {},
): Promise<{ message_id: string; attachments: AttachmentOutput[]; sent_at: string }> {
  const chat = (await requireParticipant(session, chatSessionId))
  const senderUserId = session.userId!
  validateBatch(files)
  const store = chatFileStore()
  const planned = files.map(file => ({ file, fileId: randomUUID(), attachmentId: randomUUID(), fileType: classifyFile(file.name)! }))
  const written: string[] = []
  try {
    for (const item of planned) {
      await store.write(item.fileId, item.file.bytes)
      written.push(item.fileId)
    }
    if (options.afterFilesWritten) await options.afterFilesWritten()
    return await withChatWriteLock({ chatSessionId }, async () => {
      const current = (await demoRepository().where('chat_sessions', { chat_session_id: chatSessionId }))[0]!
      if (current.status !== 'Active') throw new ChatError('CHAT_CLOSED', 'This Chat is closed; start a new Chat to continue')
      const sentAt = (await nextSentAt(chatSessionId, (options.now ?? systemClock)().toISOString()))
      const message: DemoRow = {
        message_id: randomUUID(), chat_session_id: chatSessionId, sender_user_id: senderUserId, text: '',
        message_kind: 'Attachment', experience_id: current.experience_id, quote_request_id: current.quote_request_id,
        booking_id: current.booking_id, sent_at: sentAt,
      }
      const rows: BatchOperation[] = planned.flatMap((item): BatchOperation[] => [
        {
          table: 'stored_files',
          row: {
            file_id: item.fileId, storage_key: storageKeyOf(item.fileId), file_name: item.file.name, media_type: item.fileType,
            file_size_bytes: String(item.file.size), width_px: '', height_px: '', uploaded_by: senderUserId, created_at: sentAt,
          },
        },
        {
          table: 'chat_attachments',
          row: { attachment_id: item.attachmentId, message_id: message.message_id, file_id: item.fileId, uploaded_by: senderUserId, created_at: sentAt },
        },
      ])
      if (options.failRecords) options.failRecords()
      ;(await demoRepository().applyBatch([...(await messageOperations(chatSessionId, message, (await recipientOf(chat, senderUserId)))), ...rows]))
      return {
        message_id: message.message_id,
        attachments: planned.map(item => ({ attachment_id: item.attachmentId, file_name: item.file.name, file_type: item.fileType, file_size: item.file.size })),
        sent_at: sentAt,
      }
    })
  } catch (error) {
    for (const fileId of written) await store.remove(fileId)
    throw error
  }
}

/**
 * F-CHAT-05 download (BR-011, BR-020, spec-IAC #40): participants only, Active or Closed Chat; an
 * attachment outside this Chat answers like an unknown one (403, #27); no stored content → 404.
 */
export async function readAttachment(session: SessionContext, chatSessionId: string, attachmentId: string) {
  ;(await requireParticipant(session, chatSessionId))
  const repository = demoRepository()
  const link = (await repository.where('chat_attachments', { attachment_id: attachmentId }))[0]
  const message = link && (await repository.where('chat_messages', { message_id: link.message_id }))[0]
  if (!link || !message || message.chat_session_id !== chatSessionId) throw new ChatError('FORBIDDEN', 'Chat access denied')
  const stored = (await repository.where('stored_files', { file_id: link.file_id }))[0]
  const bytes = stored ? await chatFileStore().read(stored.file_id) : null
  if (!stored || !bytes) throw new ChatError('NOT_FOUND', SEED_FILE_MISSING)
  return { file_name: stored.file_name, file_type: stored.media_type, bytes }
}
