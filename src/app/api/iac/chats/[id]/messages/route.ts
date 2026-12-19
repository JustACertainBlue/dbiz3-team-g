import { NextResponse } from 'next/server'
import { sessionContextFromRequest } from '@/lib/auth/session'
import { getChatHistory, getChatUpdates, sendMessage } from '@/lib/iac/chat-service'
import { chatErrorResponse } from '@/lib/iac/chat-http'

export const dynamic = 'force-dynamic'

// F-CHAT-03 history (+ unread reset on the first page, spec-IAC #23). Egress round 5: ?after_cursor=<poll_cursor> is a poll
// (only the messages after the cursor, the card states of the pair, the read mark when it changes).
export async function GET(request: Request, { params }: { params: { id: string } }) {
  try {
    const query = new URL(request.url).searchParams
    const after = query.get('after_cursor')
    if (after !== null) return NextResponse.json({ data: await getChatUpdates((await sessionContextFromRequest(request)), params.id, after) })
    const cursor = query.get('before_cursor')
    const data = await getChatHistory((await sessionContextFromRequest(request)), params.id, cursor === null ? {} : { beforeCursor: cursor })
    return NextResponse.json({ data })
  } catch (error) {
    return chatErrorResponse(error)
  }
}

// F-CHAT-02 send.
export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const body = await request.json().catch(() => null) as { message_text?: unknown } | null
    const data = await sendMessage((await sessionContextFromRequest(request)), params.id, body?.message_text)
    return NextResponse.json({ data }, { status: 201 })
  } catch (error) {
    return chatErrorResponse(error)
  }
}
