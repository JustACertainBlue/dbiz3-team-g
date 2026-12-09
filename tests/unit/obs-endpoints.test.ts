import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const query = vi.fn()
const getDbClient = vi.fn(() => ({ query }))
vi.mock('@/lib/db/client', () => ({ getDbClient: () => getDbClient() }))

import { GET as livez } from '@/app/livez/route'
import { GET as readyz } from '@/app/readyz/route'
import { GET as metrics, dynamic as metricsDynamic, runtime as metricsRuntime } from '@/app/api/metrics/route'
import * as livezModule from '@/app/livez/route'
import * as readyzModule from '@/app/readyz/route'
import { getMetrics, resetMetricsForTests } from '@/lib/observability/metrics'
import { resetReadinessForTests } from '@/lib/observability/readiness'

beforeEach(() => { query.mockReset(); getDbClient.mockClear(); resetReadinessForTests(); resetMetricsForTests(); vi.stubEnv('DATABASE_APP_URL', 'postgresql://placeholder'); vi.stubEnv('METRICS_TOKEN', '') })
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs() })

describe('observability | /livez', () => {
  it('200 {"status":"pass"} without touching the database or any secret config', async () => {
    vi.stubEnv('DATABASE_APP_URL', '')
    const res = await livez(); expect(res.status).toBe(200); expect(await res.json()).toEqual({ status: 'pass' })
    expect(getDbClient).not.toHaveBeenCalled(); expect(res.headers.get('cache-control')).toBe('no-store')
  })
  it('is dynamic on the Node runtime', () => { for (const m of [livezModule, readyzModule]) { expect(m.dynamic).toBe('force-dynamic'); expect(m.runtime).toBe('nodejs') } })
})

describe('observability | /readyz', () => {
  it('200 pass when SELECT 1 works; sets hab_db_up 1', async () => {
    query.mockResolvedValue({ rows: [{ '?column?': 1 }] })
    const res = await readyz(); expect(res.status).toBe(200); expect(await res.json()).toEqual({ status: 'pass' })
    expect(query).toHaveBeenCalledWith('SELECT 1'); expect(await getMetrics().registry.metrics()).toMatch(/^hab_db_up 1$/m)
  })
  it('two calls inside 30 s run one query; after 30 s a new one', async () => {
    vi.useFakeTimers(); query.mockResolvedValue({ rows: [] })
    await readyz(); await readyz(); expect(query).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(29_000); await readyz(); expect(query).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2_000); await readyz(); expect(query).toHaveBeenCalledTimes(2)
  })
  it('simultaneous calls share one query', async () => {
    query.mockImplementation(() => new Promise(r => setTimeout(() => r({ rows: [] }), 10)))
    await Promise.all(Array.from({ length: 6 }, () => readyz())); expect(query).toHaveBeenCalledTimes(1)
  })
  it('503 {"status":"fail","checks":{"database":"error"}} when the query fails, without leaking the error; hab_db_up 0', async () => {
    query.mockRejectedValue(new Error('password authentication failed for user "hab_app" postgresql://u:p@h/db'))
    const res = await readyz(); const text = JSON.stringify(await res.json())
    expect(res.status).toBe(503); expect(JSON.parse(text)).toEqual({ status: 'fail', checks: { database: 'error' } }); expect(text).not.toMatch(/password|hab_app|postgresql/)
    expect(await getMetrics().registry.metrics()).toMatch(/^hab_db_up 0$/m)
  })
  it('503 with "timeout" when the query takes longer than 2 s; the failure is cached for 30 s, and recovery shows within 32 s', async () => {
    vi.useFakeTimers(); query.mockImplementation(() => new Promise(() => undefined))
    const pending = readyz(); await vi.advanceTimersByTimeAsync(2_000); const res = await pending
    expect(res.status).toBe(503); expect(await res.json()).toEqual({ status: 'fail', checks: { database: 'timeout' } })
    await readyz(); expect(query).toHaveBeenCalledTimes(1)
    query.mockResolvedValue({ rows: [] }); await vi.advanceTimersByTimeAsync(31_000)
    expect((await readyz()).status).toBe(200)
  })
  it('503 when DATABASE_APP_URL is not set (reports only that it is missing) and runs no query', async () => {
    vi.stubEnv('DATABASE_APP_URL', '')
    const res = await readyz(); expect(res.status).toBe(503); const body = await res.json()
    expect(body).toEqual({ status: 'fail', checks: { database: 'error', config: 'missing' } }); expect(query).not.toHaveBeenCalled()
  })
  it('never prints the value of DATABASE_APP_URL', async () => {
    vi.stubEnv('DATABASE_APP_URL', 'postgresql://hab_app.x:TopSecret@h/db'); query.mockRejectedValue(new Error('x'))
    expect(JSON.stringify(await (await readyz()).json())).not.toContain('TopSecret')
  })
})

describe('observability | /api/metrics', () => {
  const call = (auth?: string) => metrics(new Request('http://localhost/api/metrics', { headers: auth ? { authorization: auth } : {} }))
  it('404 when METRICS_TOKEN is not set (even with a header)', async () => { expect((await call()).status).toBe(404); expect((await call('Bearer anything')).status).toBe(404) })
  it('401 without an Authorization header or with a wrong / malformed token', async () => {
    vi.stubEnv('METRICS_TOKEN', 'right-token-123')
    for (const auth of [undefined, 'Bearer wrong-token-123', 'Bearer right-token-12', 'Bearer ', 'Basic right-token-123', 'right-token-123', 'Bearer right-token-123 extra']) {
      const res = await call(auth); expect(res.status, String(auth)).toBe(401); expect(res.headers.get('www-authenticate')).toMatch(/Bearer/); expect(await res.text()).not.toContain('right-token')
    }
  })
  it('200 Prometheus text with the right token; no-store; no database access', async () => {
    vi.stubEnv('METRICS_TOKEN', 'right-token-123')
    const res = await call('Bearer right-token-123'); expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/plain'); expect(res.headers.get('cache-control')).toBe('no-store')
    const text = await res.text(); expect(text).toContain('# TYPE http_requests_total counter'); expect(text).toContain('nodejs_eventloop_lag_p99_seconds'); expect(text).not.toContain('right-token')
    expect(getDbClient).not.toHaveBeenCalled(); expect(query).not.toHaveBeenCalled()
  })
  it('200 when the env var has a trailing newline or spaces (pasted token) and the header is exact', async () => {
    vi.stubEnv('METRICS_TOKEN', 'right-token-123\n')
    expect((await call('Bearer right-token-123')).status).toBe(200)
    vi.stubEnv('METRICS_TOKEN', '  right-token-123 ')
    expect((await call('Bearer right-token-123')).status).toBe(200)
    expect((await call('Bearer wrong-token-123')).status).toBe(401)
  })
  it('404 when METRICS_TOKEN is only whitespace', async () => { vi.stubEnv('METRICS_TOKEN', ' \n'); expect((await call('Bearer ')).status).toBe(404) })
  it('is dynamic on the Node runtime', () => { expect(metricsDynamic).toBe('force-dynamic'); expect(metricsRuntime).toBe('nodejs') })
})
