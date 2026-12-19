import { NextResponse } from 'next/server'
import { sessionContextFromRequest } from '@/lib/auth/session'
import { ChatError } from '@/lib/iac/chat-access'
import { chatErrorResponse } from '@/lib/iac/chat-http'
import { chatSummary, listChatChanges, listChats, openChat, serverCursor } from '@/lib/iac/chat-service'

export const dynamic = 'force-dynamic'

// F-CHAT-03 Chat list (contracts/chat-api.md). Egress round 5: ?view=summary (header badge: status and unread per Chat) and
// ?since=<poll_cursor> (a /messages poll: the summary + entries of the Chats changed since). Every answer carries poll_cursor.
export async function GET(request: Request) {
  try {
    const at = new Date()
    const params = new URL(request.url).searchParams
    const session = await sessionContextFromRequest(request)
    const since = params.get('since')
    if (since !== null) return NextResponse.json({ data: await listChatChanges(session, since) })
    if (params.get('view') === 'summary') return NextResponse.json({ data: { chat_summary: await chatSummary(session), poll_cursor: serverCursor(at) } })
    return NextResponse.json({ data: { chat_list: (await listChats(session)), poll_cursor: serverCursor(at) } })
  } catch (error) {
    return chatErrorResponse(error)
  }
}

// F-CHAT-01 from a Booking (BKG135 / BKG138). Explore and AIT open through their handoff routes.
export async function POST(request: Request) {
  try {
    const session = (await sessionContextFromRequest(request))
    const body = await request.json().catch(() => null) as { source?: unknown; booking_id?: unknown } | null
    if (body?.source !== 'Booking') {
      // Authorize first: a denied actor gets 403 whatever the body says (#27).
      ;(await listChats(session))
      throw new ChatError('VALIDATION_ERROR', 'Only source Booking can be opened here')
    }
    const bookingId = typeof body.booking_id === 'string' ? body.booking_id : undefined
    return NextResponse.json({ data: await openChat(session, { source: 'Booking', bookingId }) })
  } catch (error) {
    return chatErrorResponse(error)
  }
}
