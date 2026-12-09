import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Pool } from 'pg'
import { localPgEnabled, LOCAL_PG_URL, openLocalPg, type LocalPg } from '../helpers/local-pg'
import { createDbClient } from '@/lib/db/client'
import { AsyncPostgresStore } from '@/lib/db/async-store'
import { withApplicationStore } from '@/lib/db/application-store'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { sessionContextFor } from '@/lib/auth/session'
import { getProviderProfile, updateProviderProfile } from '@/lib/prf/provider-service'
import { getExperienceById, updateExperience } from '@/lib/prf/experience-service'

// Xưởng H11 on a LOCAL PostgreSQL migrated with 20261209100000: extra_info (jsonb) on provider_profiles and experiences, craft_name on
// the versions; backfill of the old text, its re-run, the undo, the CHECK constraints, and the strings the service writes as hab_app.
// Run: HAB_LOCAL_PG_URL=postgresql://me@localhost:5432/hab_tmp_h11 npm run test:postgres:local
const PROVIDER = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'
const EXPERIENCE = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69'
const MIGRATION = 'supabase/migrations/20261209100000_hab_extra_info_craft_name.sql'
const CHECK = 'supabase/manual/20261209100000_hab_extra_info_craft_name_check.sql'
const UNDO = 'supabase/manual/20261209100000_hab_extra_info_craft_name_undo.sql'
const RERUN = 'supabase/manual/20261209100000_hab_extra_info_craft_name_backfill_rerun.sql'

describe.skipIf(!localPgEnabled())('extra_info and craft_name on PostgreSQL (Xưởng H11): migration, backfill, undo', () => {
  let pg: LocalPg
  beforeAll(() => { pg = openLocalPg(4) })
  afterAll(async () => { if (pg) await pg.close() })
  const sql = async (text: string, params: unknown[] = []) => pg.pool.query(text, params)
  const script = async (file: string) => sql(readFileSync(file, 'utf8'))
  const providers = async () => (await sql(`SELECT provider_id, parking_note, extra_info FROM provider_profiles ORDER BY provider_id`)).rows
  const experiences = async () => (await sql(`SELECT experience_id, child_policy, extra_info FROM experiences ORDER BY experience_id`)).rows

  it('undo, then apply again on synthetic old text: the first row is the old text; long, blank and already-set rows are left alone', async () => {
    await pg.reseed()
    await sql(`INSERT INTO hab_internal.migrations(name) VALUES ('20261209100000_hab_extra_info_craft_name.sql') ON CONFLICT DO NOTHING`)
    await script(UNDO)
    expect((await sql(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema='public' AND column_name IN ('extra_info','craft_name')`)).rows[0].n).toBe(0)
    const ids = (await sql(`SELECT provider_id FROM provider_profiles ORDER BY provider_id`)).rows.map(row => row.provider_id as string)
    const exp = (await sql(`SELECT experience_id FROM experiences ORDER BY experience_id`)).rows.map(row => row.experience_id as string)
    expect(ids.length).toBeGreaterThanOrEqual(3); expect(exp.length).toBeGreaterThanOrEqual(3)
    await sql(`UPDATE provider_profiles SET parking_note = CASE provider_id WHEN $1 THEN '  Bãi 45 chỗ  ' WHEN $2 THEN $4 WHEN $3 THEN '   ' ELSE parking_note END`, [ids[0], ids[1], ids[2], 'x'.repeat(301)])
    await sql(`UPDATE experiences SET child_policy = CASE experience_id WHEN $1 THEN 'Từ 6 tuổi' WHEN $2 THEN $4 WHEN $3 THEN '' ELSE child_policy END`, [exp[0], exp[1], exp[2], 'y'.repeat(301)])
    await script(MIGRATION)
    const after = await providers()
    expect(after.find(row => row.provider_id === ids[0])!.extra_info).toEqual([{ label: 'Đỗ xe', value: 'Bãi 45 chỗ' }])
    expect(after.find(row => row.provider_id === ids[1])!.extra_info).toBeNull()   // 301 characters: skipped, not cut
    expect(after.find(row => row.provider_id === ids[2])!.extra_info).toBeNull()   // blank: nothing to move
    const afterExp = await experiences()
    expect(afterExp.find(row => row.experience_id === exp[0])!.extra_info).toEqual([{ label: 'Trẻ em', value: 'Từ 6 tuổi' }])
    expect(afterExp.find(row => row.experience_id === exp[1])!.extra_info).toBeNull()
    expect(afterExp.find(row => row.experience_id === exp[2])!.extra_info).toBeNull()
    await script(MIGRATION) // applying twice changes nothing
    expect(await providers()).toEqual(after)
  })

  it('re-run after the deploy: catches text written by the old application, never undoes an owner\'s "[]" and is idempotent', async () => {
    const ids = (await providers()).map(row => row.provider_id as string)
    await sql(`UPDATE provider_profiles SET parking_note='Gửi xe ở đầu làng' WHERE provider_id=$1`, [ids[2]])   // old app, after the migration
    await sql(`UPDATE provider_profiles SET extra_info='[]'::jsonb, parking_note='Đã xoá hết' WHERE provider_id=$1`, [ids[3]]) // owner removed every row
    const first = (await sql(readFileSync(RERUN, 'utf8')) as unknown as Array<{ rows: Array<Record<string, string>> }>)
    expect(first.flatMap(result => result.rows)).toEqual([{ provider_rows_written: '1' }, { experience_rows_written: '0' }])
    const after = await providers()
    expect(after.find(row => row.provider_id === ids[2])!.extra_info).toEqual([{ label: 'Đỗ xe', value: 'Gửi xe ở đầu làng' }])
    expect(after.find(row => row.provider_id === ids[3])!.extra_info).toEqual([])
    const second = (await sql(readFileSync(RERUN, 'utf8')) as unknown as Array<{ rows: Array<Record<string, string>> }>)
    expect(second.flatMap(result => result.rows)).toEqual([{ provider_rows_written: '0' }, { experience_rows_written: '0' }])
  })

  it('the CHECK constraints refuse a wrong shape; craft_name refuses blank', async () => {
    const set = (table: 'provider_profiles' | 'experiences', value: unknown) => sql(
      table === 'provider_profiles' ? `UPDATE provider_profiles SET extra_info=$1::jsonb WHERE provider_id=$2` : `UPDATE experiences SET extra_info=$1::jsonb WHERE experience_id=$2`,
      [value === undefined ? null : typeof value === 'string' ? value : JSON.stringify(value), table === 'provider_profiles' ? PROVIDER : EXPERIENCE])
    const row = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `L${i}`, value: 'x' }))
    for (const table of ['provider_profiles', 'experiences'] as const) {
      const name = table === 'provider_profiles' ? /provider_extra_info_shape_chk/ : /experience_extra_info_shape_chk/
      for (const bad of [{ label: 'a', value: 'b' }, [1], ['a'], [{ label: '', value: 'b' }], [{ label: '  ', value: 'b' }], [{ label: 'a', value: '' }], [{ label: 'a' }],
        [{ label: 3, value: 'b' }], [{ label: 'x'.repeat(41), value: 'b' }], [{ label: 'a', value: 'y'.repeat(301) }], row(11)])
        await expect(set(table, bad), JSON.stringify(bad).slice(0, 60)).rejects.toThrow(name)
      for (const good of [[], row(1), row(10), [{ label: 'x'.repeat(40), value: 'y'.repeat(300) }], [{ label: 'Trẻ em', value: 'Từ 8 tuổi\nđi cùng người lớn' }]])
        await set(table, good)
      await set(table, undefined) // SQL NULL is allowed (never edited)
    }
    await expect(sql(`UPDATE provider_profile_versions SET craft_name='   ' WHERE provider_id=$1`, [PROVIDER])).rejects.toThrow(/provider_craft_name_chk/)
    await expect(sql(`UPDATE provider_profile_versions SET craft_name=$2 WHERE provider_id=$1`, [PROVIDER, 'z'.repeat(61)])).rejects.toThrow()
  })

  it('the check file is all true for hab_app (after the re-run, as the runbook orders it)', async () => {
    await script(RERUN)
    const rows = (await sql(readFileSync(CHECK, 'utf8'))).rows as Array<{ check: string; ok: boolean }>
    expect(rows.length).toBe(12)
    expect(rows.filter(row => !row.ok).map(row => row.check)).toEqual([])
  })
})

// The service writes and reads jsonb / varchar through the restricted app login (hab_app), the way the live app does.
describe.skipIf(!localPgEnabled())('extra_info and craft_name through the application store as hab_app (Xưởng H11)', () => {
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

  it('the workshop list is saved, read back, replaced and emptied to "[]" (not NULL); the old column is not written', async () => {
    await pg.reseed()
    const session = await owner()
    await admin(`UPDATE provider_profiles SET parking_note='Bãi cũ' WHERE provider_id=$1`, [PROVIDER])
    await asApp(() => updateProviderProfile(PROVIDER, session, { extra_info: [{ label: ' Wifi ', value: 'Miễn phí' }, { label: 'Đỗ xe', value: 'Đầu làng' }] }))
    expect((await admin(`SELECT extra_info, parking_note FROM provider_profiles WHERE provider_id=$1`, [PROVIDER]))[0]).toEqual({ extra_info: [{ label: 'Wifi', value: 'Miễn phí' }, { label: 'Đỗ xe', value: 'Đầu làng' }], parking_note: 'Bãi cũ' })
    const profile = await asApp(() => getProviderProfile(PROVIDER, session)) as Record<string, any>
    expect(profile.extra_info).toEqual([{ label: 'Wifi', value: 'Miễn phí' }, { label: 'Đỗ xe', value: 'Đầu làng' }])
    await asApp(() => updateProviderProfile(PROVIDER, session, { extra_info: [] }))
    expect((await admin(`SELECT extra_info FROM provider_profiles WHERE provider_id=$1`, [PROVIDER]))[0].extra_info).toEqual([])
    const emptied = await asApp(() => getProviderProfile(PROVIDER, session)) as Record<string, any>
    expect(emptied.extra_info).toEqual([])
  })

  it('the experience list is saved and emptied to "[]"; a bad list is a 400 and writes nothing', async () => {
    const session = await owner()
    await asApp(() => updateExperience(EXPERIENCE, session as never, { extra_info: [{ label: 'Trang phục', value: 'Gọn' }] } as never))
    expect((await admin(`SELECT extra_info FROM experiences WHERE experience_id=$1`, [EXPERIENCE]))[0].extra_info).toEqual([{ label: 'Trang phục', value: 'Gọn' }])
    const read = await asApp(() => getExperienceById(EXPERIENCE)) as Record<string, unknown>
    expect(JSON.parse(String(read.extra_info))).toEqual([{ label: 'Trang phục', value: 'Gọn' }])
    await expect(asApp(() => updateExperience(EXPERIENCE, session as never, { extra_info: [{ label: 'A', value: '' }] } as never))).rejects.toMatchObject({ statusCode: 400 })
    await asApp(() => updateExperience(EXPERIENCE, session as never, { extra_info: [] } as never))
    expect((await admin(`SELECT extra_info FROM experiences WHERE experience_id=$1`, [EXPERIENCE]))[0].extra_info).toEqual([])
  })

  it('"Nghề khác" + a name makes a Pending revision that copies craft_name; another group clears it; the published version is untouched', async () => {
    const session = await owner()
    const published = (await admin(`SELECT published_version_no FROM provider_profiles WHERE provider_id=$1`, [PROVIDER]))[0].published_version_no as number
    const result = await asApp(() => updateProviderProfile(PROVIDER, session, { craft_type: 'Other', craft_name: ' Đan mây tre ' }))
    expect(result.new_version_pending).toBe(true)
    const versions = await admin(`SELECT version_no, version_status, craft_type, craft_name FROM provider_profile_versions WHERE provider_id=$1 ORDER BY version_no`, [PROVIDER])
    const revision = versions[versions.length - 1]
    expect(revision).toMatchObject({ version_status: 'Pending Verification', craft_type: 'Other', craft_name: 'Đan mây tre' })
    expect(versions.find(row => row.version_no === published)!.craft_name).toBeNull()
    await asApp(() => updateProviderProfile(PROVIDER, session, { craft_type: 'Ceramics' }))
    const again = await admin(`SELECT craft_type, craft_name FROM provider_profile_versions WHERE provider_id=$1 ORDER BY version_no DESC LIMIT 1`, [PROVIDER])
    expect(again[0]).toEqual({ craft_type: 'Ceramics', craft_name: null })
    await expect(asApp(() => updateProviderProfile(PROVIDER, session, { craft_type: 'Other' }))).rejects.toMatchObject({ statusCode: 400, message: 'Nhập tên nghề' })
  })
})
