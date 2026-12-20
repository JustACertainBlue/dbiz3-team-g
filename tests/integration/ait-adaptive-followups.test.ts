import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import * as sessionsRoute from '@/app/api/ait/sessions/route'
import * as messagesRoute from '@/app/api/ait/sessions/[id]/messages/route'
import { EMPTY_STATE_UPDATE, restoreRealClients, installFakeModel } from '../helpers/ait-fake-clients'
import { useBrainV1 } from '../helpers/brain-v1'

useBrainV1()

type Handler = (request: never, context?: never) => Promise<Response>
const POST_SESSIONS = (sessionsRoute as unknown as { POST: Handler }).POST
const POST_MESSAGES = (messagesRoute as unknown as { POST: Handler }).POST

async function post(handler: Handler, path: string, body: unknown, params?: Record<string, string>) {
  const request = new Request(`http://localhost:3000${path}`, {
    method: 'POST',
    headers: { cookie: 'hab_demo_account=agency', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const response = await handler(request as never, (params ? { params } : undefined) as never)
  return { status: response.status, json: await response.json() as Record<string, any> }
}

async function openSession() {
  return (await post(POST_SESSIONS, '/api/ait/sessions', {})).json.session_id as string
}

async function send(sessionId: string, text: string) {
  return post(POST_MESSAGES, `/api/ait/sessions/${sessionId}/messages`, { sender: 'Agency', text }, { id: sessionId })
}

const future = (() => {
  const d = new Date(Date.now() + 30 * 86_400_000)
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
})()

describe('AIT follow-up text (deterministic templates, no extra LLM call)', () => {
  beforeEach(() => demoRepository().reset())
  afterEach(() => restoreRealClients())

  it('omits follow-up text when group size, date, budget and craft are known', async () => {
    const id = await openSession()
    const model = installFakeModel({
      intent: 'tour_matching',
      state_update: {
        ...EMPTY_STATE_UPDATE,
        craft: { action: 'set', crafts: ['pottery'], unsupported_craft: null },
        group_size: { action: 'set', value: 12 },
        date: { action: 'set', expr: { kind: 'absolute', day: 10, month: 12, year: 2030 } },
        budget: { action: 'set', amount_vnd: 500000, scope: 'per_person' },
      },
    })

    const result = await send(id, `Đoàn 12 khách làm gốm ngày ${future} ngân sách 500k`)

    expect(result.status).toBe(201)
    expect(result.json.extraction.follow_up_questions).toEqual([])
    expect(result.json.extraction.follow_up_text).toBe('')
    expect(model).toHaveBeenCalledTimes(1)
  })

  it('asks only for missing group size and date, never for a known budget or craft', async () => {
    const id = await openSession()
    const model = installFakeModel({
      intent: 'tour_matching',
      state_update: {
        ...EMPTY_STATE_UPDATE,
        craft: { action: 'set', crafts: ['bamboo'], unsupported_craft: null },
        budget: { action: 'set', amount_vnd: 300000, scope: 'per_person' },
      },
    })

    const result = await send(id, 'Tìm trải nghiệm mây tre, ngân sách 300.000 đồng mỗi khách')

    expect(model).toHaveBeenCalledTimes(1)
    expect(result.json.extraction.follow_up_text).toContain('số khách')
    expect(result.json.extraction.follow_up_text).toContain('ngày đi')
    expect(result.json.extraction.follow_up_text).not.toContain('ngân sách')
  })

  it('uses built-in templates without workshop suggestions or known fields', async () => {
    const id = await openSession()
    const model = installFakeModel({
      intent: 'tour_matching',
      state_update: {
        ...EMPTY_STATE_UPDATE,
        craft: { action: 'set', crafts: ['pottery'], unsupported_craft: null },
        budget: { action: 'set', amount_vnd: 300000, scope: 'per_person' },
      },
    })

    const result = await send(id, 'Tìm tour gốm, ngân sách 300.000 đồng mỗi khách')
    const text = result.json.extraction.follow_up_text as string

    expect(model).toHaveBeenCalledTimes(1)
    expect(text).toContain('số khách')
    expect(text).toContain('ngày đi')
    expect(text).not.toMatch(/workshop|gốm|ngân sách/i)
  })

  it('builds server follow-up from missing fields without making a second LLM call', async () => {
    const id = await openSession()
    const model = installFakeModel({
      intent: 'tour_matching',
      state_update: {
        ...EMPTY_STATE_UPDATE,
        craft: { action: 'set', crafts: ['bamboo'], unsupported_craft: null },
      },
    })

    const result = await send(id, 'Tìm trải nghiệm mây tre')

    expect(model).toHaveBeenCalledTimes(1)
    expect(result.json.extraction.follow_up_text).toMatch(/số khách|ngày đi|ngân sách/i)
  })

  it('does not repeat the same follow-up text across turns', async () => {
    const id = await openSession()
    let call = 0
    installFakeModel(() => {
      call += 1
      return {
        intent: 'tour_matching',
        state_update: call === 1
          ? EMPTY_STATE_UPDATE
          : { ...EMPTY_STATE_UPDATE, group_size: { action: 'set', value: 15 } },
      }
    })

    const first = await send(id, 'Tìm tour làng nghề')
    const second = await send(id, 'Đoàn 15 khách')

    expect(first.json.extraction.follow_up_text).toBeTruthy()
    expect(second.json.extraction.follow_up_text).toBeTruthy()
    expect(second.json.extraction.follow_up_text).not.toBe(first.json.extraction.follow_up_text)
  })
})
