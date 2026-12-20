import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import * as sessionsRoute from '@/app/api/ait/sessions/route'
import * as matchingRoute from '@/app/api/ait/matching/route'
import * as reasonsRoute from '@/app/api/ait/matching/reasons/route'
import { saveConversationState, loadConversationState } from '@/lib/ai/conversation-store'
import { installFakeModel, restoreRealClients } from '../helpers/ait-fake-clients'
import { addVillageCovers } from '../helpers/village-covers'

// AI matching v2, milestone 7: the reasons request also returns a checked natural intro (cards first, AI after).
type Handler = (request: never, context?: never) => Promise<Response>
const POST_SESSIONS = (sessionsRoute as unknown as { POST: Handler }).POST
const POST_MATCHING = (matchingRoute as unknown as { POST: Handler }).POST
const POST_REASONS = (reasonsRoute as unknown as { POST: Handler }).POST

async function call(handler: Handler, path: string, body?: unknown) {
  const request = new Request(`http://localhost:3000${path}`, {
    method: 'POST',
    headers: { cookie: 'hab_demo_account=agency', 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const response = await handler(request as never)
  return { status: response.status, json: await response.json().catch(() => null) as Record<string, any> }
}

const SILK_PROFILE = { hard_constraints: {}, matching_attributes: [{ type: 'craft_preference', value: 'silk' }] }
const TEMPLATE = 'Mình tìm xưởng dệt lụa.'

async function cardsThenReasons(intro: string, note?: string, followUp?: string, part?: 'intro' | 'reasons') {
  installFakeModel(messages => {
    const system = messages[0].content
    if (system.includes('"intro"')) return { intro, ...(note ? { note } : {}) }
    const input = JSON.parse(messages.at(-1)!.content)
    return { reasons: Object.fromEntries(input.experiences.map((e: any) => [e.experience_id, { claims: [{ text: `${e.facts.experience_name} có dệt lụa.`, fact_id: `${e.experience_id}#experience_name` }], criteria: [] }])) }
  })
  const sessionId = (await call(POST_SESSIONS, '/api/ait/sessions', {})).json.session_id as string
  await saveConversationState(sessionId, { ...(await loadConversationState(sessionId)), crafts: ['silk'], craft: 'silk' })
  const matching = await call(POST_MATCHING, '/api/ait/matching', { session_id: sessionId, tour_preference_profile: SILK_PROFILE, defer_reasons: true })
  return call(POST_REASONS, '/api/ait/matching/reasons', { session_id: sessionId, job_id: matching.json.reason_job_id, intro: TEMPLATE, ...(followUp ? { follow_up: followUp } : {}), ...(part ? { part } : {}) })
}

describe('AIT v2 natural intro', () => {
  const brain = process.env.AIT_BRAIN
  beforeEach(() => { process.env.AIT_BRAIN = 'v2'; demoRepository().reset(); addVillageCovers(demoRepository()) })
  afterEach(() => { process.env.AIT_BRAIN = brain; restoreRealClients() })

  it('returns a grounded intro with the reasons', async () => {
    const res = await cardsThenReasons('Đây là các xưởng dệt lụa mình thấy hợp với đoàn của bạn.')
    expect(res.status).toBe(200)
    expect(res.json.intro).toBe('Đây là các xưởng dệt lụa mình thấy hợp với đoàn của bạn.')
    expect(Object.keys(res.json.reasons).length).toBeGreaterThan(0)
  })

  it('drops an intro with an invented price; the template stays', async () => {
    const res = await cardsThenReasons('Có xưởng lụa chỉ 99.000 ₫/người cho đoàn.')
    expect(res.status).toBe(200)
    expect(res.json.intro).toBeUndefined()
  })

  it('step 4 Q2: the line after the cards is a suggestion while the machine asks, a question only when it does not', async () => {
    const question = 'Đoàn có muốn ghép thêm buổi dệt lụa khác không?'
    const asked = await cardsThenReasons('Đây là các xưởng dệt lụa mình thấy hợp với đoàn của bạn.', question, 'Đoàn mình có bao nhiêu người?')
    expect(asked.json.intro).toBeDefined()
    expect(asked.json.follow_note).toBeUndefined()
    const open = await cardsThenReasons('Đây là các xưởng dệt lụa mình thấy hợp với đoàn của bạn.', question)
    expect(open.json.follow_note).toBe(question)
    const tip = await cardsThenReasons('Đây là các xưởng dệt lụa mình thấy hợp với đoàn của bạn.', 'Bạn nên hỏi xưởng về chỗ ngồi cho các cụ.', 'Đoàn mình có bao nhiêu người?')
    expect(tip.json.follow_note).toBe('Bạn nên hỏi xưởng về chỗ ngồi cho các cụ.')
  })

  it('jade 18/12: the page asks for the reply and the reasons separately, so the reply is shown first', async () => {
    const reply = await cardsThenReasons('Đây là các xưởng dệt lụa mình thấy hợp với đoàn của bạn.', undefined, undefined, 'intro')
    expect(reply.json.intro).toBe('Đây là các xưởng dệt lụa mình thấy hợp với đoàn của bạn.')
    expect(reply.json.reasons).toEqual({})
    const reasons = await cardsThenReasons('Đây là các xưởng dệt lụa mình thấy hợp với đoàn của bạn.', undefined, undefined, 'reasons')
    expect(reasons.json.intro).toBeUndefined()
    expect(Object.keys(reasons.json.reasons).length).toBeGreaterThan(0)
  })

  it('v1 never asks for an intro', async () => {
    process.env.AIT_BRAIN = 'v1'
    const res = await cardsThenReasons('Đây là các xưởng dệt lụa mình thấy hợp với đoàn của bạn.')
    expect(res.json.intro).toBeUndefined()
  })
})
