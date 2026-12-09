import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { runWithRequestId } from '@/lib/log/context'

// Added when main (H8 #353) brought /api/bkg/agencies: its 500 branch must log a stack and return `reference` like the other BKG routes.
vi.mock('@/lib/auth/session', () => ({ sessionContextFromRequest: vi.fn(async () => ({ authenticated: true, role: 'Local_Provider', providerId: 'p1', permissions: [] })) }))
vi.mock('@/lib/booking/agency-search', () => ({ searchActiveAgencies: vi.fn() }))
import { searchActiveAgencies } from '@/lib/booking/agency-search'
import { GET } from '@/app/api/bkg/agencies/route'

type Line = { level: string; json: Record<string, any>; raw: string }
let lines: Line[]
let spies: { mockRestore: () => void }[] = []
beforeEach(() => {
  lines = []
  spies = (['info', 'warn', 'error'] as const).map(m => vi.spyOn(console, m).mockImplementation((raw?: unknown, ..._rest: unknown[]) => { lines.push({ level: m.toUpperCase(), raw: String(raw), json: JSON.parse(String(raw)) }) }))
})
afterEach(() => { spies.forEach(s => s.mockRestore()) })
const errors = () => lines.filter(l => l.level === 'ERROR')
const call = () => GET(new NextRequest('http://localhost/api/bkg/agencies?q=abc'))

describe('route error logging | /api/bkg/agencies', () => {
  it('an unknown error keeps code and message, adds reference, and logs the stack', async () => {
    vi.mocked(searchActiveAgencies).mockRejectedValueOnce(new Error('search db down'))
    const res = await runWithRequestId('req-ag-1', call)
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: { code: 'SEARCH_FAILED', message: 'Chưa tìm được công ty lữ hành.' }, reference: 'req-ag-1' })
    expect(errors()).toHaveLength(1)
    expect(errors()[0].json.route).toBe('/api/bkg/agencies'); expect(errors()[0].json.request_id).toBe('req-ag-1')
    expect(errors()[0].json.error.stack).toContain('search db down')
  })
  it('an error that declares a status other than 500 writes no ERROR line and no reference', async () => {
    vi.mocked(searchActiveAgencies).mockRejectedValueOnce(Object.assign(new Error('busy'), { statusCode: 429 }))
    const res = await runWithRequestId('req-ag-2', call)
    expect(res.status).toBe(500) // the route's answer is unchanged; only the log differs
    expect(await res.json()).toEqual({ error: { code: 'SEARCH_FAILED', message: 'Chưa tìm được công ty lữ hành.' } })
    expect(errors()).toHaveLength(0)
  })
})
