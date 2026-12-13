import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Pool } from 'pg'
import { localPgEnabled, LOCAL_PG_URL, openLocalPg, type LocalPg } from '../helpers/local-pg'
import { contentPayload, emptyContentForm } from '@/lib/prf/experience-content-form'
import { createDbClient } from '@/lib/db/client'
import { AsyncPostgresStore } from '@/lib/db/async-store'
import { withApplicationStore } from '@/lib/db/application-store'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { sessionContextFor } from '@/lib/auth/session'
import { getProviderProfile, updateProviderProfile } from '@/lib/prf/provider-service'
import { createExperience, getExperienceById, updateExperience } from '@/lib/prf/experience-service'

// Xưởng H15 on a LOCAL PostgreSQL migrated with 20261209110000: faq (jsonb) on provider_profiles and experiences, the undo, the CHECK constraints,
// and the strings the service writes as hab_app. Run: HAB_LOCAL_PG_URL=postgresql://me@localhost:5432/hab_tmp_h15 npm run test:postgres:local
const PROVIDER = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'
const EXPERIENCE = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69'
const MIGRATION = 'supabase/migrations/20261209110000_hab_faq.sql'
const CHECK = 'supabase/manual/20261209110000_hab_faq_check.sql'
const UNDO = 'supabase/manual/20261209110000_hab_faq_undo.sql'

describe.skipIf(!localPgEnabled())('faq on PostgreSQL (Xưởng H15): migration, undo, CHECK', () => {
  let pg: LocalPg
  beforeAll(() => { pg = openLocalPg(4) })
  afterAll(async () => { if (pg) await pg.close() })
  const sql = async (text: string, params: unknown[] = []) => pg.pool.query(text, params)
  const script = async (file: string) => sql(readFileSync(file, 'utf8'))

  it('undo drops the columns and the ledger row; applying again leaves every row NULL (no backfill) and applying twice changes nothing', async () => {
    await pg.reseed()
    // The throw-away database has no ledger (db:migrate makes it on the hosted project): an empty one lets the undo file run.
    await sql(`CREATE SCHEMA IF NOT EXISTS hab_internal; CREATE TABLE IF NOT EXISTS hab_internal.migrations(name text PRIMARY KEY)`)
    await sql(`INSERT INTO hab_internal.migrations(name) VALUES ('20261209110000_hab_faq.sql') ON CONFLICT DO NOTHING`)
    await script(UNDO)
    expect((await sql(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema='public' AND column_name='faq'`)).rows[0].n).toBe(0)
    expect((await sql(`SELECT count(*)::int AS n FROM hab_internal.migrations WHERE name='20261209110000_hab_faq.sql'`)).rows[0].n).toBe(0)
    await sql(`BEGIN; ${readFileSync(MIGRATION, 'utf8')}; COMMIT;`)
    await sql(`BEGIN; ${readFileSync(MIGRATION, 'utf8')}; COMMIT;`)
    expect((await sql(`SELECT count(*)::int AS n FROM provider_profiles WHERE faq IS NOT NULL`)).rows[0].n).toBe(0)
    expect((await sql(`SELECT count(*)::int AS n FROM experiences WHERE faq IS NOT NULL`)).rows[0].n).toBe(0)
  })

  it('the CHECK constraints refuse a wrong shape and accept 0–10 rows of 120/600 characters and SQL NULL', async () => {
    const set = (table: 'provider_profiles' | 'experiences', value: unknown) => sql(
      table === 'provider_profiles' ? `UPDATE provider_profiles SET faq=$1::jsonb WHERE provider_id=$2` : `UPDATE experiences SET faq=$1::jsonb WHERE experience_id=$2`,
      [value === undefined ? null : typeof value === 'string' ? value : JSON.stringify(value), table === 'provider_profiles' ? PROVIDER : EXPERIENCE])
    const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ q: `Q${i}?`, a: 'x' }))
    for (const table of ['provider_profiles', 'experiences'] as const) {
      const name = table === 'provider_profiles' ? /provider_faq_shape_chk/ : /experience_faq_shape_chk/
      for (const bad of [{ q: 'a', a: 'b' }, [1], ['a'], [{ q: '', a: 'b' }], [{ q: '  ', a: 'b' }], [{ q: 'a', a: '' }], [{ q: 'a' }], [{ q: 3, a: 'b' }],
        [{ q: 'x'.repeat(121), a: 'b' }], [{ q: 'a', a: 'y'.repeat(601) }], rows(11)])
        await expect(set(table, bad), JSON.stringify(bad).slice(0, 60)).rejects.toThrow(name)
      for (const good of [[], rows(1), rows(10), [{ q: 'x'.repeat(120), a: 'y'.repeat(600) }], [{ q: 'Mưa thì sao?', a: 'Vẫn diễn ra\nnếu mưa nhỏ' }]])
        await set(table, good)
      await set(table, undefined)
    }
  })

  it('the check file is all true for hab_app', async () => {
    const rows = (await sql(readFileSync(CHECK, 'utf8'))).rows as Array<{ check: string; ok: boolean }>
    expect(rows.length).toBe(7)
    expect(rows.filter(row => !row.ok).map(row => row.check)).toEqual([])
  })
})

// The service writes and reads jsonb through the restricted app login (hab_app), the way the live app does.
describe.skipIf(!localPgEnabled())('faq through the application store as hab_app (Xưởng H15)', () => {
  let pg: LocalPg, appPool: Pool, app: AsyncPostgresStore
  beforeAll(() => {
    pg = openLocalPg(4)
    appPool = new Pool({ connectionString: LOCAL_PG_URL, max: 6, options: '-c role=hab_app' })
    app = new AsyncPostgresStore(createDbClient(appPool))
  })
  afterAll(async () => { if (appPool) await appPool.end(); if (pg) await pg.close() })
  const asApp = <T>(work: () => Promise<T>) => withApplicationStore(app, work)
  const admin = async (sql: string, params: unknown[] = []) => (await pg.db.query(sql, params)).rows
  const owner = () => asApp(() => sessionContextFor(DEMO_IDENTITIES.provider))

  it('the workshop list is saved, read back, replaced and emptied to [] (not NULL); an unrelated save keeps NULL', async () => {
    await pg.reseed()
    const session = await owner()
    await asApp(() => updateProviderProfile(PROVIDER, session, { founded_year: 1990 }))
    expect((await admin(`SELECT faq FROM provider_profiles WHERE provider_id=$1`, [PROVIDER]))[0].faq).toBeNull()
    const before = await asApp(() => getProviderProfile(PROVIDER, session)) as Record<string, any>
    expect(before.faq).toBeNull()
    expect(Array.isArray(before.faq_default) && before.faq_default.length > 0).toBe(true)
    await asApp(() => updateProviderProfile(PROVIDER, session, { faq: [{ q: ' Wifi? ', a: 'Miễn phí' }, { q: 'Đỗ xe?', a: 'Đầu làng' }] }))
    expect((await admin(`SELECT faq FROM provider_profiles WHERE provider_id=$1`, [PROVIDER]))[0].faq).toEqual([{ q: 'Wifi?', a: 'Miễn phí' }, { q: 'Đỗ xe?', a: 'Đầu làng' }])
    const profile = await asApp(() => getProviderProfile(PROVIDER, session)) as Record<string, any>
    expect(profile.faq).toEqual([{ q: 'Wifi?', a: 'Miễn phí' }, { q: 'Đỗ xe?', a: 'Đầu làng' }])
    await asApp(() => updateProviderProfile(PROVIDER, session, { faq: [] }))
    expect((await admin(`SELECT faq FROM provider_profiles WHERE provider_id=$1`, [PROVIDER]))[0].faq).toEqual([])
    expect(((await asApp(() => getProviderProfile(PROVIDER, session))) as Record<string, any>).faq).toEqual([])
  })

  it('the experience list is saved and emptied to []; a bad list is a 400 and writes nothing; GET gives faq_default', async () => {
    const session = await owner()
    await asApp(() => updateExperience(EXPERIENCE, session as never, { faq: [{ q: 'Mưa thì sao?', a: 'Vẫn diễn ra' }] } as never))
    expect((await admin(`SELECT faq FROM experiences WHERE experience_id=$1`, [EXPERIENCE]))[0].faq).toEqual([{ q: 'Mưa thì sao?', a: 'Vẫn diễn ra' }])
    const read = await asApp(() => getExperienceById(EXPERIENCE)) as Record<string, any>
    expect(JSON.parse(String(read.faq))).toEqual([{ q: 'Mưa thì sao?', a: 'Vẫn diễn ra' }])
    expect(read.faq_default.length).toBeGreaterThan(0)
    await expect(asApp(() => updateExperience(EXPERIENCE, session as never, { faq: [{ q: 'A?', a: '' }] } as never))).rejects.toMatchObject({ statusCode: 400 })
    await asApp(() => updateExperience(EXPERIENCE, session as never, { faq: [] } as never))
    expect((await admin(`SELECT faq FROM experiences WHERE experience_id=$1`, [EXPERIENCE]))[0].faq).toEqual([])
  })

  it('H22: a new experience created from the add page without any question has faq SQL NULL', async () => {
    await pg.reseed()
    const session = await owner()
    const image = (category: string) => ({ url: `https://img.test/${category}.jpg`, category, media_type: 'image/jpeg', file_size_bytes: 1_000_000, width_px: 1920, height_px: 1080 })
    const created = await asApp(() => createExperience(session as never, {
      name: 'Trải nghiệm chưa có hỏi đáp', description: 'Tạo mới mà không thêm câu hỏi thường gặp nào.', category: 'Workshop/Hands-on',
      duration_minutes: 90, price_per_person: 200000, max_participants: 10, notice_period_hours: 24, slots: [{ start: '09:00' }],
      images: [image('Activity'), image('Space'), image('Product')], ...contentPayload(emptyContentForm()),
    } as never))
    const rows = await admin(`SELECT faq IS NULL AS is_null FROM experiences WHERE experience_id=$1`, [created.experience_id])
    expect(rows).toEqual([{ is_null: true }])
  })
})
