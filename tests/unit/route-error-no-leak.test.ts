import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { runWithRequestId } from '@/lib/log/context'

// M5 A: an unexpected failure (HTTP 500) must not hand the raw error message to the user: it can carry a connection string,
// SQL or a file path. The body keeps its field, code and status, says "Đã có lỗi hệ thống. Vui lòng thử lại." and carries the
// reference; the redacted stack stays in the log. Business errors that declare their own status keep their message.
vi.mock('@/lib/auth/session', () => ({ sessionContextFromRequest: vi.fn(async () => ({ authenticated: true, role: 'Tour_Agency', agencyId: 'a1', userId: 'u1', permissions: [] })) }))
vi.mock('@/lib/adm/admin-session', () => ({ adminSessionFromRequest: vi.fn(async () => ({ authenticated: true, role: 'ADMIN', adminType: 'HDT', permissions: [] })) }))
vi.mock('@/lib/adm/metrics-service', async () => ({ ...(await vi.importActual<object>('@/lib/adm/metrics-service')), filterDashboardMetrics: vi.fn() }))
vi.mock('@/lib/matching/session-service', async () => ({ ...(await vi.importActual<object>('@/lib/matching/session-service')), createMatchingSession: vi.fn(), listMatchingSessions: vi.fn(), getMatchingSession: vi.fn() }))
vi.mock('@/lib/preferences/preference-service', async () => ({ ...(await vi.importActual<object>('@/lib/preferences/preference-service')), getAgencyPreferenceProfile: vi.fn(), saveAgencyPreferenceProfile: vi.fn() }))
vi.mock('@/lib/prf/agency-service', async () => ({ ...(await vi.importActual<object>('@/lib/prf/agency-service')), getAgencyProfile: vi.fn() }))
vi.mock('@/lib/prf/experience-service', async () => ({ ...(await vi.importActual<object>('@/lib/prf/experience-service')), listProviderExperiences: vi.fn() }))
vi.mock('@/lib/demo/commercial-handoff-service', async () => ({ ...(await vi.importActual<object>('@/lib/demo/commercial-handoff-service')), createChatHandoff: vi.fn() }))

import { filterDashboardMetrics } from '@/lib/adm/metrics-service'
import { createMatchingSession, getMatchingSession, listMatchingSessions } from '@/lib/matching/session-service'
import { getAgencyPreferenceProfile, saveAgencyPreferenceProfile } from '@/lib/preferences/preference-service'
import { AgencyError, getAgencyProfile } from '@/lib/prf/agency-service'
import { ExperienceError, listProviderExperiences } from '@/lib/prf/experience-service'
import { createChatHandoff, HandoffError } from '@/lib/demo/commercial-handoff-service'
import { INTERNAL_ERROR_MESSAGE } from '@/lib/log/route-error'
import { GET as admDashboard } from '@/app/api/adm/dashboard/route'
import { GET as aitPrefsGet, POST as aitPrefsPost } from '@/app/api/ait/preferences/[agencyId]/route'
import { GET as aitSessionsGet, POST as aitSessionsPost } from '@/app/api/ait/sessions/route'
import { GET as aitSessionGet } from '@/app/api/ait/sessions/[id]/route'
import { GET as prfAgencyGet } from '@/app/api/prf/agency/[agencyId]/route'
import { GET as prfExperienceGet } from '@/app/api/prf/experience/route'
import { POST as demoHandoff } from '@/app/api/demo/handoff/route'

type Line = { level: string; json: Record<string, any>; raw: string }
let lines: Line[]
let spies: { mockRestore: () => void }[] = []
beforeEach(() => {
  lines = []
  spies = (['info', 'warn', 'error'] as const).map(m => vi.spyOn(console, m).mockImplementation((raw?: unknown, ..._rest: unknown[]) => { lines.push({ level: m.toUpperCase(), raw: String(raw), json: JSON.parse(String(raw)) }) }))
})
afterEach(() => { spies.forEach(s => s.mockRestore()) })
const errors = () => lines.filter(l => l.level === 'ERROR')

const LEAK = 'postgres://user:pw@host/db failed'
const boom = () => new Error(LEAK)
const json = (url: string, method = 'GET', body?: unknown) =>
  new NextRequest(`http://localhost${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })

// Each case: the service throws an Error carrying a connection string; `expected` is the 500 body minus `reference`.
const cases: { name: string; route: string; arrange: () => void; call: () => Promise<Response>; expected: unknown }[] = [
  { name: 'ADM dashboard GET', route: '/api/adm/dashboard', arrange: () => vi.mocked(filterDashboardMetrics).mockRejectedValueOnce(boom()),
    call: () => admDashboard(json('/api/adm/dashboard')), expected: { error: INTERNAL_ERROR_MESSAGE } },
  { name: 'AIT preferences GET', route: '/api/ait/preferences/[agencyId]', arrange: () => vi.mocked(getAgencyPreferenceProfile).mockRejectedValueOnce(boom()),
    call: () => aitPrefsGet(json('/api/ait/preferences/a1'), { params: { agencyId: 'a1' } }), expected: { error: INTERNAL_ERROR_MESSAGE } },
  { name: 'AIT preferences POST', route: '/api/ait/preferences/[agencyId]', arrange: () => vi.mocked(saveAgencyPreferenceProfile).mockRejectedValueOnce(boom()),
    call: () => aitPrefsPost(json('/api/ait/preferences/a1', 'POST', {}), { params: { agencyId: 'a1' } }), expected: { error: INTERNAL_ERROR_MESSAGE } },
  { name: 'AIT sessions POST', route: '/api/ait/sessions', arrange: () => vi.mocked(createMatchingSession).mockRejectedValueOnce(boom()),
    call: () => aitSessionsPost(json('/api/ait/sessions', 'POST', {})), expected: { error: INTERNAL_ERROR_MESSAGE } },
  { name: 'AIT sessions GET', route: '/api/ait/sessions', arrange: () => vi.mocked(listMatchingSessions).mockRejectedValueOnce(boom()),
    call: () => aitSessionsGet(json('/api/ait/sessions')), expected: { error: INTERNAL_ERROR_MESSAGE } },
  { name: 'AIT session [id] GET', route: '/api/ait/sessions/[id]', arrange: () => vi.mocked(getMatchingSession).mockRejectedValueOnce(boom()),
    call: () => aitSessionGet(json('/api/ait/sessions/s1'), { params: { id: 's1' } }), expected: { error: INTERNAL_ERROR_MESSAGE } },
  { name: 'PRF agency GET', route: '/api/prf/agency/[agencyId]', arrange: () => vi.mocked(getAgencyProfile).mockRejectedValueOnce(boom()),
    call: () => prfAgencyGet(json('/api/prf/agency/a1'), { params: { agencyId: 'a1' } }), expected: { error: INTERNAL_ERROR_MESSAGE } },
  { name: 'PRF experience GET', route: '/api/prf/experience', arrange: () => vi.mocked(listProviderExperiences).mockRejectedValueOnce(boom()),
    call: () => prfExperienceGet(json('/api/prf/experience?provider_id=p1')), expected: { error: INTERNAL_ERROR_MESSAGE } },
  { name: 'demo handoff POST', route: '/api/demo/handoff', arrange: () => vi.mocked(createChatHandoff).mockRejectedValueOnce(boom()),
    call: () => demoHandoff(json('/api/demo/handoff', 'POST', { action: 'chat', experience_id: 'e1' })), expected: { error: { code: 'HANDOFF_FAILED', message: INTERNAL_ERROR_MESSAGE } } },
]

describe('route errors | a 500 never shows the raw error message', () => {
  it('the generic message is the agreed Vietnamese sentence', () => {
    expect(INTERNAL_ERROR_MESSAGE).toBe('Đã có lỗi hệ thống. Vui lòng thử lại.')
  })
  for (const c of cases) {
    it(`${c.name}: 500 body has no raw message, keeps its shape, carries the reference; the log keeps a redacted stack`, async () => {
      c.arrange()
      const res = await runWithRequestId(`req-${c.name}`, c.call)
      expect(res.status).toBe(500)
      const text = await res.text()
      expect(text).not.toContain(LEAK)
      expect(text).not.toContain('postgres://')
      expect(JSON.parse(text)).toEqual({ ...(c.expected as object), reference: `req-${c.name}` })
      expect(errors()).toHaveLength(1)
      expect(errors()[0].json.route).toBe(c.route)
      expect(errors()[0].json.error.stack).toContain('failed')
      expect(errors()[0].raw).not.toContain('user:pw@')
    })
  }
})

describe('route errors | business errors keep their own message and status', () => {
  it('PRF agency GET: AgencyError 404 keeps its message, no ERROR line', async () => {
    vi.mocked(getAgencyProfile).mockRejectedValueOnce(new AgencyError('Agency not found', 404))
    const res = await prfAgencyGet(json('/api/prf/agency/a1'), { params: { agencyId: 'a1' } })
    expect(res.status).toBe(404); expect(await res.json()).toEqual({ error: 'Agency not found' }); expect(errors()).toHaveLength(0)
  })
  it('PRF experience GET: ExperienceError 403 keeps its message', async () => {
    vi.mocked(listProviderExperiences).mockRejectedValueOnce(new ExperienceError('Không có quyền', 403))
    const res = await prfExperienceGet(json('/api/prf/experience?provider_id=p1'))
    expect(res.status).toBe(403); expect(await res.json()).toEqual({ error: 'Không có quyền' })
  })
  it('demo handoff: HandoffError 403 keeps its message', async () => {
    vi.mocked(createChatHandoff).mockRejectedValueOnce(new HandoffError('Only an authenticated Tour Agency can contact a Provider', 403))
    const res = await demoHandoff(json('/api/demo/handoff', 'POST', { action: 'chat', experience_id: 'e1' }))
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: { code: 'HANDOFF_FAILED', message: 'Only an authenticated Tour Agency can contact a Provider' } })
  })
  it('ADM dashboard: a scope "Forbidden" error is still 403 with its message', async () => {
    vi.mocked(filterDashboardMetrics).mockRejectedValueOnce(new Error('Forbidden: UBND Admin requires an assigned village.'))
    const res = await admDashboard(json('/api/adm/dashboard'))
    expect(res.status).toBe(403); expect(await res.json()).toEqual({ error: 'Forbidden: UBND Admin requires an assigned village.' })
  })
})
