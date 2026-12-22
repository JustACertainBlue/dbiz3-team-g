// Cross-team test 20/12, round 3.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

describe('HC-11: a past day on the agency calendar looks disabled, even with a trip', () => {
  // Past days are rendered as <span aria-disabled="true"> whatever their trip colour (schedule/page.tsx).
  const css = readFileSync('src/app/agency/[agencyId]/schedule/schedule-v3.css', 'utf8')
  it('dims every disabled day cell, after the trip colours so it wins', () => {
    const rule = css.indexOf('.v3s-cell[aria-disabled="true"]{opacity:.45')
    expect(rule).toBeGreaterThan(-1)
    expect(rule).toBeGreaterThan(css.indexOf('.k-booked{'))
  })
})

import { incomingNewChat } from '@/app/messages/chat-view'

// BK-01 (sheet of Vũ Thư): the workshop has Tin nhắn open; a company that never wrote to it sends a booking request. The request
// opens a NEW Chat: the poll put it at the top of the list, but the screen stayed on the Chat already open, so the request card
// only showed after a reload (which opens the newest Chat). Reproduced with two browsers on a local PostgreSQL, 20/12.
describe('BK-01: a new Chat that arrives while Tin nhắn is open is opened at once', () => {
  const row = (id: string, unread: number) => ({ chat_session_id: id, unread_count: unread })
  it('picks the new Chat that has unread messages (newest first, as the list is sorted)', () => {
    expect(incomingNewChat(new Set(['a', 'b']), [row('c', 1), row('a', 0), row('b', 2)])).toBe('c')
  })
  it('ignores known Chats, a new Chat without unread messages and the first load', () => {
    expect(incomingNewChat(new Set(['a']), [row('a', 3)])).toBe('')
    expect(incomingNewChat(new Set(['a']), [row('n', 0), row('a', 0)])).toBe('')
    expect(incomingNewChat(new Set(), [row('n', 1)])).toBe('')
  })
  it('the page opens it only when the workshop is not writing (empty box, no attachment dialog)', () => {
    const page = readFileSync('src/app/messages/page.tsx', 'utf8')
    expect(page).toMatch(/incomingNewChat\(/)
    expect(page).toMatch(/if \(!incoming \|\| messageTextNow\.current\.trim\(\) \|\| attachOpenNow\.current\) return false/)
  })
})
