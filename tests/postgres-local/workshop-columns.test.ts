import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { localPgEnabled, openLocalPg, type LocalPg } from '../helpers/local-pg'
import { withApplicationStore } from '@/lib/db/application-store'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { sessionContextFor } from '@/lib/auth/session'
import { getProviderProfile, updateProviderProfile } from '@/lib/prf/provider-service'

// Xưởng D2 on a LOCAL PostgreSQL migrated with 20261203100000: the strings the service writes ('true'/'false', JSON text, '' for
// NULL, '1965') are accepted by the real column types and the CHECK constraint.
// Run: HAB_LOCAL_PG_URL=postgresql://me@localhost:5432/hab_tmp_xuong_d npm run test:postgres:local
const PROVIDER_ID = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'
const EXPERIENCE = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69'

describe.skipIf(!localPgEnabled())('workshop columns on PostgreSQL (Xưởng D1 + D2)', () => {
  let pg: LocalPg
  beforeAll(() => { pg = openLocalPg(4) })
  afterAll(async () => { if (pg) await pg.close() })
  const run = <T>(work: () => Promise<T>) => withApplicationStore(pg.store, work)
  const one = async (sql: string, params: unknown[] = []) => (await pg.db.query(sql, params)).rows[0]

  it('saves highlights, the two public facts and an experience switch, and clears them again', async () => {
    await pg.reseed()
    const session = await run(() => sessionContextFor(DEMO_IDENTITIES.provider))
    await run(() => updateProviderProfile(PROVIDER_ID, session, {
      highlights: [{ title: 'Xưởng mở từ 1965', sub: '61 năm' }, { title: 'Đoàn tới 14 khách' }],
      parking_note: 'Đỗ xe trước cổng', founded_year: 1965,
      experience_visibility: [{ experience_id: EXPERIENCE, show_on_profile: false }],
    }))
    expect((await one('SELECT highlights, parking_note, founded_year FROM provider_profiles WHERE provider_id=$1', [PROVIDER_ID]))).toEqual({
      highlights: [{ title: 'Xưởng mở từ 1965', sub: '61 năm' }, { title: 'Đoàn tới 14 khách' }], parking_note: 'Đỗ xe trước cổng', founded_year: 1965,
    })
    expect((await one('SELECT show_on_profile FROM experiences WHERE experience_id=$1', [EXPERIENCE])).show_on_profile).toBe(false)
    const profile = await run(() => getProviderProfile(PROVIDER_ID, session)) as Record<string, any>
    expect(profile.highlights).toHaveLength(2)
    expect(profile.experience_switches.find((item: any) => item.experience_id === EXPERIENCE).show_on_profile).toBe(false)

    await run(() => updateProviderProfile(PROVIDER_ID, session, { highlights: null, founded_year: null, parking_note: '', experience_visibility: [{ experience_id: EXPERIENCE, show_on_profile: true }] }))
    expect((await one('SELECT highlights, founded_year FROM provider_profiles WHERE provider_id=$1', [PROVIDER_ID]))).toEqual({ highlights: null, founded_year: null })
    expect((await one('SELECT show_on_profile FROM experiences WHERE experience_id=$1', [EXPERIENCE])).show_on_profile).toBe(true)
  })

  it('the CHECK constraint refuses five items and a non-object item', async () => {
    await expect(pg.db.query(`UPDATE provider_profiles SET highlights='[1]'::jsonb WHERE provider_id=$1`, [PROVIDER_ID])).rejects.toThrow(/provider_highlights_shape_chk/)
    await expect(pg.db.query(`UPDATE provider_profiles SET highlights=$2::jsonb WHERE provider_id=$1`, [PROVIDER_ID, JSON.stringify(['a', 'b', 'c', 'd', 'e'])])).rejects.toThrow(/provider_highlights_shape_chk/)
  })
})
