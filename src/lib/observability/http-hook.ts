import http from 'node:http'
import { logger } from '../log'
import { requestContext, runWithRequestId } from '../log/context'
import { observeHttp } from './metrics'
import { resolveRequestId } from './request-id'
import { routeLabel } from './route-label'

// Request id, RED metrics and one access-log line for EVERY request (pages and API) without touching a route. Same idea as
// OpenTelemetry's http instrumentation: wrap http.Server.prototype.emit for 'request'. Next 14.2 creates its server before
// it calls register() in instrumentation.ts, and emit is looked up on the prototype, so the wrap also covers that server.
// Anything that goes wrong in the hook is swallowed: observability must never fail a request.
const QUIET_ROUTES = new Set(['/api/metrics', '/livez', '/readyz', 'static'])
const holder = globalThis as { __habHttpHooked?: boolean }
type Emit = (this: http.Server, event: string | symbol, ...args: unknown[]) => boolean

function begin(req: http.IncomingMessage, res: http.ServerResponse): string {
  const { requestId } = resolveRequestId(req.headers)
  req.headers['x-request-id'] = requestId
  res.setHeader('X-Request-Id', requestId)
  const started = process.hrtime.bigint()
  const url = req.url ?? ''
  const method = req.method ?? ''
  let done = false
  const finish = () => {
    if (done) return
    done = true
    try {
      const seconds = Number(process.hrtime.bigint() - started) / 1e9
      const route = routeLabel(url)
      const status = res.writableFinished ? res.statusCode : 499 // 499: the client went away before the response ended
      observeHttp(method, route, status, seconds)
      if (QUIET_ROUTES.has(route)) return
      runWithRequestId(requestId, () => logger[status >= 500 ? 'error' : 'info']('http request', {
        method: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method) ? method : 'other', route, status, duration_ms: Math.round(seconds * 1000),
      }))
    } catch { /* never break a request */ }
  }
  res.once('finish', finish); res.once('close', finish)
  return requestId
}

/** Installs the hook once per process. Returns the function that removes it (a second install returns a no-op). */
export function installHttpHook(): () => void {
  if (holder.__habHttpHooked) return () => undefined
  holder.__habHttpHooked = true
  const proto = http.Server.prototype as unknown as { emit: Emit }
  const hadOwn = Object.prototype.hasOwnProperty.call(proto, 'emit')
  const original = proto.emit
  proto.emit = function patchedEmit(this: http.Server, event: string | symbol, ...args: unknown[]): boolean {
    if (event !== 'request') return original.call(this, event, ...args)
    let requestId: string
    try { requestId = begin(args[0] as http.IncomingMessage, args[1] as http.ServerResponse) } catch { return original.call(this, event, ...args) }
    return requestContext.run({ requestId }, () => original.call(this, event, ...args))
  }
  return () => {
    if (hadOwn) proto.emit = original; else delete (proto as Partial<typeof proto>).emit
    holder.__habHttpHooked = false
  }
}
