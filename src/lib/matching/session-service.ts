import { MessageTextSchema } from '@/lib/matching/types'
import { randomUUID } from 'node:crypto'
import { demoRepository } from '@/lib/db/application-store'
import { matchingKey } from '@/lib/db/lock-keys'

export interface MatchingSession {
  matching_session_id: string
  session_id: string
  agency_id: string
  started_at: Date
  last_activity_at: Date
  status: 'active' | 'closed'
}

export interface ConversationMessage {
  message_id: string
  session_id: string
  sender: 'Agency' | 'Assistant' | string
  text: string
  sent_at: string
}

export async function createMatchingSession(
  input: string | { agencyId: string }
): Promise<MatchingSession> {
  const agencyId = typeof input === 'string' ? input : input.agencyId
  const id = randomUUID()
  const now = new Date()

  const session: MatchingSession = {
    matching_session_id: id,
    session_id: id,
    agency_id: agencyId,
    started_at: now,
    last_activity_at: now,
    status: 'active',
  }

  ;(await demoRepository().insert('matching_sessions', {
    matching_session_id: id,
    agency_id: agencyId,
    conversation_context: '{}',
    started_at: now.toISOString(),
    last_activity_at: now.toISOString(),
    status: 'active',
  }))

  return session
}

export async function getMatchingSession(sessionId: string): Promise<MatchingSession | null> {
  // Egress round 7: one row by key, without conversation_context (loadConversationState reads that column on its own).
  const row = (await demoRepository().findBy('matching_sessions', { matching_session_id: sessionId }, ['matching_session_id', 'agency_id', 'started_at', 'last_activity_at', 'status']))
  if (!row) return null
  return {
    matching_session_id: row.matching_session_id,
    session_id: row.matching_session_id,
    agency_id: row.agency_id,
    started_at: new Date(row.started_at),
    last_activity_at: new Date(row.last_activity_at),
    status: row.status === 'closed' ? 'closed' : 'active',
  }
}

export async function addMessage(
  sessionId: string,
  sender: string,
  text: string
): Promise<ConversationMessage> {
  return demoRepository().atomic([matchingKey(sessionId)],async()=>{

  const parseResult = MessageTextSchema.safeParse(text)
  if (!parseResult.success) {
    throw new Error('Message text invalid: must be between 1 and 2000 characters.')
  }

  const repository = demoRepository()
  const session = (await repository.findBy('matching_sessions', { matching_session_id: sessionId }, ['matching_session_id']))
  if (!session) throw new Error('Matching session not found')
  const now = new Date().toISOString()
  ;(await repository.updateWhere('matching_sessions', { matching_session_id: sessionId }, { last_activity_at: now }))

  const message: ConversationMessage = {
    message_id: randomUUID(),
    session_id: sessionId,
    sender,
    text,
    sent_at: now,
  }
  ;(await repository.insert('matching_messages', {
    message_id: message.message_id,
    matching_session_id: sessionId,
    sender,
    text,
    sent_at: now,
  }))

  return message

  })
}

export async function getMessages(sessionId: string): Promise<ConversationMessage[]> {
  return (await demoRepository().where('matching_messages', { matching_session_id: sessionId }))
    .sort((a, b) => a.sent_at.localeCompare(b.sent_at))
    .map(row => ({
      message_id: row.message_id,
      session_id: row.matching_session_id,
      sender: row.sender,
      text: row.text,
      sent_at: row.sent_at,
    }))
}

export interface MatchingSessionSummary {
  session_id: string
  title: string
  started_at: string
  last_activity_at: string
}

/**
 * Screen 22 history: the company's own sessions with at least one Agency message, newest first (read-only).
 * Egress round 6: light columns of the company's sessions (never conversation_context) and, in SQL, only the first Agency
 * message of each of them (firstAgencyMessages): no message of another company leaves the database.
 */
export async function listMatchingSessions(agencyId: string, limit = 20): Promise<MatchingSessionSummary[]> {
  const repository = demoRepository()
  const sessions = (await repository.select('matching_sessions', { where: { agency_id: agencyId }, columns: ['matching_session_id', 'started_at', 'last_activity_at'] }))
  const first = await repository.firstAgencyMessages!(sessions.map(row => row.matching_session_id))
  const firstText = new Map(first.map(row => [row.matching_session_id, { sent_at: row.sent_at, text: row.text }]))
  return sessions
    .filter(row => firstText.has(row.matching_session_id))
    .sort((a, b) => Date.parse(b.last_activity_at) - Date.parse(a.last_activity_at))
    .slice(0, limit)
    .map(row => ({
      session_id: row.matching_session_id,
      title: firstText.get(row.matching_session_id)!.text,
      started_at: row.started_at,
      last_activity_at: row.last_activity_at,
    }))
}

// One message of a matching session is handled at a time: each turn reads the conversation state,
// calls the model and writes the state back, so two overlapping turns would overwrite each other.
const matchingSessionWriteQueues = new Map<string, Promise<void>>()

export async function withMatchingSessionWriteLock<T>(
  sessionId: string,
  operation: () => Promise<T>
): Promise<T> {
  const previous = matchingSessionWriteQueues.get(sessionId) ?? Promise.resolve()
  let release!: () => void
  const current = new Promise<void>(resolve => { release = resolve })
  matchingSessionWriteQueues.set(sessionId, current)
  await previous
  try {
    return await operation()
  } finally {
    release()
    if (matchingSessionWriteQueues.get(sessionId) === current) matchingSessionWriteQueues.delete(sessionId)
  }
}
