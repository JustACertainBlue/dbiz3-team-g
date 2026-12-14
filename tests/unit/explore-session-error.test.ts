import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { demoRepository } from '@/lib/demo/json-repository'
import { ExploreRuntime, ExploreSessionError } from '@/lib/explore/runtime'
import { isExpectedError } from '@/lib/log/route-error'
import { POST } from '@/app/api/explore/events/route'

// M5 B: an expired or unknown Explore session is an expected answer (the cookie outlived the session), not an incident.
// It must keep the old 400 and body, and must not write an ERROR line.
const seed = {
  experiences: [], provider_profiles: [], provider_profile_versions: [], villages: [], user_accounts: [], agency_profiles: [],
  agency_preference_profiles: [], profile_media: [], stored_files: [],
  ranking_parameter_versions: [{ version_id: 'v-active', parameter_map: '{"relevance":0.5,"quality":0.5}', version_status: 'Active' }],
}

let errorLines: string[]
let spies: { mockRestore: () => void }[] = []
beforeEach(() => {
  errorLines = []
  spies = [vi.spyOn(console, 'error').mockImplementation((raw?: unknown) => { errorLines.push(String(raw)) }),
    vi.spyOn(console, 'warn').mockImplementation(() => {}), vi.spyOn(console, 'info').mockImplementation(() => {})]
})
afterEach(() => { spies.forEach(s => s.mockRestore()) })

describe('Explore | unknown session is a typed, expected error', () => {
  it('the runtime throws ExploreSessionError (status 400, same message) for recordEvent and resultsFor', () => {
    const runtime = new ExploreRuntime(seed as never)
    for (const call of [() => runtime.recordEvent('gone', { event_id: 'e1', action_type: 'scroll' }), () => runtime.resultsFor('gone')]) {
      let caught: unknown
      try { call() } catch (error) { caught = error }
      expect(caught).toBeInstanceOf(ExploreSessionError)
      expect((caught as ExploreSessionError).message).toBe('Unknown Explore session')
      expect((caught as ExploreSessionError).status).toBe(400)
      expect(isExpectedError(caught)).toBe(true)
    }
  })
  it('POST /api/explore/events with an expired session cookie: still 400 with the same body, and no ERROR line', async () => {
    demoRepository().reset()
    const response = await POST(new NextRequest('http://localhost/api/explore/events', { method: 'POST',
      headers: { cookie: 'hab_demo_account=guest; explore_session=expired-session-id', 'content-type': 'application/json' },
      body: JSON.stringify({ event_id: 'synthetic-event', action_type: 'scroll' }) }))
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Unknown Explore session' })
    expect(errorLines).toEqual([])
  })
})
