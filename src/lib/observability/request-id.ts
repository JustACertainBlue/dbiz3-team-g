import { randomUUID } from 'node:crypto'

// X-Request-Id from a client is accepted only when it is short and made of [A-Za-z0-9_-]: it goes into logs and into a
// response header, so anything else (spaces, line breaks) is replaced by a fresh id. traceparent follows W3C Trace Context.
const REQUEST_ID = /^[A-Za-z0-9_-]{1,64}$/
const TRACEPARENT = /^([0-9a-f]{2})-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})(-.*)?$/

export interface ResolvedRequestId { requestId: string; source: 'x-request-id' | 'traceparent' | 'generated' }
type Headers = Record<string, string | string[] | undefined>

export function traceIdOf(value: string): string | null {
  const match = TRACEPARENT.exec(value)
  if (!match) return null
  const [, version, traceId, parentId, , extra] = match
  if (version === 'ff' || /^0+$/.test(traceId) || /^0+$/.test(parentId)) return null
  if (version === '00' && extra) return null
  return traceId
}

export function resolveRequestId(headers: Headers): ResolvedRequestId {
  const given = headers['x-request-id']
  if (typeof given === 'string' && REQUEST_ID.test(given)) return { requestId: given, source: 'x-request-id' }
  const parent = headers.traceparent
  const trace = typeof parent === 'string' ? traceIdOf(parent) : null
  if (trace) return { requestId: trace, source: 'traceparent' }
  return { requestId: randomUUID(), source: 'generated' }
}
