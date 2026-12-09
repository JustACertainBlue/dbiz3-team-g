import { getDbClient } from '../db/client'
import { logger } from '../log'
import { setDbUp } from './metrics'

// /readyz: SELECT 1 with a 2 s timeout. The result (pass or fail) is cached for 30 s and concurrent callers share one
// query, so probes cost at most 2 queries a minute and an outage does not hammer the database. Also feeds hab_db_up.
export const READINESS_TTL_MS = 30_000
export const READINESS_TIMEOUT_MS = 2_000
export type ReadinessResult = { ok: true } | { ok: false; checks: { database: 'timeout' | 'error'; config?: 'missing' } }
interface State { at: number; result?: ReadinessResult; inflight?: Promise<ReadinessResult> }
const holder = globalThis as { __habReadiness?: State }
const state = (): State => (holder.__habReadiness ??= { at: 0 })

export function resetReadinessForTests(): void { holder.__habReadiness = { at: 0 } }

async function probe(): Promise<ReadinessResult> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const outcome = await Promise.race([
      getDbClient().query('SELECT 1').then(() => 'pass' as const),
      new Promise<'timeout'>(resolve => { timer = setTimeout(() => resolve('timeout'), READINESS_TIMEOUT_MS) }),
    ])
    return outcome === 'pass' ? { ok: true } : { ok: false, checks: { database: 'timeout' } }
  } catch (error) {
    logger.warn('readiness probe failed', {}, error)
    return { ok: false, checks: { database: 'error' } }
  } finally { if (timer) clearTimeout(timer) }
}

export function checkReadiness(env: Record<string, string | undefined> = process.env): Promise<ReadinessResult> {
  if (!env.DATABASE_APP_URL) { setDbUp(false); return Promise.resolve({ ok: false, checks: { database: 'error', config: 'missing' } }) } // only "set or not", never the value
  const s = state()
  if (s.result && Date.now() - s.at < READINESS_TTL_MS) return Promise.resolve(s.result)
  if (s.inflight) return s.inflight
  s.inflight = probe().then(result => { s.result = result; s.at = Date.now(); s.inflight = undefined; setDbUp(result.ok); return result })
  return s.inflight
}
