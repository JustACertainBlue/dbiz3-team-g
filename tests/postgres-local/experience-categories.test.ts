import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Pool } from 'pg'
import { localPgEnabled, LOCAL_PG_URL, openLocalPg, type LocalPg } from '../helpers/local-pg'
import { createDbClient } from '@/lib/db/client'
import { AsyncPostgresStore } from '@/lib/db/async-store'
import { withApplicationStore } from '@/lib/db/application-store'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { sessionContextFor } from '@/lib/auth/session'
import { createExperience, updateExperience, getExperienceById, ExperienceError } from '@/lib/prf/experience-service'
import { readCategories, readCategoryOther } from '@/lib/prf/experience-categories'

// Xưởng H4 on a LOCAL PostgreSQL migrated with 20261208100000: `categories text[]` + `category_other`, kept in step with the old
// `category` column by a trigger, so the application on main (which only writes `category`) keeps working.
// Run: HAB_LOCAL_PG_URL=postgresql://me@localhost:5432/hab_tmp_h4 npm run test:postgres:local
const EXPERIENCE = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69'
const NEW_OLD = '11111111-1111-4111-8111-111111111111'
const NEW_NEW = '22222222-2222-4222-8222-222222222222'
const MIGRATION = 'supabase/migrations/20261208100000_hab_experience_categories.sql'
const CHECK = 'supabase/manual/20261208100000_hab_experience_categories_check.sql'
const UNDO = 'supabase/manual/20261208100000_hab_experience_categories_undo.sql'
const image = (category: string, name: string) => ({ url: `https://img.test/${name}.jpg`, category, media_type: 'image/jpeg', file_size_bytes: 1_000_000, width_px: 1920, height_px: 1080 })
let counter = 0
const input = (extra: Record<string, unknown> = {}) => (counter += 1, {
  name: 'Loại hoạt động trên PostgreSQL', description: 'Trải nghiệm kiểm thử loại hoạt động trên cơ sở dữ liệu thật.',
  duration_minutes: 120, price_per_person: 250000, max_participants: 10, notice_period_hours: 24,
  images: [image('Activity', `a${counter}`), image('Space', `s${counter}`), image('Product', `p${counter}`)], slots: [{ start: '09:00' }], ...extra,
}) as never

describe.skipIf(!localPgEnabled())('experience categories on PostgreSQL (Xưởng H4)', () => {
  let pg: LocalPg
  beforeAll(() => { pg = openLocalPg(4) })
  afterAll(async () => { if (pg) await pg.close() })
  const one = async (sql: string, params: unknown[] = []) => (await pg.db.query(sql, params)).rows[0]
  const row = () => one('SELECT category, categories, category_other FROM experiences WHERE experience_id=$1', [EXPERIENCE])

  it('old code: UPDATE of `category` only keeps working and fills `categories`', async () => {
    await pg.reseed()
    await pg.db.query(`UPDATE experiences SET category='Combo' WHERE experience_id=$1`, [EXPERIENCE])
    expect(await row()).toMatchObject({ category: 'Combo', categories: ['Combo'], category_other: null })
    await pg.db.query(`UPDATE experiences SET category='Sightseeing' WHERE experience_id=$1`, [EXPERIENCE])
    expect(await row()).toMatchObject({ category: 'Sightseeing', categories: ['Sightseeing'] })
  })

  it('new code: several categories are stored, `category` follows the first, and the "Khác" text is kept', async () => {
    await pg.db.query(`UPDATE experiences SET categories=$2::text[], category_other=$3 WHERE experience_id=$1`,
      [EXPERIENCE, '{"Cultural Show","Workshop/Hands-on"}', 'Kể chuyện nghề bên bếp lửa'])
    expect(await row()).toMatchObject({ category: 'Cultural Show', categories: ['Cultural Show', 'Workshop/Hands-on'], category_other: 'Kể chuyện nghề bên bếp lửa' })
  })

  it('old code changing `category` while the array is unchanged resets the array to that one value', async () => {
    await pg.db.query(`UPDATE experiences SET category='Combo' WHERE experience_id=$1`, [EXPERIENCE])
    expect(await row()).toMatchObject({ category: 'Combo', categories: ['Combo'] })
  })

  it('refuses duplicates, empty, unknown values and a blank or over-long "Khác"', async () => {
    const set = (sql: string, ...p: unknown[]) => pg.db.query(`UPDATE experiences SET ${sql} WHERE experience_id=$1`, [EXPERIENCE, ...p])
    await expect(set(`categories=$2::text[]`, '{"Combo","Combo"}')).rejects.toThrow(/experience_categories_distinct/)
    await expect(set(`categories=$2::text[]`, '{"Combo","Pottery"}')).rejects.toThrow(/experience_categories_chk/)
    await expect(set(`category_other=$2`, '   ')).rejects.toThrow(/experience_category_other_chk/)
    await expect(set(`category_other=$2`, 'x'.repeat(61))).rejects.toThrow()
  })

  it('INSERT with only `category` (old code) and with an array (new code)', async () => {
    const base = await one('SELECT * FROM experiences WHERE experience_id=$1', [EXPERIENCE])
    const insert = (id: string, category: string, categories?: string) => {
      const values: Record<string, unknown> = { ...base, experience_id: id, category }
      delete values.categories; delete values.category_other
      if (categories) values.categories = categories
      const keys = Object.keys(values)
      return pg.db.query(`INSERT INTO experiences (${keys.map(k => `"${k}"`).join(',')}) VALUES (${keys.map((k, i) => `$${i + 1}${k === 'categories' ? '::text[]' : k === 'cancellation_policy' ? '::jsonb' : ''}`).join(',')})`,
        keys.map(k => k === 'cancellation_policy' ? JSON.stringify(values[k]) : values[k]))
    }
    await insert(NEW_OLD, 'Culinary/Tasting')
    expect(await one('SELECT categories FROM experiences WHERE experience_id=$1', [NEW_OLD])).toEqual({ categories: ['Culinary/Tasting'] })
    await insert(NEW_NEW, 'Combo', '{"Sightseeing","Combo"}')
    expect(await one('SELECT category, categories FROM experiences WHERE experience_id=$1', [NEW_NEW])).toEqual({ category: 'Sightseeing', categories: ['Sightseeing', 'Combo'] })
  })
})

// The service writes and reads text[] / varchar through the restricted app login (hab_app), the way the live app does.
describe.skipIf(!localPgEnabled())('experience categories through the application store as hab_app (Xưởng H4)', () => {
  let pg: LocalPg, appPool: Pool, app: AsyncPostgresStore
  beforeAll(() => {
    pg = openLocalPg(4)
    appPool = new Pool({ connectionString: LOCAL_PG_URL, max: 6, options: '-c role=hab_app' })
    app = new AsyncPostgresStore(createDbClient(appPool))
  })
  afterAll(async () => { if (appPool) await appPool.end(); if (pg) await pg.close() })
  const asApp = <T>(work: () => Promise<T>) => withApplicationStore(app, work)
  const admin = (sql: string, params: unknown[] = []) => pg.db.query(sql, params)
  const script = async (file: string) => { await pg.pool.query(readFileSync(file, 'utf8')) }
  const owner = () => asApp(() => sessionContextFor(DEMO_IDENTITIES.provider))
  const stored = async (id: string) => (await admin('SELECT category, categories, category_other FROM experiences WHERE experience_id=$1', [id])).rows[0]

  it('the check file is all true for hab_app (on the seed, before any owner edits)', async () => {
    await pg.reseed()
    const rows = (await pg.pool.query(readFileSync(CHECK, 'utf8'))).rows as Array<{ check: string; ok: boolean }>
    expect(rows).toHaveLength(12)
    expect(rows.filter(row => !row.ok).map(row => row.check)).toEqual([])
  })

  it('create with several types and "Khác", read it back, edit it, clear "Khác", and refuse an empty list', async () => {
    await pg.reseed()
    const session = await owner()
    const created = await asApp(() => createExperience(session as never, input({ categories: ['Cultural Show', 'Workshop/Hands-on'], category_other: 'Kể chuyện nghề bên bếp lửa' })))
    expect(await stored(created.experience_id)).toEqual({ category: 'Cultural Show', categories: ['Cultural Show', 'Workshop/Hands-on'], category_other: 'Kể chuyện nghề bên bếp lửa' })
    const read = await asApp(() => getExperienceById(created.experience_id)) as Record<string, unknown>
    expect(readCategories(read)).toEqual(['Cultural Show', 'Workshop/Hands-on'])
    expect(readCategoryOther(read)).toBe('Kể chuyện nghề bên bếp lửa')
    await asApp(() => updateExperience(created.experience_id, session as never, { categories: ['Combo', 'Sightseeing', 'Culinary/Tasting'], category_other: null } as never))
    expect(await stored(created.experience_id)).toEqual({ category: 'Combo', categories: ['Combo', 'Sightseeing', 'Culinary/Tasting'], category_other: null })
    await asApp(() => updateExperience(created.experience_id, session as never, { categories: [] } as never))
      .then(() => { throw new Error('an empty list must be refused') }, (error: ExperienceError) => expect(error.statusCode).toBe(400))
    expect((await stored(created.experience_id)).categories).toEqual(['Combo', 'Sightseeing', 'Culinary/Tasting'])
  })

  it('code from before H4 (create and edit with only `category`) still works and fills `categories`', async () => {
    const session = await owner()
    const created = await asApp(() => createExperience(session as never, input({ category: 'Sightseeing' })))
    expect(await stored(created.experience_id)).toEqual({ category: 'Sightseeing', categories: ['Sightseeing'], category_other: null })
    await asApp(() => updateExperience(created.experience_id, session as never, { category: 'Combo' } as never))
    expect(await stored(created.experience_id)).toEqual({ category: 'Combo', categories: ['Combo'], category_other: null })
  })

  it('undo removes trigger, checks and columns (the old category column keeps working); the migration can be applied again', async () => {
    await admin('CREATE SCHEMA IF NOT EXISTS hab_internal'); await admin('CREATE TABLE IF NOT EXISTS hab_internal.migrations (name text PRIMARY KEY, sha256 text)') // scratch database only
    await script(UNDO)
    const gone = (await admin(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name='experiences' AND column_name IN ('categories','category_other')`)).rows[0]
    expect(gone.n).toBe(0)
    expect((await admin(`SELECT count(*)::int AS n FROM pg_trigger WHERE tgname='experiences_sync_categories_trg'`)).rows[0].n).toBe(0)
    expect((await admin(`SELECT count(*)::int AS n FROM pg_proc WHERE proname='experiences_sync_categories'`)).rows[0].n).toBe(0)
    await admin(`UPDATE experiences SET category='Combo' WHERE experience_id=$1`, [EXPERIENCE]) // old code, columns gone
    await script(MIGRATION)
    expect((await stored(EXPERIENCE)).categories).toEqual(['Combo']) // the backfill took the old value
    await script(MIGRATION) // re-runnable
  })
})
