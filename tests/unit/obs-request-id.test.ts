import { describe, expect, it } from 'vitest'
import { resolveRequestId } from '@/lib/observability/request-id'

const TP = '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01'
describe('observability | request id', () => {
  it('keeps a valid X-Request-Id from the client', () => {
    expect(resolveRequestId({ 'x-request-id': 'abc_DEF-123' })).toEqual({ requestId: 'abc_DEF-123', source: 'x-request-id' })
    expect(resolveRequestId({ 'x-request-id': 'a'.repeat(64) }).source).toBe('x-request-id')
  })
  it('rejects ids that are too long, have other characters, or try to inject a line break', () => {
    for (const bad of ['a'.repeat(65), 'a b', 'a;b', 'a/b', 'é', '', 'abc\r\nSet-Cookie: x=1', 'abc\nX-Evil: 1', '<script>']) {
      const out = resolveRequestId({ 'x-request-id': bad })
      expect(out.source).toBe('generated'); expect(out.requestId).toMatch(/^[A-Za-z0-9_-]{1,64}$/); expect(out.requestId).not.toBe(bad)
    }
    expect(resolveRequestId({ 'x-request-id': ['a', 'b'] }).source).toBe('generated')
  })
  it('uses the trace-id of a valid W3C traceparent when there is no X-Request-Id', () => {
    expect(resolveRequestId({ traceparent: TP })).toEqual({ requestId: '0af7651916cd43dd8448eb211c80319c', source: 'traceparent' })
    expect(resolveRequestId({ 'x-request-id': 'mine', traceparent: TP }).requestId).toBe('mine')
    expect(resolveRequestId({ 'x-request-id': 'bad id', traceparent: TP }).requestId).toBe('0af7651916cd43dd8448eb211c80319c')
  })
  it('rejects an invalid traceparent', () => {
    for (const bad of [
      'ff-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01', '00-00000000000000000000000000000000-b7ad6b7169203331-01',
      '00-0af7651916cd43dd8448eb211c80319c-0000000000000000-01', '00-0AF7651916CD43DD8448EB211C80319C-b7ad6b7169203331-01',
      '00-0af7651916cd43dd8448eb211c8031-b7ad6b7169203331-01', `${TP}-extra`, 'garbage', `${TP}\r\nX: 1`,
    ]) expect(resolveRequestId({ traceparent: bad }).source).toBe('generated')
  })
  it('generates a different id each time', () => {
    expect(resolveRequestId({}).requestId).not.toBe(resolveRequestId({}).requestId)
  })
})
