import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

// The dates below are fixed and must stay in the future, so the clock is fixed too.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-20T10:00:00+07:00')) })
afterEach(() => { vi.useRealTimers() })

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

describe('AIT matching on a wanted date', () => {
  beforeEach(() => { demoRepository().reset(); addVillageCovers(demoRepository()) })
  afterEach(() => restoreRealClients())

  // Vạn Phúc's workshop opens Tuesdays 08:00–17:00; 2027-01-05 is a Tuesday.
  const VAN_PHUC = 'c8281688-2dc1-5cb1-9ff6-139df04ba562'
  const profileOn = (date: string) => ({ ...SILK_PROFILE, hard_constraints: { group_size: 10, target_date_or_range: { start_date: date } } })
  const fillDay = (status: string) => {
    const experience = demoRepository().all('experiences').find((row: any) => row.experience_id === VAN_PHUC) as any
    demoRepository().insert('bookings', {
      booking_id: `fill-${status}`, experience_id: VAN_PHUC, provider_id: experience.provider_id, status, group_size: 10,
      start_at: '2027-01-05T08:00:00+07:00', end_at: '2027-01-05T17:00:00+07:00', hold_expires_at: '2027-01-01T00:00:00+07:00',
    } as any)
  }
  const match = async (date: string) => {
    const sessionId = (await call(POST_SESSIONS, '/api/ait/sessions', 'agency', {})).json.session_id as string
    return (await call(POST_MATCHING, '/api/ait/matching', 'agency', { session_id: sessionId, tour_preference_profile: profileOn(date), defer_reasons: true })).json
  }
  const ids = (body: any) => [...body.top_matches, ...body.additional_suggestions].map((item: any) => item.experience_id)

  it('hides a fully booked day and names it with the next free day; a release brings it back at once', async () => {
    expect(ids(await match('2027-01-05'))).toContain(VAN_PHUC)
    fillDay('Booked')
    const full = await match('2027-01-05')
    expect(ids(full)).not.toContain(VAN_PHUC)
    expect(full.date_unavailable).toEqual(expect.arrayContaining([expect.objectContaining({ village_name: 'Vạn Phúc', next_open: '2027-01-12' })]))
    // No other silk workshop takes 10 guests that day, so the page offers the nearest free day.
    expect(full.relaxation_suggestions.relaxation_suggestions).toContainEqual({ criterion: 'Dates', suggested_value: '12/1/2027' })

    demoRepository().update('bookings', (row: any) => row.booking_id === 'fill-Booked', { status: 'Cancelled' } as any)
    expect(ids(await match('2027-01-05'))).toContain(VAN_PHUC)
  })

  it('keeps a day held only by another group hold, with a note', async () => {
    fillDay('On hold')
    const held = await match('2027-01-05')
    expect(ids(held)).toContain(VAN_PHUC)
    expect(held.date_held).toEqual(expect.arrayContaining([expect.objectContaining({ village_name: 'Vạn Phúc' })]))
  })
})
