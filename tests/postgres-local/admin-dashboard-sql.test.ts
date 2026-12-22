import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { adminBookingPageIn, adminDashboardTotalsIn, adminTopPairsIn } from '@/lib/db/admin-dashboard'
import type { ApplicationStore } from '@/lib/db/application-store'
import { previousRange } from '@/lib/adm/admin-dashboard-view'
import { dashboardReads } from '../helpers/admin-dashboard-cases'
import { localPgEnabled, openLocalPg, type LocalPg } from '../helpers/local-pg'
import { EGRESS6_FROM, EGRESS6_GENERATE, EGRESS6_TO } from '../helpers/egress6-data'

// Admin dashboard (spec-ADM FR-003/009/010) on real PostgreSQL: the SQL aggregates, top-10 pairs and sorted booking pages give
// exactly what the JS rules of the fixture store compute from the same ~2,000 bookings, HDT and one village, Hanoi day edges.
describe.skipIf(!localPgEnabled())('local PostgreSQL | admin dashboard SQL equals the fixture rules', () => {
  let pg: LocalPg
  beforeAll(async () => { pg = openLocalPg(6); await pg.reseed(); await pg.pool.query(EGRESS6_GENERATE) }, 120_000)
  afterAll(async () => { await pg?.close() })

  it('totals, pairs and pages for HDT and a village over six ranges', async () => {
    const tables: Record<string, any[]> = {}
    for (const name of ['bookings', 'booking_status_history', 'chat_sessions', 'quote_requests', 'experiences']) tables[name] = await pg.store.all(name)
    const read = async (name: string) => tables[name]
    const rules = {
      adminDashboardTotals: (q: never) => adminDashboardTotalsIn(read, q), adminTopPairs: (q: never) => adminTopPairsIn(read, q), adminBookingPage: (q: never) => adminBookingPageIn(read, q),
    } as unknown as ApplicationStore
    const village = (await pg.pool.query(`SELECT p.provider_id FROM public.provider_profiles p JOIN public.villages v USING (village_id) WHERE v.source_code = 'DEMO-HN-BATTRANG'`)).rows.map(row => row.provider_id as string)
    expect(village.length).toBeGreaterThan(0)
    const ids = (column: string) => [...new Set(tables.bookings.map(row => row[column] as string))].sort().reverse()
    const ranked = { agency_id: ids('agency_id'), provider_id: ids('provider_id'), experience_id: ids('experience_id') }
    let bookings = 0
    for (const providers of [null, village, []]) for (const [from, to] of [[EGRESS6_FROM, EGRESS6_TO], ['2026-11-01', '2026-11-30'], ['2026-11-30', '2026-12-01'], ['2026-07-03', '2026-08-02'], ['2026-06-01', '2026-06-01'], ['2028-01-01', '2028-01-31']]) {
      const prev = previousRange(from, to)
      const sql = await dashboardReads(pg.store as unknown as ApplicationStore, from, to, prev.from, prev.to, providers, ranked)
      expect(sql, `${providers?.length ?? 'HDT'} ${from}..${to}`).toEqual(await dashboardReads(rules, from, to, prev.from, prev.to, providers, ranked))
      bookings += sql.daily.reduce((sum, row) => sum + row.count, 0)
    }
    expect(bookings).toBeGreaterThan(500)
  }, 120_000)
})
