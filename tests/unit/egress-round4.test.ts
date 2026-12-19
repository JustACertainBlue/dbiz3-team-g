import { readFileSync } from 'node:fs'
import { join, posix, win32 } from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { demoRepository as json } from '@/lib/demo/json-repository'
import { fixtures, withApplicationStore } from '@/lib/db/application-store'
import { invalidateReadCache, readCacheTtlMs } from '@/lib/db/read-cache'
import type { SessionContext } from '@/lib/auth/session'
import { countingStore, type Meter } from '../helpers/counting-store'
import { repoPath } from '../helpers/repo-path'
;(globalThis as { React?: typeof React }).React = React

// Egress round 4 (Supabase Query Performance, 19/12): the four whole-table SELECTs of hab_app (bookings, experiences,
// explore_sessions, explore_interactions) must not run on a page view. Measured with the counting store: a "scan" is a
// whole-table read (all / find / snapshot); keyed reads are charged by the rows that come back. "Warm" = the second view
// within the read-cache TTL, which is what AutoRefresh pays every 15 s.
const cookieJar = new Map<string, string>()
let viewer: SessionContext
vi.mock('next/headers', () => ({ cookies: () => ({ get: (name: string) => (cookieJar.has(name) ? { value: cookieJar.get(name) } : undefined), set: () => {} }), headers: () => new Headers() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), usePathname: () => '/', useSearchParams: () => new URLSearchParams(), redirect: () => { throw new Error('redirect') }, notFound: () => { throw new Error('notFound') } }))
vi.mock('@/lib/auth/server-session', () => ({ currentServerSession: async () => viewer }))

const { AGENCY, AGENCY_ID, EXPERIENCE, PROVIDER_ID } = await import('./iac-fixtures')
const GUEST = { authenticated: false, role: 'Guest', agencyId: null, userId: null, providerId: null, villageId: null, adminType: null, permissions: [] } as unknown as SessionContext
const BIG = ['bookings', 'experiences', 'explore_sessions', 'explore_interactions'] as const

async function warm(run: () => Promise<unknown>): Promise<Meter> {
  const { store, meter } = countingStore()
  await withApplicationStore(store, async () => { await run(); meter.reset(); await run() })
  return meter
}
const render = async (element: Promise<React.ReactElement>) => renderToStaticMarkup(await element)

describe('egress round 4 | page views read no whole table (warm)', () => {
  beforeEach(() => { json().reset(); invalidateReadCache(); cookieJar.clear(); vi.stubEnv('HAB_READ_CACHE_SECONDS', '300') })
  afterEach(() => { vi.unstubAllEnvs(); invalidateReadCache() })

  it('/explore, Tour Agency with its own Explore session: only that session and the summed popularity, no whole table', async () => {
    const { demoRuntime } = await import('@/lib/explore/demo-runtime')
    const session = await (await demoRuntime()).startSession({ kind: 'agency', agencyId: AGENCY_ID }, true)
    cookieJar.set('explore_session', session.session_id); viewer = AGENCY
    const { default: ExplorePage } = await import('@/app/explore/page')
    const meter = await warm(() => render(ExplorePage({ searchParams: {} })))
    expect(meter.scans).toEqual({})
    expect(meter.byTable.explore_sessions ?? 0).toBeLessThanOrEqual(1)
    expect(meter.byTable.bookings ?? 0).toBeLessThan(json().all('bookings').length)
  })

  it('/explore, guest without a session: no explore_sessions / explore_interactions rows at all', async () => {
    viewer = GUEST
    const { default: ExplorePage } = await import('@/app/explore/page')
    const meter = await warm(() => render(ExplorePage({ searchParams: {} })))
    expect(meter.scans).toEqual({})
    expect(meter.byTable.explore_sessions ?? 0).toBe(0)
  })

  it('experience detail and workshop detail: no whole table; bookings = the On hold / Booked rows only', async () => {
    viewer = AGENCY
    const blocking = json().all('bookings').filter(row => ['On hold', 'Booked'].includes(row.status)).length
    const { default: ExperienceEntry } = await import('@/app/explore/experiences/[id]/page')
    const detail = await warm(() => render(ExperienceEntry({ params: { id: EXPERIENCE }, searchParams: {} } as never)))
    expect(detail.scans).toEqual({})
    expect(detail.byTable.bookings ?? 0).toBeLessThanOrEqual(blocking)
    const { default: ProviderPage } = await import('@/app/explore/providers/[id]/page')
    const workshop = await warm(() => render(ProviderPage({ params: { id: PROVIDER_ID }, searchParams: {} } as never)))
    expect(workshop.scans).toEqual({})
  })

  it('agency bookings and agency schedule (each AutoRefresh): bookings read once, by agency_id; catalog from the cache', async () => {
    viewer = AGENCY
    const own = json().all('bookings').filter(row => row.agency_id === AGENCY_ID).length
    for (const path of ['@/app/agency/[agencyId]/bookings/page', '@/app/agency/[agencyId]/schedule/page']) {
      const { default: Page } = await import(path)
      const meter = await warm(() => render(Page({ params: { agencyId: AGENCY_ID }, searchParams: {} })))
      expect(meter.scans, path).toEqual({})
      expect(meter.byTable.bookings ?? 0, path).toBeLessThanOrEqual(own)
    }
  })

  it('ownVillages (agency village filter) reads the agency\'s bookings by key', async () => {
    const { ownVillages } = await import('@/app/agency/[agencyId]/agency-booking-gate')
    const meter = await warm(() => ownVillages(AGENCY_ID))
    expect(meter.scans).toEqual({})
  })
})

describe('egress round 4 | same results from the narrow reads', () => {
  beforeEach(() => { json().reset(); invalidateReadCache() })

  it('exploreQuality() sums exactly what the runtime used to sum from the two whole tables', async () => {
    // Oracle: the pre-round-4 loop of ExploreRuntime's constructor, verbatim.
    const sessions = json().all('explore_sessions'), interactions = json().all('explore_interactions')
    const totals = new Map<string, number>()
    const tracked = new Set(sessions.filter(row => row.tracking_scope === 'Personalized' || (row.tracking_scope === 'Anonymous Analytics' && row.analytics_consent === 'true')).map(row => row.session_id))
    for (const row of interactions) {
      if (!row.experience_id || !tracked.has(row.session_id)) continue
      const points = ['request_quote', 'open_chat'].includes(row.action_type) ? 3 : row.action_type === 'click_card' ? 2 : row.action_type === 'view_detail' ? 1 : 0
      totals.set(row.experience_id, (totals.get(row.experience_id) ?? 0) + points)
    }
    const maximum = Math.max(1, ...totals.values())
    const oracle = Object.fromEntries([...totals].map(([id, points]) => [id, points / maximum]))
    const { qualityFromPoints } = await import('@/lib/explore/quality')
    expect(Object.keys(oracle).length).toBeGreaterThan(0)
    expect(qualityFromPoints(await fixtures.exploreQuality!())).toEqual(oracle)
  })

  it('completed tours per experience: countBy equals the old count over every booking', async () => {
    const { completedToursByExperience } = await import('@/lib/matching/date-availability')
    const counts = await fixtures.countBy!('bookings', 'experience_id', { status: 'Completed' })
    expect(new Map(Object.entries(counts))).toEqual(completedToursByExperience(json().all('bookings')))
  })

  it('loadExploreRuntime keeps every On hold / Booked booking (availability) and the workshop\'s own of any status', async () => {
    const { loadExploreRuntime } = await import('@/lib/explore/seed-repository')
    const seed = await loadExploreRuntime({ providerBookings: PROVIDER_ID })
    const ids = new Set((seed.bookings ?? []).map(row => row.booking_id))
    for (const row of json().all('bookings')) {
      const needed = ['On hold', 'Booked'].includes(row.status) || row.provider_id === PROVIDER_ID
      expect(ids.has(row.booking_id), `${row.status} ${row.agency_id}`).toBe(needed)
    }
    for (const row of seed.bookings ?? []) expect(row).not.toHaveProperty('conditions_snapshot')
  })
})

describe('egress round 4 | repository-relative paths for the source scan', () => {
  it('turns a Windows path into the "/" form used by the allow-list', () => {
    expect(repoPath('C:\\repo', 'C:\\repo\\src\\lib\\db\\application-store.ts', win32)).toBe('src/lib/db/application-store.ts')
    expect(repoPath('/repo', '/repo/src/lib/db/seed-loader.ts', posix)).toBe('src/lib/db/seed-loader.ts')
  })
})

describe('egress round 4 | no new whole-table read of the four big tables', () => {
  it('src/ has no all() / find() of bookings, experiences, explore_sessions or explore_interactions outside the allow-list', async () => {
    const { readdirSync, statSync } = await import('node:fs')
    const walk = (dir: string): string[] => readdirSync(dir).flatMap(name => { const path = join(dir, name); return statSync(path).isDirectory() ? walk(path) : /\.tsx?$/.test(name) ? [path] : [] })
    // Allowed: the store's own fallbacks for hand-made test stores, and the ADM dashboard loader (admins only, no auto-refresh; listed as remaining in the round 4 report).
    const allowed = new Set(['src/lib/db/application-store.ts', 'src/lib/db/seed-loader.ts:loadBookings'])
    const found: string[] = []
    for (const file of walk(join(process.cwd(), 'src'))) {
      const relative = repoPath(process.cwd(), file)
      const lines = readFileSync(file, 'utf8').split(/\r?\n/)
      lines.forEach((line, index) => {
        if (!/\.(all|find)\(\s*['"](bookings|experiences|explore_sessions|explore_interactions)['"]/.test(line)) return
        const owner = lines.slice(0, index + 1).reverse().find(text => /function \w+/.test(text))?.match(/function (\w+)/)?.[1]
        if (!allowed.has(relative) && !allowed.has(`${relative}:${owner}`)) found.push(`${relative}:${index + 1}`)
      })
    }
    expect(found).toEqual([])
  })
})

describe('egress round 4 | cache TTL and metrics', () => {
  it('catalog cache: 300 s by default in production, 0 under tests, HAB_READ_CACHE_SECONDS still wins', () => {
    expect(readCacheTtlMs({ NODE_ENV: 'production' })).toBe(300_000)
    expect(readCacheTtlMs({ NODE_ENV: 'test' })).toBe(0)
    expect(readCacheTtlMs({ NODE_ENV: 'production', HAB_READ_CACHE_SECONDS: '30' })).toBe(30_000)
  })

  it('every SELECT of the PostgreSQL store adds to db_rows_read_total{table,op} and db_read_bytes_estimate_total{table}', async () => {
    const { AsyncPostgresStore } = await import('@/lib/db/async-store')
    const { getMetrics, resetMetricsForTests } = await import('@/lib/observability/metrics')
    resetMetricsForTests()
    const rows = [{ booking_id: 'b1', status: 'Booked', conditions_snapshot: '{"note":"Hủy trước 48 giờ"}' }, { booking_id: 'b2', status: 'Booked', conditions_snapshot: '' }]
    const meta = { rows: [{ schema: 'public', name: 'bookings', columns: [{ name: 'booking_id', nullable: false }, { name: 'status', nullable: false }, { name: 'conditions_snapshot', nullable: true }], keys: ['booking_id'] }], rowCount: 1 }
    const database = { query: async (sql: string) => (sql.includes('pg_class') ? meta : { rows, rowCount: rows.length }), transaction: async () => { throw new Error('no') }, close: async () => {} }
    const store = new AsyncPostgresStore(database as never)
    await store.all('bookings')
    await store.where('bookings', { status: 'Booked' })
    const text = await getMetrics().registry.metrics()
    expect(text).toMatch(/db_rows_read_total\{table="bookings",op="all"\} 2/)
    expect(text).toMatch(/db_rows_read_total\{table="bookings",op="where"\} 2/)
    const bytes = Number(/db_read_bytes_estimate_total\{table="bookings"\} (\d+)/.exec(text)?.[1])
    // PostgreSQL's text protocol sends each value with a 4-byte length; column names travel once per query, not per row.
    const wire = rows.reduce((sum, row) => sum + Object.values(row).reduce((cells, value) => cells + 4 + Buffer.byteLength(value), 0), 0)
    expect(bytes).toBe(2 * wire) // two SELECTs of the same two rows
    expect(bytes).toBeLessThan(2 * Buffer.byteLength(JSON.stringify(rows)))
  })

  it('Grafana: a panel per metric and the DbReadsHigh rule', () => {
    const root = process.cwd()
    const rules = readFileSync(join(root, 'tools/observability/alert-rules.yaml'), 'utf8')
    expect(rules).toMatch(/alert: DbReadsHigh[\s\S]*db_read_bytes_estimate_total/)
    const dashboard = JSON.parse(readFileSync(join(root, 'tools/observability/grafana-dashboard.json'), 'utf8')) as { panels: Array<{ title: string; targets?: Array<{ expr: string }> }> }
    const exprs = dashboard.panels.flatMap(panel => panel.targets ?? []).map(target => target.expr).join('\n')
    expect(exprs).toContain('db_rows_read_total')
    expect(exprs).toContain('db_read_bytes_estimate_total')
  })
})
