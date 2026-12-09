import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { internalErrorBody, isExpectedError, logRouteError } from '@/lib/log/route-error'
import { runWithRequestId } from '@/lib/log/context'

// M4: one ERROR line with a redacted stack and the request id for every unexpected 500; expected business errors stay silent.
type Line = { level: string; json: Record<string, any>; raw: string }
function capture(): Line[] {
  const lines: Line[] = []
  for (const [method, level] of [['info', 'INFO'], ['warn', 'WARN'], ['error', 'ERROR']] as const) {
    vi.spyOn(console, method).mockImplementation((raw?: unknown, ..._rest: unknown[]) => { lines.push({ level, raw: String(raw), json: JSON.parse(String(raw)) }) })
  }
  return lines
}
class BusinessError extends Error { constructor(message: string, readonly statusCode: number) { super(message) } }
class StatusError extends Error { constructor(message: string, readonly status: number) { super(message) } }

describe('route error logging | helper', () => {
  beforeEach(() => { vi.stubEnv('LOG_LEVEL', '') })
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs() })

  it('writes one ERROR line with route, op, request_id and a stack, and returns the request id', () => {
    const lines = capture()
    const reference = runWithRequestId('req-abc-123', () => logRouteError(new TypeError('boom'), { route: '/api/x', op: 'do thing' }))
    expect(reference).toBe('req-abc-123')
    expect(lines).toHaveLength(1)
    const j = lines[0].json
    expect(lines[0].level).toBe('ERROR'); expect(j.level).toBe('ERROR')
    expect(j.request_id).toBe('req-abc-123'); expect(j.route).toBe('/api/x'); expect(j.op).toBe('do thing')
    expect(j.error.type).toBe('TypeError'); expect(j.error.message).toBe('boom')
    expect(j.error.stack).toContain('TypeError: boom'); expect(j.error.stack).toContain('route-error.test')
  })
  it('redacts e-mail, connection strings and tokens in the message and the stack', () => {
    const lines = capture()
    const error = new Error('connect postgres://hab:secret-pw@db.example.com:5432/app failed for owner@example.com password=hunter2')
    runWithRequestId('r1', () => logRouteError(error, { route: '/api/x', op: 'op' }))
    expect(lines[0].raw).not.toContain('secret-pw'); expect(lines[0].raw).not.toContain('postgres://')
    expect(lines[0].raw).not.toContain('owner@example.com'); expect(lines[0].raw).not.toContain('hunter2')
    expect(lines[0].json.error.stack).not.toContain('secret-pw')
  })
  it('does not log expected business errors (status below 500) and still returns the id', () => {
    const lines = capture()
    for (const error of [new BusinessError('nope', 409), new StatusError('nope', 403), Object.assign(new Error('x'), { statusCode: 404 })]) {
      expect(isExpectedError(error)).toBe(true)
      runWithRequestId('r2', () => logRouteError(error, { route: '/api/x', op: 'op' }))
    }
    expect(lines.filter(l => l.level === 'ERROR')).toHaveLength(0)
  })
  it('treats an error that declares a 503 (planned "service not available", e.g. e-mail not configured) as expected', () => {
    const lines = capture()
    const error = new StatusError('Email chưa được cấu hình', 503)
    expect(isExpectedError(error)).toBe(true)
    logRouteError(error, { route: '/api/x', op: 'op' })
    expect(lines.filter(l => l.level === 'ERROR')).toHaveLength(0)
  })
  it('treats a 500-status error, a plain Error and a non-Error as unexpected', () => {
    const lines = capture()
    for (const error of [new BusinessError('invariant', 500), new Error('plain'), 'a string', undefined]) {
      expect(isExpectedError(error)).toBe(false)
      logRouteError(error, { route: '/api/x', op: 'op' })
    }
    expect(lines.filter(l => l.level === 'ERROR')).toHaveLength(4)
  })
  it('treats input errors (ZodError, SyntaxError) as expected', () => {
    const zod = Object.assign(new Error('bad'), { name: 'ZodError' })
    expect(isExpectedError(zod)).toBe(true); expect(isExpectedError(new SyntaxError('Unexpected token'))).toBe(true)
  })
  it('internalErrorBody keeps the body and adds reference only when a request id exists', () => {
    capture()
    const body = { error: { code: 'BOOKING_FAILED', message: 'Booking could not be created' } }
    const withId = runWithRequestId('req-9', () => internalErrorBody(new Error('boom'), { route: '/api/x', op: 'op' }, body))
    expect(withId).toEqual({ ...body, reference: 'req-9' })
    expect(internalErrorBody(new Error('boom'), { route: '/api/x', op: 'op' }, body)).toEqual(body)
  })
  it('internalErrorBody leaves the body untouched for an expected error', () => {
    const lines = capture()
    const body = { error: 'Conflict' }
    expect(runWithRequestId('r', () => internalErrorBody(new BusinessError('c', 409), { route: '/api/x', op: 'op' }, body))).toEqual(body)
    expect(lines).toHaveLength(0)
  })
})
