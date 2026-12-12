import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import * as sessionsRoute from '@/app/api/ait/sessions/route'
import * as matchingRoute from '@/app/api/ait/matching/route'
import * as reasonsRoute from '@/app/api/ait/matching/reasons/route'
import { saveConversationState, loadConversationState } from '@/lib/ai/conversation-store'
import { installFakeModel, restoreRealClients } from '../helpers/ait-fake-clients'
import { addVillageCovers } from '../helpers/village-covers'

// Cards first, reasons after: /api/ait/matching with defer_reasons returns the cards without waiting for LLM #2,
// and /api/ait/matching/reasons fills the reasons in for the job it saved.
type Handler = (request: never, context?: never) => Promise<Response>
const POST_SESSIONS = (sessionsRoute as unknown as { POST: Handler }).POST
const POST_MATCHING = (matchingRoute as unknown as { POST: Handler }).POST
const POST_REASONS = (reasonsRoute as unknown as { POST: Handler }).POST

async function call(handler: Handler, path: string, account: string, body?: unknown) {
  const request = new Request(`http://localhost:3000${path}`, {
    method: 'POST',
    headers: { cookie: `hab_demo_account=${account}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const response = await handler(request as never)
  return { status: response.status, json: await response.json().catch(() => null) as Record<string, any> }
}

const SILK_PROFILE = { hard_constraints: {}, matching_attributes: [{ type: 'craft_preference', value: 'silk' }] }

describe('AIT deferred reasons', () => {
  beforeEach(() => { demoRepository().reset(); addVillageCovers(demoRepository()) })
  afterEach(() => restoreRealClients())

  it('returns cards without calling the model, then writes grounded reasons for that job only', async () => {
    const runChat = installFakeModel(messages => {
      const input = JSON.parse(messages.at(-1)!.content)
      return {
        reasons: Object.fromEntries(input.experiences.map((experience: any) => [experience.experience_id, {
          claims: [{ text: `${experience.facts.experience_name} có trải nghiệm dệt lụa cho đoàn.`, fact_id: `${experience.experience_id}#experience_name` }],
          criteria: [],
        }])),
      }
    })
    const sessionId = (await call(POST_SESSIONS, '/api/ait/sessions', 'agency', {})).json.session_id as string
    await saveConversationState(sessionId, { ...(await loadConversationState(sessionId)), crafts: ['silk'], craft: 'silk' })

    const matching = await call(POST_MATCHING, '/api/ait/matching', 'agency', { session_id: sessionId, tour_preference_profile: SILK_PROFILE, defer_reasons: true })
    expect(matching.status).toBe(200)
    expect(matching.json.top_matches.length).toBeGreaterThan(0)
    expect(matching.json.reasons_pending).toBe(true)
    expect(typeof matching.json.reason_job_id).toBe('string')
    expect(matching.json.top_matches.every((item: any) => !item.explanation)).toBe(true)
    expect(runChat).not.toHaveBeenCalled()
    expect((await loadConversationState(sessionId)).last_shown_experience_ids?.[0]).toBe(matching.json.top_matches[0].experience_id)

    const reasons = await call(POST_REASONS, '/api/ait/matching/reasons', 'agency', { session_id: sessionId, job_id: matching.json.reason_job_id })
    expect(reasons.status).toBe(200)
    const first = matching.json.top_matches[0]
    expect(reasons.json.reasons[first.experience_id]).toContain('dệt lụa')
    expect(runChat).toHaveBeenCalledTimes(1)

    expect((await call(POST_REASONS, '/api/ait/matching/reasons', 'agency', { session_id: sessionId, job_id: 'old-job' })).status).toBe(409)
    expect((await call(POST_REASONS, '/api/ait/matching/reasons', 'guest', { session_id: sessionId, job_id: matching.json.reason_job_id })).status).toBe(401)
    expect((await call(POST_REASONS, '/api/ait/matching/reasons', 'provider', { session_id: sessionId, job_id: matching.json.reason_job_id })).status).toBe(403)
    expect((await call(POST_REASONS, '/api/ait/matching/reasons', 'agency', { session_id: sessionId })).status).toBe(400)
  })

  it('without defer_reasons the matching response still carries the reasons inline', async () => {
    installFakeModel(messages => {
      const input = JSON.parse(messages.at(-1)!.content)
      return {
        reasons: Object.fromEntries(input.experiences.map((experience: any) => [experience.experience_id, {
          claims: [{ text: `${experience.facts.experience_name} phù hợp yêu cầu dệt lụa.`, fact_id: `${experience.experience_id}#experience_name` }],
          criteria: [],
        }])),
      }
    })
    const sessionId = (await call(POST_SESSIONS, '/api/ait/sessions', 'agency', {})).json.session_id as string
    const matching = await call(POST_MATCHING, '/api/ait/matching', 'agency', { session_id: sessionId, tour_preference_profile: SILK_PROFILE })
    expect(matching.json.reasons_pending).toBeUndefined()
    expect(matching.json.top_matches[0].explanation).toContain('dệt lụa')
  })
})
