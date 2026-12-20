// T032: BKG135 / BKG138 Chat button outcome (COM048 / COM065 navigation).
import { describe, expect, it } from 'vitest'
import { chatOpenOutcome } from '@/app/messages/chat-open'

describe('T032 | chatOpenOutcome', () => {
  it('navigates to /messages with the Chat selected on success', () => {
    expect(chatOpenOutcome({ ok: true, status: 200, body: { data: { chat_session_id: 'abc 1' } } })).toEqual({ kind: 'success', navigateTo: '/messages?chat_session_id=abc%201' })
  })

  // H29: the server's message is never shown; 403 goes to login (tests/unit/h29-chat-guest.test.ts), others read a Vietnamese text.
  it('sends a 403 to login, shows a Vietnamese error otherwise, and does not navigate to the Chat', () => {
    expect(chatOpenOutcome({ ok: false, status: 403, body: { error: { code: 'FORBIDDEN', message: 'Không có quyền' } } })).toEqual({ kind: 'login' })
    expect(chatOpenOutcome({ ok: false, status: 404, body: { error: { code: 'NOT_FOUND', message: 'Booking not found' } } })).toEqual({ kind: 'error', message: 'Không tìm thấy trải nghiệm hoặc đặt chỗ này.' })
    expect(chatOpenOutcome({ networkError: true })).toEqual({ kind: 'error', message: expect.any(String) })
  })
})
