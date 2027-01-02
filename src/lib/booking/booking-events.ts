import { createHash } from 'node:crypto'
import { demoRepository } from '../db/application-store'
import type { BatchOperation, DemoRow } from '../demo/types'
import { findActivePairChat, newPairChatOperations, nextSentAt, pairUserIds } from '../iac/chat-pairs'
import { hanoiClock } from '../time/hanoi-time'
import { encodeBookingEvent, eventVisibleTo, type BookingEventChange, type BookingEventKind } from './booking-event-card'
import { snapshotTerms } from './booking-terms'

// H19 B (decision of Khánh Linh 12/12; deviation row 54 reverses row 44 of H6b): every booking event writes ONE chat message.
//  - Same unit of work: the caller appends these operations to the applyBatch that changes the booking, inside its
//    withBookingLocks plan, which already holds the pair key (provider → booking → pair). So the status and the message commit
//    together, and two writers of the pair can never open two Active chats.
//  - One message per event: the message id is a UUID v5 of (booking_id, event, version). Before writing, the id is looked up by
//    key; a retry, a second press or a second expiry run finds it and writes nothing. The primary key is the last guard.
//    version: '1' for create / paid / booked / completed / cancelled / expired (each happens once: status moves one way,
//    paid only while paid_reported_at is empty); the audit_logs id for an edit (one audit row per real edit).
//  - Chat: the pair's Active chat; none (never chatted, or the chat was Closed) → a new Active chat, source 'Booking' (Q1).
//  - Unread: +1 for the other side, never for whoever caused it; the hold expiry has no author: +1 for both sides (Q2).
//    H23: the hold reminder has no author either, but is for the Tour Agency only: +1 for the agency, +0 for the workshop.
//    The payment reminder is the reverse: for the workshop only.
//  - Kind 'Booking Update' (allowed by chat_message_kind_chk; no schema change) with the JSON of booking-event-card.ts as text.
//    Old plain-text Booking Update rows stay hidden (chat-service.ts); nothing is written for bookings made before H19.

// RFC 4122 §4.3 name-based UUID (SHA-1, version 5). Namespace: a fixed random UUID of this feature.
const NAMESPACE = Buffer.from('6f1d2c3e9a8b4c7d8e2f1a0b3c4d5e6f', 'hex')
function uuidV5(name: string): string {
  const hash = createHash('sha1').update(NAMESPACE).update(name, 'utf8').digest()
  hash[6] = (hash[6] & 0x0f) | 0x50
  hash[8] = (hash[8] & 0x3f) | 0x80
  const hex = hash.subarray(0, 16).toString('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
}

export const bookingEventMessageId = (bookingId: string, event: BookingEventKind, version = '1') => uuidV5(`hab-booking-event|${bookingId}|${event}|${version}`)

export interface BookingEventInput {
  /** The booking AFTER the change (its new values). */
  booking: DemoRow
  event: BookingEventKind
  /** user_id of whoever caused the event; '' for the hold expiry. */
  actorUserId: string
  /** Event time (the booking's own +07:00 timestamp). */
  at: string
  version?: string
  reason?: string
  changes?: BookingEventChange[]
  paidAmount?: number
  refundPercent?: number
  refundAmount?: number
  beforeDeadline?: boolean
  /** The Agency reported the payment but the workshop never confirmed it. */
  paymentUnconfirmed?: boolean
}

async function providerName(providerId: string): Promise<string> {
  const repository = demoRepository()
  const provider = (await repository.where('provider_profiles', { provider_id: providerId }))[0]
  const version = provider && (await repository.where('provider_profile_versions', { provider_id: providerId, version_no: provider.published_version_no }))[0]
  return version?.business_name ?? ''
}

async function slotLabel(experienceId: string, startAt: string): Promise<string> {
  const clock = hanoiClock(startAt)
  const slots = await demoRepository().where('experience_slots', { experience_id: experienceId }).catch((): DemoRow[] => [])
  return slots.find(slot => String(slot.start_time ?? '').slice(0, 5) === clock)?.label ?? ''
}

function discountPercent(booking: DemoRow): number {
  const perGuest = snapshotTerms(booking.conditions_snapshot).price_per_person ?? 0
  const list = perGuest * Number(booking.group_size)
  const total = Number(booking.agreed_price_total)
  if (!(list > 0) || !(total < list)) return 0
  return Math.round((1 - total / list) * 100)
}

/** Operations that write the event's message (and open a chat when needed); [] when this event was written already. */
export async function bookingEventOperations(input: BookingEventInput): Promise<BatchOperation[]> {
  const { booking, event } = input
  const repository = demoRepository()
  const messageId = bookingEventMessageId(booking.booking_id, event, input.version)
  if ((await repository.where('chat_messages', { message_id: messageId }))[0]) return []

  const [experience, agency, provider, slot, users] = await Promise.all([
    repository.where('experiences', { experience_id: booking.experience_id }).then(rows => rows[0]),
    repository.where('agency_profiles', { agency_id: booking.agency_id }).then(rows => rows[0]),
    providerName(booking.provider_id),
    slotLabel(booking.experience_id, booking.start_at),
    pairUserIds(booking.agency_id, booking.provider_id),
  ])
  const text = encodeBookingEvent({
    event, booking_id: booking.booking_id, experience_name: experience?.name ?? '', agency_name: agency?.company_name ?? '', provider_name: provider,
    start_at: booking.start_at, end_at: booking.end_at, group_size: Number(booking.group_size), total: Number(booking.agreed_price_total),
    discount_percent: discountPercent(booking), hold_expires_at: booking.hold_expires_at, slot_label: slot,
    address: snapshotTerms(booking.conditions_snapshot).location_address ?? experience?.experience_location_address ?? '',
    reason: input.reason ?? '', changes: input.changes ?? [],
    ...(input.paidAmount !== undefined ? { paid_amount: input.paidAmount } : {}),
    ...(input.refundPercent !== undefined ? { refund_percent: input.refundPercent } : {}),
    ...(input.refundAmount !== undefined ? { refund_amount: input.refundAmount } : {}),
    ...(input.beforeDeadline !== undefined ? { before_deadline: input.beforeDeadline } : {}),
    ...(input.paymentUnconfirmed ? { payment_unconfirmed: true } : {}),
  })

  const system = !input.actorUserId
  const recipients = system
    ? [...(eventVisibleTo(event, 'agency') ? [users.agencyUserId] : []), ...(eventVisibleTo(event, 'provider') ? [users.providerUserId] : [])]
    : [input.actorUserId === users.providerUserId ? users.agencyUserId : users.providerUserId]
  const instant = new Date(Date.parse(input.at)).toISOString() // IAC sent_at format (issue #66)
  const message = (chatId: string, sentAt: string): DemoRow => ({
    message_id: messageId, chat_session_id: chatId, sender_user_id: input.actorUserId, text, message_kind: 'Booking Update',
    experience_id: booking.experience_id, quote_request_id: '', booking_id: booking.booking_id, sent_at: sentAt,
  })

  const active = await findActivePairChat(booking.agency_id, booking.provider_id)
  if (!active) {
    const unread = { agency: recipients.includes(users.agencyUserId) ? 1 : 0, provider: recipients.includes(users.providerUserId) ? 1 : 0 }
    const created = await newPairChatOperations({
      agencyId: booking.agency_id, providerId: booking.provider_id, source: 'Booking', at: instant,
      experienceId: booking.experience_id, bookingId: booking.booking_id, unread,
    })
    const [chatOperation, ...participants] = created.operations
    return [
      { ...chatOperation, row: { ...created.chat, last_message_at: instant } } as BatchOperation,
      ...participants,
      { table: 'chat_messages', row: message(created.chat.chat_session_id, instant) },
    ]
  }
  const chatId = active.chat_session_id
  const sentAt = await nextSentAt(chatId, instant)
  const operations: BatchOperation[] = [
    { table: 'chat_messages', row: message(chatId, sentAt) },
    { table: 'chat_sessions', where: { chat_session_id: chatId }, changes: { last_message_at: sentAt } },
  ]
  // +1 unread per recipient; a chat whose participant row is missing gets it (as the pre-H6b writer did).
  for (const userId of recipients) {
    const current = (await repository.where('chat_participants', { chat_session_id: chatId, user_id: userId }))[0]
    operations.push(current
      ? { table: 'chat_participants', where: { chat_session_id: chatId, user_id: userId }, changes: { unread_count: String(Number(current.unread_count || 0) + 1) } }
      : { table: 'chat_participants', row: { chat_session_id: chatId, user_id: userId, last_read_message_id: '', unread_count: '1' } })
  }
  return operations
}

/** "start|end" of a booking for the time line of an edit. */
export const timeValue = (startAt: string, endAt: string) => `${startAt}|${endAt}`
