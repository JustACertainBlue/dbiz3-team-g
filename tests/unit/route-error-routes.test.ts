import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { runWithRequestId } from '@/lib/log/context'

vi.mock('@/lib/auth/session', () => ({ sessionContextFromRequest: vi.fn(async () => ({ authenticated: true, role: 'Tour_Agency', agencyId: 'a1', permissions: [] })) }))
vi.mock('@/lib/booking/create-booking', async () => ({ ...(await vi.importActual<object>('@/lib/booking/create-booking')), createBooking: vi.fn() }))
vi.mock('@/lib/prf/provider-service', async () => ({ ...(await vi.importActual<object>('@/lib/prf/provider-service')), getProviderProfile: vi.fn() }))
vi.mock('@/lib/matching/session-service', async () => ({ ...(await vi.importActual<object>('@/lib/matching/session-service')), createMatchingSession: vi.fn(), listMatchingSessions: vi.fn() }))
vi.mock('@/lib/iac/chat-service', async () => ({ ...(await vi.importActual<object>('@/lib/iac/chat-service')), listChats: vi.fn() }))

import { BookingError, createBooking } from '@/lib/booking/create-booking'
import { getProviderProfile } from '@/lib/prf/provider-service'
import { createMatchingSession } from '@/lib/matching/session-service'
import { POST as bkgCreate } from '@/app/api/bkg/bookings/route'
import { GET as prfProvider } from '@/app/api/prf/provider/[providerId]/route'
import { POST as aitSessions } from '@/app/api/ait/sessions/route'
import { authResult } from '@/lib/auth/api-result'
import { AuthError } from '@/lib/auth/lifecycle'
import { errorResponse } from '@/lib/ai/safe-error'
import { chatErrorResponse } from '@/lib/iac/chat-http'

type Line = { level: string; json: Record<string, any>; raw: string }
let lines: Line[]
let spies: { mockRestore: () => void }[] = []
beforeEach(() => {
  lines = []
  spies = (['info', 'warn', 'error'] as const).map(m => vi.spyOn(console, m).mockImplementation((raw?: unknown, ..._rest: unknown[]) => { lines.push({ level: m.toUpperCase(), raw: String(raw), json: JSON.parse(String(raw)) }) }))
})
// Restore only the console spies: restoreAllMocks would also reset the vi.fn() service mocks above.
afterEach(() => { spies.forEach(s => s.mockRestore()) })
const errors = () => lines.filter(l => l.level === 'ERROR')
const post = (url: string, body: unknown = {}) => new NextRequest(`http://localhost${url}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const SECRET = 'postgres://hab:topsecret@db.internal:5432/app'

describe('route error logging | representative routes', () => {
  it('BKG create: an unknown error gives the same 500 body plus reference, and a stack in the log', async () => {
    vi.mocked(createBooking).mockRejectedValueOnce(new Error(`pool failed ${SECRET}`))
    const res = await runWithRequestId('req-bkg-1', () => bkgCreate(post('/api/bkg/bookings')))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: { code: 'BOOKING_FAILED', message: 'Booking could not be created' }, reference: 'req-bkg-1' })
    expect(errors()).toHaveLength(1)
    expect(errors()[0].json.request_id).toBe('req-bkg-1'); expect(errors()[0].json.route).toBe('/api/bkg/bookings')
    expect(errors()[0].json.error.stack).toContain('pool failed'); expect(errors()[0].raw).not.toContain('topsecret')
  })
  it('BKG create: a BookingError keeps its status and body and writes no ERROR line', async () => {
    vi.mocked(createBooking).mockRejectedValueOnce(new BookingError('SLOT_UNAVAILABLE', 'Slot is full'))
    const res = await runWithRequestId('req-bkg-2', () => bkgCreate(post('/api/bkg/bookings')))
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: { code: 'SLOT_UNAVAILABLE', message: 'Slot is full' } })
    expect(errors()).toHaveLength(0)
  })
  it('PRF provider GET: 500 keeps "Internal Server Error", adds reference and logs the stack', async () => {
    vi.mocked(getProviderProfile).mockRejectedValueOnce(new Error('db down'))
    const res = await runWithRequestId('req-prf-1', () => prfProvider(new Request('http://localhost/api/prf/provider/p1'), { params: { providerId: 'p1' } }))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Internal Server Error', reference: 'req-prf-1' })
    expect(errors()).toHaveLength(1); expect(errors()[0].json.error.stack).toContain('db down')
  })
  // M5 A changed this contract on purpose: the raw message no longer reaches the body (it stays in the log).
  it('AIT sessions POST: the 500 body has the generic sentence plus reference, the raw message only in the log', async () => {
    vi.mocked(createMatchingSession).mockRejectedValueOnce(new Error('raw internal detail'))
    const res = await runWithRequestId('req-ait-1', () => aitSessions(post('/api/ait/sessions')))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Đã có lỗi hệ thống. Vui lòng thử lại.', reference: 'req-ait-1' })
    expect(errors()[0].json.error.stack).toContain('raw internal detail')
  })
  it('AIT errorResponse: expected error keeps status silent; unknown error logs a stack and adds reference', async () => {
    const known = errorResponse(new Error('nice'), 'x', () => ({ status: 422 }))
    expect(known.status).toBe(422); expect(errors()).toHaveLength(0)
    const res = runWithRequestId('req-ait-2', () => errorResponse(new Error('kaput'), 'matching'))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Đã xảy ra lỗi kỹ thuật. Vui lòng thử lại sau.', error_code: 'INTERNAL_ERROR', reference: 'req-ait-2' })
    expect(errors()[0].json.error.stack).toContain('kaput')
  })
  it('IAC chatErrorResponse: unknown error is 500 INTERNAL_ERROR with reference and a stack', async () => {
    const res = runWithRequestId('req-iac-1', () => chatErrorResponse(new Error('chat db')))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'Chat request failed' }, reference: 'req-iac-1' })
    expect(errors()[0].json.error.stack).toContain('chat db')
  })
  it('authResult: an unknown error is still 400 with the old message, but is logged; an AuthError is not', async () => {
    const res = await runWithRequestId('req-aut-1', () => authResult(() => { throw new Error('bcrypt worker crashed') }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error_message: 'Không thể hoàn tất yêu cầu.', error: 'Không thể hoàn tất yêu cầu.' })
    expect(errors()).toHaveLength(1); expect(errors()[0].json.error.stack).toContain('bcrypt worker crashed')
    lines.length = 0
    const known = await authResult(() => { throw new AuthError('Forbidden', 403) })
    expect(known.status).toBe(403); expect(errors()).toHaveLength(0)
  })
})
