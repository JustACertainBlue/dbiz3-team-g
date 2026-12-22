import { beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { createBooking } from '@/lib/booking/create-booking'
import { adminOverviewIn } from '@/lib/db/admin-overview'
import { encodeBookingRequest } from '@/lib/booking/request-card'
import CreateBookingForm from '@/app/provider/[providerId]/bookings/new/CreateBookingForm'
import CreateBookingPage from '@/app/provider/[providerId]/bookings/new/page'
import { addSlots } from '../helpers/slots'
import { AGENCY_CHAT, AGENCY_ID, AGENCY_USER, EXPERIENCE, PROVIDER_ID, PROVIDER_USER, closeChat, repo } from './iac-fixtures'

// FR-003 source_chat_session_id: a booking opened from a chat ("Tạo đặt chỗ" in the chat header, or a request card) keeps that chat,
// so the admin funnel (chats → bookings) counts it. The server links only an Active chat of the same company and workshop (#13, #56).
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }) }))
vi.mock('@/lib/auth/server-session', async () => ({ currentServerSession: async () => (await import('./iac-fixtures')).PROVIDER }))
;(globalThis as { React?: typeof React }).React = React

const provider = DEMO_IDENTITIES.provider
const now = () => new Date('2026-11-21T09:00:00+07:00')
const CHAT = 'source-chat', REQUEST = 'source-request'
const body = (extra: Record<string, unknown> = {}) => ({
  experience_id: EXPERIENCE, agency_id: AGENCY_ID, start_at: '2026-11-23T09:00:00+07:00', duration: 60, group_size: 10,
  booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } }, ...extra,
})
function seedChat() {
  repo().insert('chat_sessions', {
    chat_session_id: CHAT, agency_id: AGENCY_ID, provider_id: PROVIDER_ID, source: 'Explore', matching_session_id: '', experience_id: EXPERIENCE,
    quote_request_id: '', booking_id: '', status: 'Active', started_at: '2026-11-20T08:00:00.000Z', last_message_at: '2026-11-20T08:00:00.000Z', closed_at: '', closed_by: '',
  })
  for (const user of [AGENCY_USER, PROVIDER_USER]) repo().insert('chat_participants', { chat_session_id: CHAT, user_id: user, last_read_message_id: '', unread_count: '0' })
  repo().insert('chat_messages', {
    message_id: REQUEST, chat_session_id: CHAT, sender_user_id: AGENCY_USER, message_kind: 'Quote Request', experience_id: EXPERIENCE, quote_request_id: '', booking_id: '',
    sent_at: '2026-11-20T08:00:00.000Z',
    text: encodeBookingRequest({ experience_id: EXPERIENCE, experience_name: 'Nặn gốm', date: '2026-11-23', slot_start: '09:00', slot_end: '10:00', group_size: 10, note: '' }),
  })
}
const sourceOf = async (extra: Record<string, unknown>) => {
  const { booking_id: id } = await createBooking(provider, body(extra), { now })
  return repo().find('bookings', row => row.booking_id === id)!.source_chat_session_id
}

describe('FR-003 | the server links the booking to its chat', () => {
  beforeEach(() => { repo().reset(); addSlots(); seedChat() })

  it('from a request card: the chat of the request, also when the form does not send it', async () => {
    expect(await sourceOf({ request_message_id: REQUEST })).toBe(CHAT)
  })
  it('from a request card: the chat of the request wins over another chat sent with it', async () => {
    expect(await sourceOf({ request_message_id: REQUEST, source_chat_session_id: AGENCY_CHAT })).toBe(CHAT)
  })
  it('from the chat header: the chat that was open', async () => {
    expect(await sourceOf({ source_chat_session_id: CHAT })).toBe(CHAT)
  })
  it('a chat of another pair is not linked', async () => {
    expect(await sourceOf({ source_chat_session_id: AGENCY_CHAT })).toBe('')
  })
  it('a Closed chat is not linked, by chat or by request', async () => {
    closeChat(CHAT, PROVIDER_USER)
    expect(await sourceOf({ source_chat_session_id: CHAT })).toBe('')
    expect(await sourceOf({ request_message_id: REQUEST, start_at: '2026-11-30T09:00:00+07:00' })).toBe('')
  })
  it('a booking made directly has no chat, even when the pair has an Active one', async () => {
    expect(await sourceOf({})).toBe('')
  })
  it('the admin funnel counts the chat once it has a booking', async () => {
    const funnel = async () => (await adminOverviewIn(async name => repo().all(name as never), { from: '2026-11-01', to: '2026-11-30', today: '2026-11-21', providerIds: [PROVIDER_ID] })).funnel
    const before = await funnel()
    await sourceOf({ source_chat_session_id: CHAT })
    expect((await funnel()).withBooking).toBe(before.withBooking + 1)
  })
})

describe('Screen 35 | the page gives the form the chat it was opened from', () => {
  beforeEach(() => { repo().reset(); addSlots(); seedChat() })
  const formProps = async (searchParams: Record<string, string>) => {
    const page = await CreateBookingPage({ params: { providerId: PROVIDER_ID }, searchParams }) as React.ReactElement<{ children: React.ReactNode }>
    const form = React.Children.toArray(page.props.children).find(child => React.isValidElement(child) && child.type === CreateBookingForm) as React.ReactElement<{ sourceChatId?: string }>
    return form.props
  }
  it('?chat= of this workshop', async () => { expect((await formProps({ chat: CHAT })).sourceChatId).toBe(CHAT) })
  it('?chat= of another workshop, or no chat: nothing', async () => {
    expect((await formProps({ chat: AGENCY_CHAT })).sourceChatId).toBeUndefined()
    expect((await formProps({})).sourceChatId).toBeUndefined()
  })
})
