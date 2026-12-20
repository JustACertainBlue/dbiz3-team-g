import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { withApplicationStore } from '@/lib/db/application-store'
import { invalidateReadCache } from '@/lib/db/read-cache'
import { sessionContextFor, type SessionContext } from '@/lib/auth/session'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { localPgEnabled, openLocalPg, type LocalPg } from '../helpers/local-pg'
import { EGRESS6_FROM, EGRESS6_GENERATE, EGRESS6_TO } from '../helpers/egress6-data'
import { oldListMatchingSessions, oldLoadOverview, oldLoadReviewQueue, queueProjection } from '../helpers/egress6-oracle'

// Egress round 6 on real PostgreSQL: the SQL aggregates of adminOverview, the light agency review queue and the first Agency
// message per AI session give exactly what the code of main d49b9207 computed from whole tables (tests/helpers/egress6-oracle.ts),
// on deterministic generated rows (~2,000 bookings, ~5,700 status changes, ~1,100 chats, 240 AI sessions; Hanoi day boundaries).
describe.skipIf(!localPgEnabled())('local PostgreSQL | egress round 6 aggregates equal the old whole-table results', () => {
  let pg: LocalPg
  let hdt: SessionContext, ubnd: SessionContext, ubndBatTrang: SessionContext
  const run = <T>(work: () => Promise<T>) => withApplicationStore(pg.store, work)

  beforeAll(async () => {
    pg = openLocalPg(6)
    await pg.reseed()
    await pg.pool.query(EGRESS6_GENERATE)
    invalidateReadCache()
    hdt = await run(() => sessionContextFor(DEMO_IDENTITIES.hdt))
    ubnd = await run(() => sessionContextFor(DEMO_IDENTITIES.ubnd))
    const batTrang = (await pg.pool.query(`SELECT village_id FROM public.villages WHERE source_code = 'DEMO-HN-BATTRANG'`)).rows[0].village_id
    ubndBatTrang = { ...ubnd, assignedVillageId: batTrang }
  }, 120_000)
  afterAll(async () => { invalidateReadCache(); await pg?.close() })

  const RANGES: Array<[string, string]> = [[EGRESS6_FROM, EGRESS6_TO], ['2026-11-01', '2026-11-30'], ['2026-11-30', '2026-12-01'], ['2026-07-03', '2026-08-02'], ['2026-06-01', '2026-06-01'], ['2027-01-01', '2027-01-31']]

  it('overview: HDT, UBND and UBND of a busy village, six ranges (31 days, month and Hanoi day boundaries, empty)', async () => {
    let nonEmpty = 0
    for (const session of [hdt, ubnd, ubndBatTrang]) {
      for (const [from, to] of RANGES) {
        const expected = await run(() => oldLoadOverview(session, from, to))
        nonEmpty += expected.monthly.some(month => month.total > 0) ? 1 : 0
        expect(await run(async () => (await import('@/lib/adm/v3-loaders')).loadOverview(session, from, to)), `${session.assignedVillageId ?? 'HDT'} ${from}..${to}`).toEqual(expected)
      }
    }
    expect(nonEmpty).toBeGreaterThanOrEqual(10)
  }, 120_000)

  it('review queue: agency items equal the agencyReviews projection; the whole queue equals the old one', async () => {
    const review = await import('@/lib/auth/agency-review')
    expect(await run(() => review.agencyReviewQueueItems(hdt))).toEqual(queueProjection(await run(() => review.agencyReviews(hdt)) as never))
    const loaders = await import('@/lib/adm/v3-loaders')
    for (const session of [hdt, ubnd]) expect(await run(() => loaders.loadReviewQueue(session))).toEqual(await run(() => oldLoadReviewQueue(session)))
  }, 60_000)

  it('screen 22 history: every agency, first Agency message of its own sessions, limit 20', async () => {
    const { listMatchingSessions } = await import('@/lib/matching/session-service')
    const agencies = (await pg.pool.query('SELECT agency_id FROM public.agency_profiles ORDER BY agency_id')).rows.map(row => row.agency_id as string)
    for (const agencyId of agencies) expect(await run(() => listMatchingSessions(agencyId, 20)), agencyId).toEqual(await run(() => oldListMatchingSessions(agencyId, 20)))
  }, 60_000)
})
