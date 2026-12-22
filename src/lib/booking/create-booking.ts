import { randomUUID } from 'node:crypto'
import { toSessionContext, type SessionLike } from '../auth/session'
import { demoRepository } from '../db/application-store'
import type { DemoRow } from '../demo/types'
import { hanoiTimestamp, systemClock, type Clock } from './clock'
import { findConflict } from './conflicts'
import { groupPrice, rulesOf } from './group-price'
import { termsOfExperience } from './booking-terms'
import { parsePriceFields } from './agreed-price'
import { assertSlotAndCapacity } from './slot-rules'
import { parseBookingRequest } from './request-card'
import { bookingEventOperations } from './booking-events'
import { expireDueHoldsLocked } from './expire-holds'
import { TOO_CLOSE_TO_HOLD, holdEndsAt } from '../provider/hold-hours'
import { fitsOperatingHours } from './operating-hours'
import { withBookingLocks } from './write-lock'

// F-SCHED-03 Create Booking (spec-BKG US-4). Contract: specs/004-bkg-core/contracts/create-booking-api.md

export type BookingErrorCode =
  | 'VALIDATION_ERROR'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'PROVIDER_NOT_ELIGIBLE'
  | 'AGENCY_NOT_ELIGIBLE'
  | 'SLOT_UNAVAILABLE'
  | 'BOOKING_TERMINAL'
  | 'INVALID_TRANSITION'
  | 'REQUEST_USED'

const STATUS_BY_CODE: Record<BookingErrorCode, number> = {
  VALIDATION_ERROR: 400,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  PROVIDER_NOT_ELIGIBLE: 409,
  AGENCY_NOT_ELIGIBLE: 409,
  SLOT_UNAVAILABLE: 409,
  BOOKING_TERMINAL: 409,
  INVALID_TRANSITION: 409,
  REQUEST_USED: 409,
}

export class BookingError extends Error {
  readonly statusCode: number

  constructor(public readonly code: BookingErrorCode, message: string) {
    super(message)
    this.name = 'BookingError'
    this.statusCode = STATUS_BY_CODE[code]
  }
}

export interface BookingConditions {
  notice_period: number
  cancellation_policy: Record<string, unknown>
}

export interface CreateBookingResult {
  booking_id: string
  status: 'On hold'
  created_at: string
  hold_expires_at: string
  public_schedule_block: { start_at: string; end_at: string; status: 'On hold' }
  private_schedule_synced: boolean
}

interface ValidInput {
  experience_id: string
  agency_id: string
  start: number
  duration: number
  group_size: number
  agreed_price: number | null
  /** price_per_guest + discount_percent: the total is computed from them once the guests are known. */
  price_fields: Record<string, unknown> | null
  conditions: BookingConditions
  source_chat_session_id: string
  request_message_id: string
  agreed_conditions: string
}

export const isPositiveInteger = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0
const isNonEmptyString = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0
const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function invalid(message: string): never {
  throw new BookingError('VALIDATION_ERROR', message)
}

// Only an authenticated Local Provider may open BKG134, and only for its own Provider (BR-001).
export async function canOpenCreateBooking(session: SessionLike, providerId: string): Promise<boolean> {
  const actor = (await toSessionContext(session))
  return actor.authenticated && actor.role === 'Local_Provider' && !!actor.providerId && actor.providerId === providerId
}

// Booking conditions prefilled as a snapshot of the Experience (BR-020, OQ #9).
export function bookingConditionsFromExperience(experience: DemoRow): BookingConditions {
  return {
    notice_period: Number(experience.notice_period_hours),
    cancellation_policy: JSON.parse(experience.cancellation_policy) as Record<string, unknown>,
  }
}

export function validateConditions(value: unknown): BookingConditions {
  // Same shape as the schema's booking_conditions_chk (#42).
  if (!isPlainObject(value)) invalid('booking_conditions is required')
  const notice = value.notice_period
  if (!Number.isInteger(notice) || (notice as number) < 0) invalid('notice_period must be an integer >= 0')
  const policy = value.cancellation_policy
  if (!isPlainObject(policy) || Object.keys(policy).length === 0) invalid('cancellation_policy must be a non-empty object')
  return { notice_period: notice as number, cancellation_policy: policy }
}

function validateInput(input: Record<string, unknown>): ValidInput {
  if (!isNonEmptyString(input.experience_id)) invalid('experience_id is required')
  if (!isNonEmptyString(input.agency_id)) invalid('agency_id is required')
  const start = typeof input.start_at === 'string' ? Date.parse(input.start_at) : NaN
  if (!Number.isFinite(start)) invalid('start_at must be a date-time')
  // Any duration > 0 is accepted; it need not equal the Experience's duration (#38).
  if (!isPositiveInteger(input.duration)) invalid('duration must be an integer > 0')
  if (!isPositiveInteger(input.group_size)) invalid('group_size must be an integer > 0')
  // Omitted: the server prices the Booking from the Experience list price and Group Discount (screen 35 does not edit it).
  const price = input.agreed_price
  // Xưởng B #3: price_per_guest + discount_percent replace the client total; the shape is checked here, the total is computed below.
  const priceFields = input.price_per_guest !== undefined || input.discount_percent !== undefined ? input : null
  if (priceFields) {
    const parsed = parsePriceFields(input, input.group_size as number)
    if (parsed && 'error' in parsed) invalid(parsed.error)
  }
  if (price !== undefined && price !== null && (typeof price !== 'number' || !Number.isFinite(price) || price <= 0)) invalid('agreed_price must be > 0')
  const requestId = input.request_message_id
  if (requestId !== undefined && requestId !== null && typeof requestId !== 'string') invalid('request_message_id must be an ID')
  const conditionsText = typeof input.agreed_conditions === 'string' ? input.agreed_conditions.trim() : ''
  if ([...conditionsText].length > 1000) invalid('agreed_conditions is longer than 1000 characters')
  const chat = input.source_chat_session_id
  if (chat !== undefined && chat !== null && typeof chat !== 'string') invalid('source_chat_session_id must be an ID')
  return {
    experience_id: input.experience_id,
    agency_id: input.agency_id,
    start,
    duration: input.duration,
    group_size: input.group_size,
    agreed_price: typeof price === 'number' ? price : null,
    price_fields: priceFields,
    conditions: validateConditions(input.booking_conditions),
    source_chat_session_id: chat ?? '',
    request_message_id: typeof requestId === 'string' ? requestId : '',
    agreed_conditions: conditionsText,
  }
}

export async function createBooking(
  session: SessionLike,
  input: Record<string, unknown>,
  // afterConflictCheck is a test-only seam: an async pause between the check and the write
  // (tests/unit/bkg-race-pause.test.ts).
  options: { now?: Clock; afterConflictCheck?: () => Promise<void> } = {},
): Promise<CreateBookingResult> {
  // BR-001: only a Local Provider controls the Booking lifecycle.
  const actor = (await toSessionContext(session))
  if (!actor.authenticated || actor.role !== 'Local_Provider' || !actor.providerId || !actor.userId) {
    throw new BookingError('FORBIDDEN', 'Only a Local Provider can create a Booking')
  }
  const { providerId, userId } = actor
  const request = validateInput(input)
  const repository = demoRepository()

  const experience = (await repository.where('experiences', { experience_id: request.experience_id }))[0]
  if (!experience) throw new BookingError('NOT_FOUND', 'Experience not found')
  if (experience.provider_id !== providerId) throw new BookingError('FORBIDDEN', 'The Experience belongs to another Provider')

  // BR-018 and #37: active, Verified Provider and an unarchived Experience.
  const provider = (await repository.where('provider_profiles', { provider_id: providerId }))[0]
  const providerUser = provider && (await repository.where('user_accounts', { user_id: provider.user_id }))[0]
  if (!provider || provider.verification_status !== 'Verified' || providerUser?.account_status !== 'Active') {
    throw new BookingError('PROVIDER_NOT_ELIGIBLE', 'The Provider must be Verified and active')
  }
  if (experience.archived_at) throw new BookingError('PROVIDER_NOT_ELIGIBLE', 'The Experience is archived')

  // #39: the selected Agency's account must be Approved.
  const agency = (await repository.where('agency_profiles', { agency_id: request.agency_id }))[0]
  if (!agency) throw new BookingError('NOT_FOUND', 'Agency not found')
  const agencyUser = (await repository.where('user_accounts', { user_id: agency.user_id }))[0]
  if (agencyUser?.account_status !== 'Approved') throw new BookingError('AGENCY_NOT_ELIGIBLE', 'The Agency account is not Approved')

  // Xưởng H8 (decision 08/12): any Approved Agency can be booked, with or without a chat; a request card (below) still needs a chat of the pair.

  // Screen 35 (UI v3): the request note of 04/24 is copied to bookings.note.
  // H19 C: the request must be a request card sent to THIS workshop (else FORBIDDEN), its company and experience must be the ones
  // sent (the form shows them read-only, the server does not trust that), and it must not have a booking yet (checked again
  // under the provider lock below; bookings_source_request_uq is the last guard).
  let requestNote = ''
  let requestChat: DemoRow | undefined
  if (request.request_message_id) {
    const message = (await repository.where('chat_messages', { message_id: request.request_message_id, message_kind: 'Quote Request' }))[0]
    const card = message ? parseBookingRequest(message.text) : null
    const chat = card ? (await repository.where('chat_sessions', { chat_session_id: message.chat_session_id }))[0] : undefined
    if (!card || !chat) invalid('request_message_id is not a booking request')
    if (chat.provider_id !== providerId) throw new BookingError('FORBIDDEN', 'The request was sent to another Provider')
    if (chat.agency_id !== request.agency_id) invalid('agency_id is not the company of the request')
    if (card.experience_id !== request.experience_id) invalid('experience_id is not the experience of the request')
    requestNote = card.note
    requestChat = chat
  }
  // FR-003 source_chat_session_id: the chat the booking was opened from (the admin funnel counts it). The chat of the request card wins
  // over the one sent; a Closed chat or a chat of another pair is not linked (#13, #56), the booking itself is still created.
  const sourceChatId = requestChat?.chat_session_id ?? request.source_chat_session_id
  const sourceChat = requestChat ?? (sourceChatId ? (await repository.where('chat_sessions', { chat_session_id: sourceChatId }))[0] : undefined)
  const linkable = !sourceChat || (sourceChat.status === 'Active' && sourceChat.agency_id === request.agency_id && sourceChat.provider_id === providerId)
  // List price with the Group Discount when no price is given.
  const ruleRows = await repository.where('experience_discount_rules', { experience_id: request.experience_id })
  const rules = rulesOf(ruleRows, request.experience_id)
  const computed = request.price_fields ? parsePriceFields(request.price_fields, request.group_size) : null
  const agreedPrice = computed && 'total' in computed ? computed.total : request.agreed_price ?? groupPrice(Number(experience.price_per_person), request.group_size, rules).total

  // OQ #7: group_size must not exceed the Experience's max_participants.
  if (request.group_size > Number(experience.max_participants)) invalid('group_size exceeds max_participants')

  const now = (options.now ?? systemClock)().getTime()
  // Xưởng B #4: a start that already passed is never bookable (the screen shows the same note under "Ngày").
  if (request.start <= now) throw new BookingError('SLOT_UNAVAILABLE', 'Slot Unavailable: the start time is in the past')
  // H27: hold = min(now + HOLD_HOURS, start − 24 h), lib/provider/hold-hours.ts; no hold for a slot starting within 24 h (the form locks those slots too).
  const holdEnd = holdEndsAt(now, request.start)
  if (holdEnd === null) throw new BookingError('SLOT_UNAVAILABLE', TOO_CLOSE_TO_HOLD)
  const startAt = hanoiTimestamp(request.start)
  const endAt = hanoiTimestamp(request.start + request.duration * 60_000) // BR-020

  // Check + write run inside this lock; tests/unit/bkg-race-pause.test.ts proves it with an
  // async pause between findConflict and applyBatch (AC-BKG-RACE, build-log §4).
  return (await withBookingLocks({ providerId, agencyId: request.agency_id, dueAt: new Date(now) }, async () => {
    // #50, analyze M2: expire due holds first, so an expired hold no longer blocks this slot.
    ;(await expireDueHoldsLocked(new Date(now), providerId))
    // FR-003: atomic re-check against operating hours and On hold/Booked Bookings (BR-005, AC-BKG-RACE).
    const hours = (await repository.where('provider_operating_hours', { provider_id: providerId }))
      .map(row => ({ weekday: row.weekday, local_start: row.local_start, local_end: row.local_end }))
    if (!fitsOperatingHours(hours, startAt, endAt)) {
      throw new BookingError('SLOT_UNAVAILABLE', 'Slot Unavailable: outside the Provider operating hours')
    }
    if (findConflict((await repository.where('bookings', { provider_id: providerId })), providerId, startAt, endAt)) {
      throw new BookingError('SLOT_UNAVAILABLE', 'Slot Unavailable: the time overlaps another Booking')
    }
    // Slot + capacity inside the same transaction (UI v3 decision #7), shared with the edit.
    const lockedExperience = (await repository.where('experiences', { experience_id: request.experience_id }))[0] ?? experience
    await assertSlotAndCapacity(repository, { experience: lockedExperience, startAt, endAt, groupSize: request.group_size })
    if (options.afterConflictCheck) await options.afterConflictCheck()
    if (request.request_message_id && (await repository.where('bookings', { source_request_message_id: request.request_message_id }))[0]) {
      throw new BookingError('REQUEST_USED', 'A booking was already made from this request')
    }

    const bookingId = randomUUID()
    const createdAt = hanoiTimestamp(now)
    const holdExpiresAt = hanoiTimestamp(holdEnd) // spec-BKG BR-004 / AC-BKG-HOLD-SHORT: capped at start − 24 h (H27)
    const booking: DemoRow = {
      booking_id: bookingId,
      agency_id: request.agency_id,
      provider_id: providerId,
      experience_id: request.experience_id,
      source_chat_session_id: linkable ? sourceChatId : '',
      start_at: startAt,
      duration_minutes: String(request.duration),
      group_size: String(request.group_size),
      agreed_price_total: agreedPrice.toFixed(2),
      // H17: the Booking keeps its own price, Group Discount rules and address (booking-terms.ts), so a later Experience edit does not change it.
      conditions_snapshot: JSON.stringify({
        notice_period_hours: request.conditions.notice_period,
        cancellation_policy: request.conditions.cancellation_policy,
        ...termsOfExperience(lockedExperience, ruleRows, request.experience_id),
      }),
      status: 'On hold', // BR-003
      created_at: createdAt,
      updated_at: createdAt,
      hold_expires_at: holdExpiresAt,
      end_at: endAt,
      arrival_at: '',
      policy_agreed_at: createdAt,
      policy_agreed_by: userId,
      ...(requestNote ? { note: requestNote } : {}),
      ...(request.agreed_conditions ? { agreed_conditions: request.agreed_conditions } : {}),
      ...(request.request_message_id ? { source_request_message_id: request.request_message_id } : {}), // H19 C
    }
    const history: DemoRow = {
      history_id: randomUUID(),
      booking_id: bookingId,
      from_status: '',
      to_status: 'On hold',
      changed_by: userId,
      changed_at: createdAt,
      reason: '',
    }
    // BR-019: Booking, its initial history and (H19) the "created" chat message in one persist; the message comes after the
    // booking row (chat_messages.booking_id is not a deferrable foreign key).
    ;(await repository.applyBatch([
      { table: 'bookings', row: booking },
      { table: 'booking_status_history', row: history },
      ...(await bookingEventOperations({ booking, event: 'created', actorUserId: userId, at: createdAt })),
    ]))

    return {
      booking_id: bookingId,
      status: 'On hold',
      created_at: createdAt,
      hold_expires_at: holdExpiresAt,
      // BR-009: the public block exposes only time and status.
      public_schedule_block: { start_at: startAt, end_at: endAt, status: 'On hold' },
      // #36: the Agency schedule is derived from bookings, so it is current as soon as this persists.
      private_schedule_synced: true,
    }
  }))
}
