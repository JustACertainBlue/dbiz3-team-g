import type { SessionContext } from '@/lib/auth/session'
import { demoRepository } from '@/lib/db/application-store'
import type { DemoRow } from '@/lib/demo/types'
import { isParticipant, requireChatActor, type ChatActor } from '@/lib/iac/chat-access'
import { ATTACHMENT_PREVIEW_PREFIX, type ChatListEntry } from '@/lib/iac/chat-service'
import { parseBookingRequest, requestPreview } from '@/lib/booking/request-card'
import { eventPreview, eventVisibleTo, parseBookingEvent, type Viewer } from '@/lib/booking/booking-event-card'

// Egress round 5 oracle: listChats as it was on main 0fb92385 (every message of every chat read to find the last one),
// copied so the tests can compare the new reads with "the old way". Reads only; never used by the app.
const PREVIEW_CODE_POINTS = 120

const orderedMessages = async (chatSessionId: string) => (await demoRepository().where('chat_messages', { chat_session_id: chatSessionId }))
  .sort((a, b) => (Date.parse(a.sent_at) - Date.parse(b.sent_at)) || a.message_id.localeCompare(b.message_id))
const fullName = async (userId: string) => (await demoRepository().where('user_accounts', { user_id: userId }))[0]?.full_name ?? ''
const viewerOf = (role: ChatActor['role']): Viewer => role === 'Tour_Agency' ? 'agency' : 'provider'
const isVisible = (viewer: Viewer) => (message: DemoRow) => {
  if (message.message_kind !== 'Booking Update') return true
  const event = parseBookingEvent(message.text)
  return event !== null && eventVisibleTo(event.event, viewer)
}

async function counterpart(actor: ChatActor, chat: DemoRow) {
  const repository = demoRepository()
  if (actor.role === 'Tour_Agency') {
    const provider = (await repository.where('provider_profiles', { provider_id: chat.provider_id }))[0]
    const version = provider && (await repository.where('provider_profile_versions', { provider_id: provider.provider_id, version_no: provider.published_version_no }))[0]
    return { participant_name: await fullName(provider?.user_id ?? ''), organization: version?.business_name ?? '' }
  }
  const agency = (await repository.where('agency_profiles', { agency_id: chat.agency_id }))[0]
  return { participant_name: await fullName(agency?.user_id ?? ''), organization: agency?.company_name ?? '' }
}

async function previewOf(message: DemoRow, actor: ChatActor): Promise<string | undefined> {
  const request = message.message_kind === 'Quote Request' ? parseBookingRequest(message.text) : null
  if (request) return requestPreview(request)
  const event = message.message_kind === 'Booking Update' ? parseBookingEvent(message.text) : null
  if (event) return eventPreview(event, actor.role === 'Tour_Agency' ? 'agency' : 'provider')
  if (message.text) return message.text
  const repository = demoRepository()
  const names = await Promise.all((await repository.where('chat_attachments', { message_id: message.message_id })).map(async row => (row.file_id ? (await repository.where('stored_files', { file_id: row.file_id }))[0]?.file_name : '') ?? ''))
  return names.length ? `${ATTACHMENT_PREVIEW_PREFIX}${names.join(', ')}` : undefined
}

export async function oldListChats(session: SessionContext): Promise<ChatListEntry[]> {
  const actor = requireChatActor(session)
  const repository = demoRepository()
  const activity = (chat: DemoRow) => Date.parse(chat.last_message_at || chat.started_at)
  const chatIds = [...new Set((await repository.where('chat_participants', { user_id: actor.userId })).map(row => row.chat_session_id))]
  const candidates = chatIds.length ? await repository.where('chat_sessions', { chat_session_id: chatIds }) : []
  const kept: DemoRow[] = []
  for (const chat of candidates) if (await isParticipant(actor, chat)) kept.push(chat)
  return Promise.all(kept
    .sort((a, b) => (activity(b) - activity(a)) || a.chat_session_id.localeCompare(b.chat_session_id))
    .map(async chat => {
      const latest = (await orderedMessages(chat.chat_session_id)).filter(isVisible(viewerOf(actor.role))).at(-1)
      const own = (await repository.where('chat_participants', { chat_session_id: chat.chat_session_id, user_id: actor.userId }))[0]
      const entry: ChatListEntry = {
        chat_session_id: chat.chat_session_id,
        chat_status: chat.status as 'Active' | 'Closed',
        ...(await counterpart(actor, chat)),
        experience_name: chat.experience_id ? (await repository.where('experiences', { experience_id: chat.experience_id }))[0]?.name ?? '' : '',
        experience_id: chat.experience_id || '',
        unread_count: Number(own?.unread_count || 0),
      }
      const preview = latest && (await previewOf(latest, actor))
      if (preview) entry.last_message_preview = [...preview].slice(0, PREVIEW_CODE_POINTS).join('')
      if (latest) { entry.last_message_mine = !!latest.sender_user_id && latest.sender_user_id === actor.userId; entry.last_message_kind = latest.message_kind }
      if (chat.last_message_at) entry.last_message_at = chat.last_message_at
      return entry
    }))
}
