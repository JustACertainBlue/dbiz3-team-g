import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installHttpHook } from '@/lib/observability/http-hook'
import { getMetrics, resetMetricsForTests } from '@/lib/observability/metrics'
import { logger } from '@/lib/log'

type Line = { level: string; json: Record<string, unknown>; raw: string }
function capture() {
  const lines: Line[] = []
  for (const [m, l] of [['info', 'INFO'], ['warn', 'WARN'], ['error', 'ERROR']] as const) vi.spyOn(console, m).mockImplementation((raw?: unknown, ..._rest: unknown[]) => { lines.push({ level: l, raw: String(raw), json: JSON.parse(String(raw)) }) })
  return lines
}
let uninstall: () => void
let server: http.Server
let port: number
let handler: http.RequestListener
beforeEach(async () => {
  resetMetricsForTests(); uninstall = installHttpHook()
  handler = (req, res) => { res.statusCode = 200; res.end('ok') }
  server = http.createServer((req, res) => handler(req, res))
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r)); port = (server.address() as AddressInfo).port
})
afterEach(async () => { await new Promise(r => server.close(r)); uninstall(); vi.restoreAllMocks() })
const get = (path: string, headers: Record<string, string> = {}, method = 'GET') => new Promise<{ status: number; headers: http.IncomingHttpHeaders }>((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port, path, method, headers }, res => { res.resume(); res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers })) })
  req.on('error', reject); req.end()
})
const settle = () => new Promise(r => setTimeout(r, 30))

describe('observability | http hook', () => {
  it('sets X-Request-Id, logs one access line without query or identity, and counts the request', async () => {
    const lines = capture()
    const res = await get('/api/auth/session?token=abc&email=a@b.co', { cookie: 'hab_session=zzz', 'x-forwarded-for': '1.2.3.4' }); await settle()
    expect(res.headers['x-request-id']).toMatch(/^[A-Za-z0-9_-]{1,64}$/)
    const access = lines.filter(l => l.json.message === 'http request'); expect(access).toHaveLength(1)
    expect(access[0].json).toMatchObject({ level: 'INFO', method: 'GET', route: '/api/auth/session', status: 200, request_id: res.headers['x-request-id'] })
    expect(typeof access[0].json.duration_ms).toBe('number')
    expect(access[0].raw).not.toMatch(/token|abc|a@b\.co|zzz|1\.2\.3\.4|127\.0\.0\.1/)
    const text = await getMetrics().registry.metrics()
    expect(text).toContain('http_requests_total{method="GET",route="/api/auth/session",status="200"} 1')
    expect(text).toMatch(/http_request_duration_seconds_bucket\{le="0\.025",method="GET",route="\/api\/auth\/session"\} \d/)
    expect(text).toContain('http_request_duration_seconds_count{method="GET",route="/api/auth/session"} 1')
  })
  it('keeps a valid client id, replaces an invalid one, and uses a traceparent trace-id', async () => {
    capture()
    expect((await get('/login', { 'x-request-id': 'client-id_1' })).headers['x-request-id']).toBe('client-id_1')
    const bad = (await get('/login', { 'x-request-id': 'bad id;x' })).headers['x-request-id']; expect(bad).not.toBe('bad id;x'); expect(bad).toMatch(/^[A-Za-z0-9_-]{1,64}$/)
    expect((await get('/login', { traceparent: '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01' })).headers['x-request-id']).toBe('0af7651916cd43dd8448eb211c80319c')
  })
  it('runs the handler inside the request context, so logger lines carry request_id', async () => {
    const lines = capture()
    handler = async (_req, res) => { await new Promise(r => setTimeout(r, 5)); logger.info('inside handler'); res.end('ok') }
    const res = await get('/login'); await settle()
    expect(lines.find(l => l.json.message === 'inside handler')!.json.request_id).toBe(res.headers['x-request-id'])
  })
  it('handler sees the request id in req.headers', async () => {
    capture(); let seen = ''
    handler = (req, res) => { seen = String(req.headers['x-request-id']); res.end('ok') }
    const res = await get('/login', { 'x-request-id': 'abc' }); expect(seen).toBe('abc'); expect(res.headers['x-request-id']).toBe('abc')
  })
  it('status >= 500 logs at ERROR, 4xx at INFO', async () => {
    const lines = capture()
    handler = (_req, res) => { res.statusCode = 503; res.end() }; await get('/villages'); await settle()
    handler = (_req, res) => { res.statusCode = 404; res.end() }; await get('/villages'); await settle()
    const access = lines.filter(l => l.json.message === 'http request')
    expect(access.map(l => [l.level, l.json.status])).toEqual([['ERROR', 503], ['INFO', 404]])
  })
  it('skips the access log for /api/metrics, /livez, /readyz, static and favicon, but still counts them', async () => {
    const lines = capture()
    for (const p of ['/api/metrics', '/livez', '/readyz', '/_next/static/a.js', '/favicon.ico']) await get(p)
    await settle(); expect(lines.filter(l => l.json.message === 'http request')).toHaveLength(0)
    const text = await getMetrics().registry.metrics()
    expect(text).toContain('route="/livez"'); expect(text).toContain('route="static"')
  })
  it('unknown paths and unusual methods get the "other" label', async () => {
    capture(); await get('/wp-admin/setup.php?x=1'); await get('/login', {}, 'PROPFIND'); await settle()
    const text = await getMetrics().registry.metrics()
    expect(text).toContain('route="other"'); expect(text).toContain('method="other"'); expect(text).not.toContain('wp-admin'); expect(text).not.toContain('PROPFIND')
  })
  it('other server events pass through, and a failing hook never breaks the request', async () => {
    capture()
    const ok = await get('/login'); expect(ok.status).toBe(200)
    vi.spyOn(getMetrics().httpRequests, 'inc').mockImplementation(() => { throw new Error('boom') })
    const res = await get('/login'); await settle(); expect(res.status).toBe(200)
  })
  it('installing twice patches once and uninstall restores the original emit', async () => {
    const again = installHttpHook(); const emit = http.Server.prototype.emit; again(); expect(http.Server.prototype.emit).toBe(emit)
    uninstall(); expect(Object.prototype.hasOwnProperty.call(http.Server.prototype, 'emit')).toBe(false); uninstall = installHttpHook()
  })
})
