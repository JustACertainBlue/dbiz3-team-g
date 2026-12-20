import { appendFileSync } from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { Pool } from 'pg'
import { createDbClient } from '@/lib/db/client'
import { AsyncPostgresStore } from '@/lib/db/async-store'
import { withApplicationStore } from '@/lib/db/application-store'
import { invalidateReadCache, readCacheTtlMs } from '@/lib/db/read-cache'
import type { SessionContext } from '@/lib/auth/session'
import { localPgEnabled, LOCAL_PG_URL } from '../helpers/local-pg'
;(globalThis as { React?: typeof React }).React = React

// Page read meter (egress round 4): rows and bytes each page view pulls from PostgreSQL, per table, on a local COPY of a
// production backup (synthetic data). Opt-in, read-mostly (a due hold may expire, Explore may store a ranking snapshot):
//   HAB_MEASURE=1 HAB_LOCAL_PG_URL=postgresql://me@localhost:5432/hab_tmp_egress4 npx vitest run tests/postgres-local/page-reads.test.ts
// HAB_MEASURE_OUT=<file> appends one JSON line per page. The same file runs unchanged before and after round 4.
// "cold" = empty in-process read cache; "warm" = the next view within the cache TTL (what AutoRefresh pays every 15 s);
// "steady" = the third view (a first view may write, e.g. an Explore ranking snapshot, and so drop a cached table once).
const cookieJar = new Map<string, string>()
let viewer: SessionContext
vi.mock('next/headers', () => ({ cookies: () => ({ get: (name: string) => (cookieJar.has(name) ? { value: cookieJar.get(name) } : undefined), set: () => {} }), headers: () => new Headers() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), usePathname: () => '/', useSearchParams: () => new URLSearchParams(), redirect: () => { throw new Error('redirect') }, notFound: () => { throw new Error('notFound') } }))
vi.mock('@/lib/auth/server-session', () => ({ currentServerSession: async () => viewer }))

interface TableStat { rows: number; bytes: number; queries: number }
type Stat = Record<string, TableStat>
const enabled = localPgEnabled() && process.env.HAB_MEASURE === '1'

describe.skipIf(!enabled)('page read meter | local copy of production', () => {
  let pool: Pool, store: AsyncPostgresStore, recording: Stat | undefined
  const ids: Record<string, string> = {}
  beforeAll(async () => {
    process.env.HAB_READ_CACHE_SECONDS = String(readCacheTtlMs({ NODE_ENV: 'production' }) / 1000) // the production default
    pool = new Pool({ connectionString: LOCAL_PG_URL, max: 6 })
    const wrapped = new WeakSet<object>()
    const meter = (target: { query: (...args: any[]) => Promise<any> }) => {
      if (wrapped.has(target)) return
      wrapped.add(target)
      const query = target.query.bind(target)
      const count = (sql: string, result: any) => {
        if (!recording || !result || !/^\s*SELECT/i.test(sql) || /pg_class|pg_advisory|current_database/.test(sql)) return
        const table = /FROM\s+"[a-z_]+"\."([a-z_]+)"/i.exec(sql)?.[1] ?? 'other'
        const entry = recording[table] ??= { rows: 0, bytes: 0, queries: 0 }
        entry.queries += 1; entry.rows += result.rows?.length ?? 0; entry.bytes += Buffer.byteLength(JSON.stringify(result.rows ?? []))
      }
      // pg calls client.query(text, values, callback) for pool.query(): meter that form through the callback.
      target.query = (...args: any[]) => {
        const sql = String(typeof args[0] === 'string' ? args[0] : args[0]?.text ?? '')
        const last = args.length - 1
        if (typeof args[last] === 'function') {
          const callback = args[last]
          args[last] = (error: unknown, result: any) => { if (!error) count(sql, result); callback(error, result) }
          return query(...args)
        }
        return Promise.resolve(query(...args)).then((result: any) => { count(sql, result); return result })
      }
    }
    // pool.query() checks a client out through connect(callback), so metering the clients counts every statement once.
    const connect = pool.connect.bind(pool) as (callback?: (...args: any[]) => void) => any
    ;(pool as any).connect = (callback?: (error: unknown, client: any, release: unknown) => void) => callback
      ? connect((error: unknown, client: any, release: unknown) => { if (client) meter(client); callback(error, client, release) })
      : connect().then((client: any) => { meter(client); return client })
    store = new AsyncPostgresStore(createDbClient(pool))
    const one = async (sql: string) => (await pool.query(sql)).rows[0]
    const busy = await one(`SELECT agency_id, user_id FROM public.agency_profiles a WHERE EXISTS (SELECT 1 FROM public.bookings b WHERE b.agency_id=a.agency_id) ORDER BY (SELECT count(*) FROM public.bookings b WHERE b.agency_id=a.agency_id) DESC LIMIT 1`)
    ids.agency = busy.agency_id; ids.agencyUser = busy.user_id
    const explorer = await one(`SELECT s.session_id, s.agency_id, a.user_id FROM public.explore_sessions s JOIN public.agency_profiles a ON a.agency_id=s.agency_id WHERE s.ended_at IS NULL ORDER BY s.started_at DESC LIMIT 1`)
    ids.exploreSession = explorer.session_id; ids.exploreAgency = explorer.agency_id; ids.exploreUser = explorer.user_id
    const booked = await one(`SELECT b.experience_id, b.provider_id FROM public.bookings b JOIN public.experiences e ON e.experience_id=b.experience_id WHERE e.archived_at IS NULL GROUP BY 1,2 ORDER BY count(*) DESC LIMIT 1`)
    ids.experience = booked.experience_id; ids.provider = booked.provider_id
    const chat = await one(`SELECT p.chat_session_id FROM public.chat_participants p WHERE p.user_id='${ids.agencyUser}' ORDER BY (SELECT count(*) FROM public.chat_messages m WHERE m.chat_session_id=p.chat_session_id) DESC LIMIT 1`)
    ids.chat = chat?.chat_session_id ?? ''
  })
  afterAll(async () => { await pool?.end() })

  const agencySession = (agencyId: string, userId: string): SessionContext => ({ authenticated: true, role: 'Tour_Agency', agencyId, userId, providerId: null, villageId: null, adminType: null, permissions: [] } as unknown as SessionContext)
  const measure = async (label: string, run: () => Promise<unknown>) => {
    const views: Record<string, Stat> = {}
    invalidateReadCache()
    for (const view of ['cold', 'warm', 'steady'] as const) {
      recording = {}
      await withApplicationStore(store, async () => { await run() })
      views[view] = recording; recording = undefined
    }
    const total = (stat: Stat) => Object.values(stat).reduce((sum, entry) => ({ rows: sum.rows + entry.rows, bytes: sum.bytes + entry.bytes, queries: sum.queries + entry.queries }), { rows: 0, bytes: 0, queries: 0 })
    const line = { label, cold: { ...total(views.cold), byTable: views.cold }, warm: { ...total(views.warm), byTable: views.warm }, steady: { ...total(views.steady), byTable: views.steady } }
    const tables = (stat: Stat) => JSON.stringify(Object.fromEntries(Object.entries(stat).filter(([, entry]) => entry.rows).map(([table, entry]) => [table, entry.rows])))
    console.info(`PAGE ${label}: cold rows=${line.cold.rows} bytes=${line.cold.bytes} | warm rows=${line.warm.rows} bytes=${line.warm.bytes} ${tables(views.warm)} | steady rows=${line.steady.rows} bytes=${line.steady.bytes} ${tables(views.steady)}`)
    if (process.env.HAB_MEASURE_OUT) appendFileSync(process.env.HAB_MEASURE_OUT, JSON.stringify(line) + '\n')
    return line
  }
  const render = async (element: Promise<React.ReactElement>) => renderToStaticMarkup(await element)

  it('/explore (Tour Agency with an Explore session)', async () => {
    const { default: ExplorePage } = await import('@/app/explore/page')
    viewer = agencySession(ids.exploreAgency, ids.exploreUser); cookieJar.clear(); cookieJar.set('explore_session', ids.exploreSession)
    const line = await measure('explore-agency', () => render(ExplorePage({ searchParams: {} })))
    expect(line.warm.queries).toBeGreaterThan(0)
  })
  it('/explore (guest, no session)', async () => {
    const { default: ExplorePage } = await import('@/app/explore/page')
    viewer = { authenticated: false, role: 'Guest', agencyId: null, userId: null, providerId: null, villageId: null, adminType: null, permissions: [] } as unknown as SessionContext; cookieJar.clear()
    await measure('explore-guest', () => render(ExplorePage({ searchParams: {} })))
  })
  it('experience detail', async () => {
    const { default: ExperienceEntry } = await import('@/app/explore/experiences/[id]/page')
    viewer = agencySession(ids.agency, ids.agencyUser); cookieJar.clear()
    await measure('experience-detail', () => render(ExperienceEntry({ params: { id: ids.experience }, searchParams: {} } as any)))
  })
  it('workshop (provider) detail', async () => {
    const { default: ProviderPage } = await import('@/app/explore/providers/[id]/page')
    viewer = agencySession(ids.agency, ids.agencyUser); cookieJar.clear()
    await measure('provider-detail', () => render(ProviderPage({ params: { id: ids.provider }, searchParams: {} } as any)))
  })
  it('agency bookings (every AutoRefresh)', async () => {
    const { default: Page } = await import('@/app/agency/[agencyId]/bookings/page')
    viewer = agencySession(ids.agency, ids.agencyUser); cookieJar.clear()
    await measure('agency-bookings', () => render(Page({ params: { agencyId: ids.agency }, searchParams: {} })))
  })
  it('agency schedule (every AutoRefresh)', async () => {
    const { default: Page } = await import('@/app/agency/[agencyId]/schedule/page')
    viewer = agencySession(ids.agency, ids.agencyUser); cookieJar.clear()
    await measure('agency-schedule', () => render(Page({ params: { agencyId: ids.agency }, searchParams: {} })))
  })
  it('round 4 only: exploreQuality() in SQL equals the JS sum over the two whole tables, on production-shaped data', async () => {
    if (!('exploreQuality' in store)) return // before round 4
    const { explorePoints } = await import('@/lib/explore/quality')
    const rows = async (table: string) => (await pool.query(`SELECT * FROM public.${table}`)).rows.map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, value == null ? '' : String(value)])))
    const js = explorePoints(await rows('explore_sessions') as never, await rows('explore_interactions') as never)
    const sql = await (store as unknown as { exploreQuality(): Promise<Array<Record<string, string>>> }).exploreQuality()
    const sort = (list: Array<Record<string, string>>) => list.map(row => `${row.experience_id}=${row.points}`).sort()
    expect(sql.length).toBeGreaterThan(0)
    expect(sort(sql)).toEqual(sort(js))
  })
  it('/messages poll (chat list + open chat history)', async () => {
    const { listChats, getChatHistory } = await import('@/lib/iac/chat-service')
    const session = agencySession(ids.agency, ids.agencyUser)
    await measure('messages-poll', async () => { await listChats(session); if (ids.chat) await getChatHistory(session, ids.chat) })
  })
})
