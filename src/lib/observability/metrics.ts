import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from 'prom-client'

// Prometheus metrics (RED per route, USE for the pool, the hold-expiry scanner, database up). One registry per process,
// kept on globalThis because Next bundles instrumentation.ts and each route handler separately. No label ever holds an id,
// an e-mail or a URL: `route` comes from route-label.ts (fixed list), `method` and `status` are bounded here.
const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])
export const MAX_ROUTE_PAIRS = 150
const DURATION_BUCKETS = [0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30]

interface PoolLike { totalCount: number; idleCount: number; waitingCount: number }
export interface Observability {
  registry: Registry
  httpRequests: Counter<'method' | 'route' | 'status'>
  httpDuration: Histogram<'method' | 'route'>
  dbPool: Gauge<'state'>
  dbUp: Gauge
  expiryRuns: Counter<'result'>
  expiryExpired: Counter
  expiryLastSuccess: Gauge
  dbRowsRead: Counter<'table' | 'op'>
  dbReadBytes: Counter<'table'>
  pairs: Set<string>
}
const holder = globalThis as { __habObservability?: Observability; __habPostgresPool?: PoolLike }

function create(): Observability {
  const registry = new Registry()
  collectDefaultMetrics({ register: registry })
  const observability: Observability = {
    registry,
    pairs: new Set(),
    httpRequests: new Counter({ name: 'http_requests_total', help: 'HTTP requests by method, normalised route and status code.', labelNames: ['method', 'route', 'status'], registers: [registry] }),
    httpDuration: new Histogram({ name: 'http_request_duration_seconds', help: 'HTTP request duration in seconds by method and normalised route.', labelNames: ['method', 'route'], buckets: DURATION_BUCKETS, registers: [registry] }),
    dbPool: new Gauge({
      name: 'db_pool_connections', help: 'PostgreSQL pool connections by state (read from the pool object, no query).', labelNames: ['state'], registers: [registry],
      collect() {
        const pool = holder.__habPostgresPool
        this.set({ state: 'total' }, pool?.totalCount ?? 0); this.set({ state: 'idle' }, pool?.idleCount ?? 0); this.set({ state: 'waiting' }, pool?.waitingCount ?? 0)
      },
    }),
    dbUp: new Gauge({ name: 'hab_db_up', help: 'Database reachable on the last signal (scanner tick or /readyz): 1 yes, 0 no; absent until the first signal.', registers: [registry] }),
    expiryRuns: new Counter({ name: 'hab_hold_expiry_runs_total', help: 'Hold-expiry scanner ticks by result.', labelNames: ['result'], registers: [registry] }),
    expiryExpired: new Counter({ name: 'hab_hold_expiry_expired_total', help: 'On hold bookings cancelled by the scanner.', registers: [registry] }),
    expiryLastSuccess: new Gauge({ name: 'hab_hold_expiry_last_success_timestamp_seconds', help: 'Unix time of the last successful scanner tick; absent until the first one.', registers: [registry] }),
    // Egress round 4: what the app pulls from PostgreSQL (Supabase bills it as Shared Pooler Egress). `table` is a persisted
    // table name (bounded by the schema, about 60), `op` one of DB_READ_OPS.
    dbRowsRead: new Counter({ name: 'db_rows_read_total', help: 'Rows returned to the app by SELECTs, by table and store operation.', labelNames: ['table', 'op'], registers: [registry] }),
    dbReadBytes: new Counter({ name: 'db_read_bytes_estimate_total', help: 'Estimated bytes of those rows (UTF-8 length of each value, 4 bytes per cell framing), by table.', labelNames: ['table'], registers: [registry] }),
  }
  initialise(observability)
  return observability
}

/** Labelless gauges start at 0 in prom-client; these two must stay absent until a real value exists. */
function initialise(o: Observability): void {
  o.dbUp.remove(); o.expiryLastSuccess.remove()
  o.expiryRuns.inc({ result: 'ok' }, 0); o.expiryRuns.inc({ result: 'error' }, 0)
}

export function getMetrics(): Observability { return (holder.__habObservability ??= create()) }

export function resetMetricsForTests(): void {
  const o = getMetrics()
  o.registry.resetMetrics(); o.pairs.clear(); initialise(o)
}

/** Counts one finished HTTP request. `route` must already be a route-label.ts label. */
export function observeHttp(method: string, route: string, status: number, seconds: number): void {
  const o = getMetrics()
  const methodLabel = METHODS.has(method) ? method : 'other'
  let routeLabel = route
  if (routeLabel !== 'other' && routeLabel !== 'static') {
    const pair = `${methodLabel} ${routeLabel}`
    if (!o.pairs.has(pair)) { if (o.pairs.size >= MAX_ROUTE_PAIRS) routeLabel = 'other'; else o.pairs.add(pair) }
  }
  const statusLabel = Number.isInteger(status) && status >= 100 && status <= 599 ? String(status) : 'other'
  o.httpRequests.inc({ method: methodLabel, route: routeLabel, status: statusLabel })
  o.httpDuration.observe({ method: methodLabel, route: routeLabel }, seconds)
}

/** Store operations a read is labelled with (fixed list: anything else is `other`). */
export const DB_READ_OPS = ['all', 'where', 'select', 'project', 'find_by', 'aggregate', 'hold', 'list', 'scoped_tx', 'legacy_tx', 'legacy_write'] as const
export type DbReadOp = typeof DB_READ_OPS[number]
const TABLE_LABEL = /^[a-z][a-z0-9_]{0,62}$/

/** Cheap wire-size estimate of returned rows, close to PostgreSQL's text-protocol DataRow: per cell a 4-byte length plus
 *  the UTF-8 bytes of the value as text (numbers and booleans by their text length, json/arrays by their JSON text, dates
 *  as 24 bytes). Column names travel once per query and are not counted. One pass over the cells, no row serialisation. */
export function estimateRowBytes(rows: readonly Record<string, unknown>[]): number {
  let bytes = 0
  for (const row of rows) for (const key in row) {
    const value = row[key]
    bytes += 4
    if (value === null || value === undefined) continue
    if (typeof value === 'string') bytes += Buffer.byteLength(value)
    else if (value instanceof Date) bytes += 24
    else if (typeof value === 'object') bytes += Buffer.byteLength(JSON.stringify(value))
    else bytes += String(value).length
  }
  return bytes
}

/** Counts one SELECT result. Never throws: metrics must not break a read. */
export function recordDbRead(table: string, op: DbReadOp, rows: readonly Record<string, unknown>[]): void {
  try {
    const o = getMetrics()
    const tableLabel = TABLE_LABEL.test(table) ? table : 'other'
    const opLabel = (DB_READ_OPS as readonly string[]).includes(op) ? op : 'other'
    o.dbRowsRead.inc({ table: tableLabel, op: opLabel }, rows.length)
    if (rows.length) o.dbReadBytes.inc({ table: tableLabel }, estimateRowBytes(rows))
  } catch { /* metrics are best effort */ }
}

export function setDbUp(up: boolean): void { getMetrics().dbUp.set(up ? 1 : 0) }

export function recordExpiryRun(result: 'ok' | 'error', expired: number): void {
  const o = getMetrics()
  o.expiryRuns.inc({ result })
  if (result === 'ok') { if (expired > 0) o.expiryExpired.inc(expired); o.expiryLastSuccess.set(Date.now() / 1000) }
}
