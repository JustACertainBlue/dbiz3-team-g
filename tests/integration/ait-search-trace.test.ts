import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import * as sessionsRoute from '@/app/api/ait/sessions/route'
import * as messagesRoute from '@/app/api/ait/sessions/[id]/messages/route'
import * as matchingRoute from '@/app/api/ait/matching/route'
import { installFakeModel, restoreRealClients } from '../helpers/ait-fake-clients'
import { addVillageCovers } from '../helpers/village-covers'

// The numbers behind the "thinking" line (jade 22/12) are counted by the search itself.
type Handler = (request: never, context?: never) => Promise<Response>
type Json = Record<string, any>

async function call(route: unknown, path: string, body: unknown, params?: Json) {
  const request = new Request(`http://localhost:3000${path}`, {
    method: 'POST',
    headers: { cookie: 'hab_demo_account=agency', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const response = await (route as { POST: Handler }).POST(request as never, (params ? { params } : undefined) as never)
  return { status: response.status, json: await response.json() as Json }
}

async function search(text: string, extra: Json = {}) {
  const id = (await call(sessionsRoute, '/api/ait/sessions', {})).json.session_id as string
  const message = await call(messagesRoute, `/api/ait/sessions/${id}/messages`, { sender: 'Agency', text }, { id })
  const profile = message.json.tour_preference_profile
  const matching = await call(matchingRoute, '/api/ait/matching', { session_id: id, tour_preference_profile: profile, ...extra })
  return { id, profile, matching: matching.json }
}

describe('search_trace in the matching response', () => {
  const brain = process.env.AIT_BRAIN
  beforeEach(() => { process.env.AIT_BRAIN = 'v2'; demoRepository().reset(); addVillageCovers(demoRepository()); installFakeModel(() => ({})) })
  afterEach(() => { process.env.AIT_BRAIN = brain; restoreRealClients() })

  it('counts what was searched and what was chosen', async () => {
    const { matching } = await search('Tìm xưởng gốm cho 10 khách')
    const trace = matching.search_trace
    expect(matching.top_matches.length).toBeGreaterThan(0)
    expect(trace.top).toBe(matching.top_matches.length)
    expect(trace.more).toBe(matching.additional_suggestions.length)
    expect(trace.criteria).toEqual(['craft', 'guests'])
    expect(trace.understood).toContain('10 khách')
    expect(trace.date).toBeUndefined()
    expect(trace.considered).toBeGreaterThan(trace.fitting)
    expect(trace.fitting).toBeGreaterThanOrEqual(trace.top)
  })

  it('counts the cards skipped because they were just shown', async () => {
    const first = await search('Tìm xưởng gốm cho 10 khách')
    const shown = [...first.matching.top_matches, ...first.matching.additional_suggestions].length
    const again = await call(matchingRoute, '/api/ait/matching', { session_id: first.id, tour_preference_profile: first.profile })
    expect(again.json.search_trace.skipped_shown).toBe(shown)
  })

  it('reports the search with no result too', async () => {
    const { matching } = await search('Tìm xưởng gốm cho 200 khách')
    expect(matching.top_matches).toEqual([])
    expect(matching.search_trace).toMatchObject({ fitting: 0, top: 0, more: 0 })
    expect(matching.search_trace.considered).toBeGreaterThan(0)
  })

  it('is left out of the "Gợi ý thêm" only request', async () => {
    const { matching } = await search('Tìm xưởng gốm cho 10 khách', { suggestions_only: true })
    expect(matching.search_trace).toBeUndefined()
  })
})
