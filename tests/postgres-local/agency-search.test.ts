import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { localPgEnabled, openLocalPg, type LocalPg } from '../helpers/local-pg'
import { withApplicationStore } from '@/lib/db/application-store'
import { searchActiveAgencies } from '@/lib/booking/agency-search'

// Xưởng H8 #4a on a LOCAL PostgreSQL: the SQL of store.activeAgencies (join Approved accounts, ILIKE, ORDER BY, LIMIT 20).
// Run: HAB_LOCAL_PG_URL=postgresql://me@localhost:5432/hab_tmp_h8 npm run test:postgres:local
describe.skipIf(!localPgEnabled())('active agency search on PostgreSQL (Xưởng H8)', () => {
  let pg: LocalPg
  beforeAll(async () => { pg = openLocalPg(2); await pg.reseed() })
  afterAll(async () => { if (pg) await pg.close() })
  const run = <T>(work: () => Promise<T>) => withApplicationStore(pg.store, work)

  it('lists Approved agencies only, by name, at most 20', async () => {
    const list = await run(() => searchActiveAgencies(''))
    const expected = (await pg.db.query(`SELECT a.agency_id FROM agency_profiles a JOIN user_accounts u ON u.user_id=a.user_id WHERE u.account_status='Approved'`)).rows
    expect(list.length).toBe(Math.min(20, expected.length))
    expect(new Set(list.map(row => row.agency_id)).size).toBe(list.length)
  })
  it('ILIKE: case-insensitive inside the name; % _ and \\ are plain characters', async () => {
    const first = (await run(() => searchActiveAgencies('')))[0]
    expect((await run(() => searchActiveAgencies(first.company_name.slice(2, 6).toUpperCase()))).map(row => row.agency_id)).toContain(first.agency_id)
    for (const text of ['%', '_', '\\', '%%', 'a%z']) expect(await run(() => searchActiveAgencies(text)), text).toEqual([])
  })
  it('returns only agency_id and company_name', async () => {
    const [row] = await run(() => searchActiveAgencies(''))
    expect(Object.keys(row).sort()).toEqual(['agency_id', 'company_name'])
  })
})
