import { createHash, timingSafeEqual } from 'node:crypto'
import { getMetrics } from '@/lib/observability/metrics'

// Prometheus scrape endpoint (Grafana Cloud Metrics Endpoint, every 60 s, Bearer token). Off (404) unless METRICS_TOKEN is
// set. Reads process memory only: no database.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const digest = (value: string) => createHash('sha256').update(value).digest()
const NO_STORE = { 'Cache-Control': 'no-store' }

export async function GET(request: Request) {
  const token = process.env.METRICS_TOKEN?.trim() // a pasted token often ends in a newline
  if (!token) return new Response('Not Found', { status: 404, headers: NO_STORE })
  const given = /^Bearer (\S+)$/.exec(request.headers.get('authorization') ?? '')?.[1]
  if (!given || !timingSafeEqual(digest(given), digest(token))) {
    return new Response('Unauthorized', { status: 401, headers: { ...NO_STORE, 'WWW-Authenticate': 'Bearer realm="metrics"' } })
  }
  const { registry } = getMetrics()
  return new Response(await registry.metrics(), { status: 200, headers: { ...NO_STORE, 'Content-Type': registry.contentType } })
}
