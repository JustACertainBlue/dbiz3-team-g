import { appendFileSync } from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, it, vi } from 'vitest'
import { withApplicationStore } from '@/lib/db/application-store'
import { invalidateReadCache, readCacheTtlMs } from '@/lib/db/read-cache'
import { sessionContextFor, type SessionContext } from '@/lib/auth/session'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { localPgEnabled, openLocalPg, type LocalPg } from '../helpers/local-pg'
import { meterPool, type ReadStat } from '../helpers/pg-meter'
import { EGRESS6_FROM, EGRESS6_GENERATE, EGRESS6_TO } from '../helpers/egress6-data'
;(globalThis as { React?: typeof React }).React = React

// Egress round 6 read meter: rows and bytes that /admin (HDT, UBND, a 31-day range) and the screen 22 history
// (GET /api/ait/sessions) pull from PostgreSQL. Opt-in, on a throw-away LOCAL database that this file reseeds and fills with
// deterministic generated rows (tests/helpers/egress6-data.ts; no production data):
//   HAB_MEASURE=1 HAB_LOCAL_PG_URL=postgresql://me@localhost:5432/hab_tmp_egress6 npx vitest run tests/postgres-local/admin-reads.test.ts
// HAB_MEASURE_OUT=<file> appends one JSON line per scenario. The same file runs before and after round 6.
let viewer: SessionContext
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => undefined, set: () => {} }), headers: () => new Headers() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }), usePathname: () => '/admin', useSearchParams: () => new URLSearchParams(), redirect: () => { throw new Error('redirect') }, notFound: () => { throw new Error('notFound') } }))
vi.mock('@/lib/auth/server-session', () => ({ currentServerSession: async () => viewer }))

const enabled = localPgEnabled() && process.env.HAB_MEASURE === '1'

describe.skipIf(!enabled)('egress round 6 read meter | generated bookings, chats and AI sessions on a local database', () => {
  let pg: LocalPg, stat: { start(): void; stop(): ReadStat }
  const results: Record<string, ReadStat> = {}
  const measure = async (label: string, as: SessionContext, work: () => Promise<unknown>) => {
    viewer = as
    invalidateReadCache()
    await withApplicationStore(pg.store, async () => { await work() }) // warm the in-process read cache, as a running server has it
    stat.start()
    await withApplicationStore(pg.store, async () => { await work() })
    results[label] = stat.stop()
    if (process.env.HAB_MEASURE_OUT) appendFileSync(process.env.HAB_MEASURE_OUT, JSON.stringify({ label, ...results[label] }) + '\n')
  }

  beforeAll(async () => {
    process.env.HAB_READ_CACHE_SECONDS = String(readCacheTtlMs({ NODE_ENV: 'production' }) / 1000)
    pg = openLocalPg(6)
    await pg.reseed()
    await pg.pool.query(EGRESS6_GENERATE)
    stat = meterPool(pg.pool)
  })
  afterAll(async () => {
    console.log(JSON.stringify(Object.fromEntries(Object.entries(results).map(([label, value]) => [label, { rows: value.rows, bytes: value.bytes, queries: value.queries }])), null, 2))
    await pg?.close()
  })

  it('/admin as HDT and UBND over 31 days, and the screen 22 history', async () => {
    const counts = (await pg.pool.query(`SELECT (SELECT count(*) FROM public.bookings)::int AS bookings, (SELECT count(*) FROM public.booking_status_history)::int AS history,
      (SELECT count(*) FROM public.chat_sessions)::int AS chats, (SELECT count(*) FROM public.matching_messages)::int AS matching_messages`)).rows[0]
    console.log('generated', JSON.stringify(counts))
    const { default: AdminPage } = await import('@/app/admin/page')
    const searchParams = { from: EGRESS6_FROM, to: EGRESS6_TO }
    const hdt = await withApplicationStore(pg.store, () => sessionContextFor(DEMO_IDENTITIES.hdt))
    const ubnd = await withApplicationStore(pg.store, () => sessionContextFor(DEMO_IDENTITIES.ubnd))
    const agency = await withApplicationStore(pg.store, () => sessionContextFor(DEMO_IDENTITIES.agency))
    await measure('admin-hdt-31d', hdt, async () => renderToStaticMarkup(await AdminPage({ searchParams })))
    await measure('admin-ubnd-31d', ubnd, async () => renderToStaticMarkup(await AdminPage({ searchParams })))
    const sessions = await import('@/app/api/ait/sessions/route')
    await measure('ait-sessions-history', agency, async () => {
      const response = await sessions.GET(new Request('http://localhost/api/ait/sessions', { headers: { cookie: 'hab_demo_account=agency' } }))
      if (response.status !== 200) throw new Error(`/api/ait/sessions ${response.status} ${await response.text()}`)
      return response.json()
    })
  }, 180_000)
})
