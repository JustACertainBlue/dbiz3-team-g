import type { ApplicationStore } from '@/lib/db/application-store'

// H24 latency meter. Every store call waits for the next "round"; all calls issued before the round fires (same
// synchronous chain + microtasks, e.g. a Promise.all) share it. `rounds` is therefore the number of database round
// trips a request makes one after the other: on Render each one costs a full network round trip to Supabase.
export interface RoundMeter {
  rounds: number
  calls: number
  reset(): void
}

export function roundStore(inner: ApplicationStore): { store: ApplicationStore; meter: RoundMeter } {
  const meter: RoundMeter = { rounds: 0, calls: 0, reset() { this.rounds = 0; this.calls = 0 } }
  let waiting: Array<() => void> = []
  const gate = () => new Promise<void>(resolve => {
    waiting.push(resolve)
    meter.calls += 1
    if (waiting.length === 1) setTimeout(() => { meter.rounds += 1; const batch = waiting; waiting = []; for (const go of batch) go() }, 0)
  })
  const source = inner as unknown as Record<string, unknown>
  const store: Record<string, unknown> = {}
  for (const key of ['all', 'find', 'where', 'project', 'dueHolds', 'activeAgencies', 'providerBookingCounts', 'providerBookingPage', 'exploreQuality', 'snapshot',
    'insert', 'update', 'remove', 'updateWhere', 'removeWhere', 'applyBatch', 'transaction', 'atomic']) {
    const method = source[key] as ((...args: unknown[]) => Promise<unknown>) | undefined
    if (!method) continue
    // atomic() only wraps other store calls; they are metered themselves.
    store[key] = key === 'atomic' ? method.bind(inner) : async (...args: unknown[]) => { await gate(); return method.apply(inner, args) }
  }
  return { store: store as unknown as ApplicationStore, meter }
}
