// H16 part B (Entry 165): name above the first message and avatar beside the last message of each run of the counterpart, same day.
// A "bubble" is a User Text, an Attachment, or a Quote Request whose text is not a booking-request card (it is drawn as a normal bubble).
// Own = sender_user_id equals the viewer; system messages have no sender_user_id.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { avatarIds, isTextBubble, senderLabelIds } from '@/app/messages/message-view'
import { encodeBookingRequest } from '@/lib/booking/request-card'
import { groupByDay } from '@/app/messages/chat-view'

const ME = 'user-me'
const OTHER = 'user-other'
const THIRD = 'user-third'
const card = encodeBookingRequest({ experience_id: 'e', experience_name: 'Nặn gốm', date: '2026-10-11', slot_start: '09:00', slot_end: '11:00', group_size: 4, note: '' })
const m = (id: string, sender: string, kind = 'User Text', text = 'xin chào', sent_at = '2026-09-25T10:00:00+07:00') =>
  ({ message_id: id, sender_user_id: sender, message_kind: kind, text, sent_at })
const SYSTEM = ''

describe('isTextBubble', () => {
  it('User Text and Attachment are bubbles', () => {
    expect(isTextBubble(m('1', OTHER))).toBe(true)
    expect(isTextBubble(m('1', OTHER, 'Attachment', ''))).toBe(true)
  })
  it('a Quote Request that is not a card is a bubble; a real card and a Booking Update are not', () => {
    expect(isTextBubble(m('1', OTHER, 'Quote Request', 'Nhờ tư vấn trải nghiệm'))).toBe(true)
    expect(isTextBubble(m('1', OTHER, 'Quote Request', card))).toBe(false)
    expect(isTextBubble(m('1', SYSTEM, 'Booking Update', 'Đặt chỗ đã được cập nhật.'))).toBe(false)
  })
})

describe('senderLabelIds / avatarIds by sender_user_id', () => {
  it('an unparseable Quote Request gets the name when first of its run and the avatar when last', () => {
    const items = [m('1', OTHER, 'Quote Request', 'Nhờ tư vấn'), m('2', ME)]
    expect([...senderLabelIds(items, ME)]).toEqual(['1'])
    expect([...avatarIds(items, ME)]).toEqual(['1'])
  })
  it('an unparseable Quote Request in the middle of a run neither breaks it nor takes the name or the avatar', () => {
    const items = [m('1', OTHER), m('2', OTHER, 'Quote Request', 'Nhờ tư vấn'), m('3', OTHER)]
    expect([...senderLabelIds(items, ME)]).toEqual(['1'])
    expect([...avatarIds(items, ME)]).toEqual(['3'])
  })
  it('a real request card, an own message, a system message or another sender ends a run', () => {
    const items = [m('1', OTHER), m('2', OTHER, 'Quote Request', card), m('3', OTHER), m('4', ME), m('5', OTHER), m('6', SYSTEM, 'Booking Update'), m('7', OTHER), m('8', THIRD), m('9', THIRD)]
    expect([...senderLabelIds(items, ME)]).toEqual(['1', '3', '5', '7', '8'])
    expect([...avatarIds(items, ME)]).toEqual(['1', '3', '5', '7', '9'])
  })
  it('the run is by user id, not by display name (two senders may share a name)', () => {
    const items = [{ ...m('1', OTHER), sender_name: 'Minh' }, { ...m('2', THIRD), sender_name: 'Minh' }]
    expect([...senderLabelIds(items, ME)]).toEqual(['1', '2'])
  })
  it('a day line always breaks the run: each Hanoi day is grouped on its own', () => {
    const all = [m('1', OTHER, 'User Text', 'a', '2026-09-25T10:00:00+07:00'), m('2', OTHER, 'User Text', 'b', '2026-10-11T09:00:00+07:00'), m('3', OTHER, 'User Text', 'c', '2026-10-11T09:05:00+07:00')]
    const days = groupByDay(all, new Date('2026-12-01T09:00:00+07:00'))
    expect(days.map(day => [...senderLabelIds(day.items, ME)])).toEqual([['1'], ['2']])
    expect(days.map(day => [...avatarIds(day.items, ME)])).toEqual([['1'], ['3']])
  })
})

describe('messages page', () => {
  const page = readFileSync('src/app/messages/page.tsx', 'utf8')
  it('own message is decided by sender_user_id, not by comparing names', () => {
    expect(page).not.toContain('sender_name !== selected.participant_name')
    expect(page).toContain('sender_user_id === session.userId')
    expect(page).toContain('senderLabelIds(group.items, session.userId')
  })
  it('an unparseable Quote Request is drawn through the same bubble rule', () => {
    expect(page).toContain('isTextBubble(')
  })
})
