import { beforeEach, describe, expect, it } from 'vitest'
import { getMetrics, observeHttp, resetMetricsForTests, setDbUp, recordExpiryRun } from '@/lib/observability/metrics'

const ALLOWED = new Set(['method', 'route', 'status', 'state', 'result', 'le'])
describe('observability | metrics', () => {
  beforeEach(() => resetMetricsForTests())
  it('declares the HTTP metrics with the agreed names, labels and buckets', async () => {
    observeHttp('GET', '/login', 200, 0.03)
    const text = await getMetrics().registry.metrics()
    expect(text).toContain('# TYPE http_requests_total counter'); expect(text).toContain('# TYPE http_request_duration_seconds histogram')
    for (const le of ['0.025', '0.05', '0.1', '0.25', '0.5', '1', '2.5', '5', '10', '+Inf']) expect(text).toContain(`le="${le}"`)
    expect(text).not.toContain('le="0.01"')
  })
  it('includes the Node default metrics, with event-loop lag', async () => {
    const text = await getMetrics().registry.metrics()
    expect(text).toContain('nodejs_eventloop_lag_p99_seconds'); expect(text).toContain('process_cpu_user_seconds_total')
  })
  it('no custom series has a label outside the allowed list', async () => {
    observeHttp('GET', '/login', 200, 0.1); observeHttp('POST', '/api/auth/login', 401, 0.2); setDbUp(true); recordExpiryRun('ok', 1); recordExpiryRun('error', 0)
    const json = await getMetrics().registry.getMetricsAsJSON()
    const custom = json.filter(m => /^(http_|db_|hab_)/.test(m.name)); expect(custom.length).toBeGreaterThanOrEqual(6)
    for (const metric of custom) for (const value of metric.values) for (const key of Object.keys(value.labels)) expect(ALLOWED.has(key), `${metric.name}{${key}}`).toBe(true)
  })
  it('caps distinct (method, route) pairs at 150; the rest go to route="other"; unusual methods become "other"', async () => {
    observeHttp('PROPFIND', '/login', 200, 0.01)
    for (let i = 0; i < 400; i++) observeHttp('GET', `/r${i}`, 200, 0.01)
    observeHttp('GET', '/r3', 200, 0.01)
    const json = await getMetrics().registry.getMetricsAsJSON()
    const counter = json.find(m => m.name === 'http_requests_total')!
    const routes = new Set(counter.values.map(v => `${v.labels.method} ${v.labels.route}`))
    expect(routes.size).toBeLessThanOrEqual(151); expect(routes.has('GET other')).toBe(true); expect(routes.has('GET /r3')).toBe(true)
    expect([...routes].some(r => r.startsWith('PROPFIND'))).toBe(false); expect(routes.has('other /login')).toBe(true)
  })
  it('status is a 3-digit code, anything else is "other"', async () => {
    observeHttp('GET', '/login', 200, 0.01); observeHttp('GET', '/login', 0, 0.01); observeHttp('GET', '/login', 9999, 0.01)
    const counter = (await getMetrics().registry.getMetricsAsJSON()).find(m => m.name === 'http_requests_total')!
    expect(counter.values.map(v => v.labels.status).sort()).toEqual(['200', 'other'])
  })
  it('db_pool_connections reads the pool object (and is 0 when there is none), without a query', async () => {
    let text = await getMetrics().registry.metrics()
    expect(text).toMatch(/db_pool_connections\{state="total"\} 0/)
    ;(globalThis as { __habPostgresPool?: unknown }).__habPostgresPool = { totalCount: 5, idleCount: 3, waitingCount: 1 }
    text = await getMetrics().registry.metrics()
    expect(text).toContain('db_pool_connections{state="total"} 5'); expect(text).toContain('db_pool_connections{state="idle"} 3'); expect(text).toContain('db_pool_connections{state="waiting"} 1')
    delete (globalThis as { __habPostgresPool?: unknown }).__habPostgresPool
  })
  it('the registry is shared through globalThis (route handlers and instrumentation are separate bundles)', () => {
    expect(getMetrics()).toBe(getMetrics()); expect((globalThis as { __habObservability?: unknown }).__habObservability).toBeDefined()
  })
})
