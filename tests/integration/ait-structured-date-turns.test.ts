import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import * as sessionsRoute from '@/app/api/ait/sessions/route'
import * as messagesRoute from '@/app/api/ait/sessions/[id]/messages/route'
import { EMPTY_STATE_UPDATE, installFakeModel, restoreRealClients } from '../helpers/ait-fake-clients'
import { useBrainV1 } from '../helpers/brain-v1'

useBrainV1()

type Handler = (request: never, context?: never) => Promise<Response>
type Json = Record<string, any>
const POST_SESSIONS = (sessionsRoute as unknown as { POST: Handler }).POST
const POST_MESSAGES = (messagesRoute as unknown as { POST: Handler }).POST

async function call(handler: Handler, path: string, body: unknown, params?: Record<string, string>) {
  const request = new Request(`http://localhost:3000${path}`, {
    method: 'POST',
    headers: { cookie: 'hab_demo_account=agency', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const response = await handler(request as never, (params ? { params } : undefined) as never)
  return { status: response.status, json: await response.json() as Json }
}

const dateCases = [
  { text: '20/12', expr: { kind: 'absolute', day: 20, month: 12, year: null }, expected: '2026-12-20' },
  { text: '05/01', expr: { kind: 'absolute', day: 5, month: 1, year: null }, expected: '2027-01-05' },
  { text: '01/01/2025', expr: { kind: 'absolute', day: 1, month: 1, year: 2025 }, expected: undefined },
  { text: 'thứ bảy này', expr: { kind: 'weekday', weekday: 'sat', which: 'this' }, expected: '2026-12-12' },
  { text: 'cuối tuần sau', expr: { kind: 'weekday', weekday: 'sat', which: 'next' }, expected: '2026-12-19' },
  { text: 'tháng sau', expr: { kind: 'relative_month', which: 'next', day: null }, expected: '2027-01-01' },
] as const

describe('structured AIT date turns with a fake model', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-08T02:00:00Z'))
    demoRepository().reset()
  })

  afterEach(() => {
    restoreRealClients()
    vi.useRealTimers()
  })

  it.each(dateCases)('resolves "$text" from a structured date expression', async ({ text, expr, expected }) => {
    const runChat = installFakeModel(_messages => ({
      state_update: {
        ...EMPTY_STATE_UPDATE,
        date: { action: 'set', expr },
      },
    }))
    const sessionId = (await call(POST_SESSIONS, '/api/ait/sessions', {})).json.session_id as string
    const result = await call(
      POST_MESSAGES,
      `/api/ait/sessions/${sessionId}/messages`,
      { sender: 'Agency', text },
      { id: sessionId },
    )

    expect(result.status).toBe(201)
    const actualDate = result.json.extraction.tour_context.target_date_or_range?.start_date
    expect(actualDate).toBe(expected)
    const modelMessages = runChat.mock.calls[0]?.[0] ?? []
    expect(modelMessages.find(message => message.role === 'system')?.content)
      .toContain('Today (Asia/Ho_Chi_Minh): Thứ Ba (Tuesday), 2026-12-08.')
    expect(modelMessages.some(message => message.role === 'user' && message.content === text)).toBe(true)

    if (expected === undefined) {
      expect(result.json.extraction.conversational_reply).toContain('đã qua')
      expect(result.json.extraction.conversational_reply).not.toMatch(/nhập năm|kèm năm/i)
    }
  })
})
