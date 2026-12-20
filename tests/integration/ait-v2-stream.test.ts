import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import * as sessionsRoute from '@/app/api/ait/sessions/route'
import * as matchingRoute from '@/app/api/ait/matching/route'
import * as streamRoute from '@/app/api/ait/matching/reasons/stream/route'
import { saveConversationState, loadConversationState } from '@/lib/ai/conversation-store'
import { setWriterSourcesForTest } from '@/lib/ait/v2/writer-stream'
import { resetAiRateLimiter } from '@/lib/ai/ai-rate-limit'
import { installUnavailableModel, restoreRealClients } from '../helpers/ait-fake-clients'
import { addVillageCovers } from '../helpers/village-covers'

// jade 18/12, "stream thật, kiểm từng câu": the reply sentences and each card's reason come as NDJSON events.
type Handler = (request: never, context?: never) => Promise<Response>
const POST_SESSIONS = (sessionsRoute as unknown as { POST: Handler }).POST
const POST_MATCHING = (matchingRoute as unknown as { POST: Handler }).POST
const POST_STREAM = (streamRoute as unknown as { POST: Handler }).POST

function request(path: string, body?: unknown) {
  return new Request(`http://localhost:3000${path}`, {
    method: 'POST',
    headers: { cookie: 'hab_demo_account=agency', 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as never
}
async function json(handler: Handler, path: string, body?: unknown) {
  return (await handler(request(path, body))).json() as Promise<Record<string, any>>
}
async function* pieces(list: string[]) { for (const piece of list) yield piece }

const SILK_PROFILE = { hard_constraints: {}, matching_attributes: [{ type: 'craft_preference', value: 'silk' }] }

async function silkJob() {
  const sessionId = (await json(POST_SESSIONS, '/api/ait/sessions', {})).session_id as string
  await saveConversationState(sessionId, { ...(await loadConversationState(sessionId)), crafts: ['silk'], craft: 'silk' })
  const matching = await json(POST_MATCHING, '/api/ait/matching', { session_id: sessionId, tour_preference_profile: SILK_PROFILE, defer_reasons: true })
  return { sessionId, jobId: matching.reason_job_id as string }
}

async function events(response: Response) {
  const text = await response.text()
  return text.split('\n').filter(Boolean).map(line => JSON.parse(line))
}

describe('AIT v2 streamed reply and reasons', () => {
  const brain = process.env.AIT_BRAIN
  beforeEach(() => { process.env.AIT_BRAIN = 'v2'; demoRepository().reset(); addVillageCovers(demoRepository()); resetAiRateLimiter() })
  afterEach(() => { process.env.AIT_BRAIN = brain; setWriterSourcesForTest(null); restoreRealClients() })

  it('sends checked reply sentences, the note and one reason per card as they are written', async () => {
    installUnavailableModel()
    setWriterSourcesForTest({
      open: async messages => {
        const input = JSON.parse(messages[1].content)
        if (messages[0].content.includes('GỢI Ý')) {
          return { provider: 'fake', model: 'fake', chunks: pieces(['Đây là các xưởng dệt lụa ', 'mình thấy hợp với đoàn. ', 'Có xưởng chỉ 99.000 ₫/người.\n', 'GỢI Ý: Bạn nên hỏi xưởng về chỗ ngồi cho các cụ.']) }
        }
        const lines = input.experiences.map((e: any) => `${JSON.stringify({ experience_id: e.experience_id, claims: [{ text: `${e.facts.experience_name} có dệt lụa.`, fact_id: `${e.experience_id}#experience_name` }], criteria: [] })}\n`)
        return { provider: 'fake', model: 'fake', chunks: pieces(lines) }
      },
    })
    const { sessionId, jobId } = await silkJob()
    const response = await POST_STREAM(request('/api/ait/matching/reasons/stream', { session_id: sessionId, job_id: jobId, intro: 'Mình tìm xưởng dệt lụa.' }))
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('application/x-ndjson')
    const got = await events(response)
    expect(got.filter(event => event.type === 'intro')).toEqual([{ type: 'intro', text: 'Đây là các xưởng dệt lụa mình thấy hợp với đoàn.' }])
    expect(got).toContainEqual({ type: 'intro_done', written: true })
    expect(got).toContainEqual({ type: 'note', text: 'Bạn nên hỏi xưởng về chỗ ngồi cho các cụ.' })
    expect(got.filter(event => event.type === 'reason').length).toBeGreaterThan(0)
    expect(got.at(-1)?.type === 'reasons_done' || got.some(event => event.type === 'reasons_done')).toBe(true)
  })

  it('with no provider the page keeps its own reply: intro_done false and reasons_done, nothing invented', async () => {
    installUnavailableModel()
    setWriterSourcesForTest({ open: async () => null })
    const { sessionId, jobId } = await silkJob()
    const got = await events(await POST_STREAM(request('/api/ait/matching/reasons/stream', { session_id: sessionId, job_id: jobId, intro: 'Mình tìm xưởng dệt lụa.' })))
    expect(got).toContainEqual({ type: 'intro_done', written: false })
    expect(got).toContainEqual({ type: 'reasons_done' })
    expect(got.filter(event => event.type === 'intro' || event.type === 'reason')).toEqual([])
  })

  it('a stale job gets 409 and another agency gets 403, as for the reasons request', async () => {
    installUnavailableModel()
    const { sessionId } = await silkJob()
    expect((await POST_STREAM(request('/api/ait/matching/reasons/stream', { session_id: sessionId, job_id: 'old' }))).status).toBe(409)
    expect((await POST_STREAM(request('/api/ait/matching/reasons/stream', { session_id: 'nope', job_id: 'x' }))).status).toBe(403)
    expect((await POST_STREAM(request('/api/ait/matching/reasons/stream', {}))).status).toBe(400)
  })
})
