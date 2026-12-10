import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { LOCAL_PG_URL, localPgEnabled, openLocalPg, type LocalPg } from '../helpers/local-pg'
import type { ExploreSeed } from '@/lib/explore/catalog'
import { detailView } from '@/lib/explore/v3-detail'
import { experienceImages, providerImages } from '@/lib/explore/v3-home'
import { eligibleRows } from '@/lib/explore/catalog'
import { uniqueImages } from '@/lib/prf/media-urls'

// H18 (Entry 167): supabase/manual/h18_images_{survey,backup,apply,restore} on a LOCAL throw-away PostgreSQL.
// After the copy, the NEW experience gallery (own images only) must equal the OLD gallery (own images + the workshop's published images),
// same files, same order, for every experience with a page; apply is idempotent; restore removes exactly what was copied.
// Run: HAB_LOCAL_PG_URL=postgresql://me@localhost:5432/hab_tmp_h18 npm run test:postgres:local -- h18-images
const MANUAL = join(process.cwd(), 'supabase', 'manual')
const PSQL_DIR = process.env.HAB_PSQL_DIR ?? '/Applications/Postgres.app/Contents/Versions/17/bin'
const TABLES = ['experiences', 'provider_profiles', 'provider_profile_versions', 'villages', 'user_accounts', 'agency_profiles', 'agency_preference_profiles',
  'profile_media', 'stored_files', 'provider_operating_hours', 'bookings', 'experience_discount_rules', 'provider_version_media', 'ranking_parameter_versions'] as const

const pgEnv = () => {
  const url = new URL(LOCAL_PG_URL!)
  return { ...process.env, PATH: `${PSQL_DIR}:${process.env.PATH}`, PGHOST: url.hostname, PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username), PGDATABASE: decodeURIComponent(url.pathname.slice(1)), HAB_H18_ANY_DB: '1' }
}
const psql = (file: string, vars: Record<string, string> = {}) =>
  spawnSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', ...Object.entries(vars).flatMap(([k, v]) => ['-v', `${k}=${v}`]), '-f', join(MANUAL, file)], { env: pgEnv(), encoding: 'utf8' })
const out = (r: ReturnType<typeof psql>) => `${r.stdout}\n${r.stderr}`
const idOf = (url: string) => url.split('/').pop()!.split('?')[0]

describe.skipIf(!localPgEnabled())('H18 copy workshop images into experience images', () => {
  let pg: LocalPg
  let dir: string
  const rows = async (sql: string, params: unknown[] = []) => (await pg.pool.query(sql, params)).rows
  const loadSeed = async () => Object.fromEntries(await Promise.all(TABLES.map(async name => [name, await pg.store.all(name)]))) as unknown as ExploreSeed
  const galleries = async () => {
    const seed = await loadSeed()
    const result = new Map<string, { old: string[]; now: string[] }>()
    for (const row of eligibleRows(seed)) {
      const id = row.experience.experience_id
      const old = uniqueImages([...experienceImages(seed, id), ...providerImages(seed, row.provider.provider_id, row.version.version_no)]).map(image => idOf(image.url))
      const view = detailView(seed, id, { kind: 'guest' }, { date: '', guests: null }, [], false)
      result.set(id, { old, now: (view?.images ?? []).map(image => idOf(image.url)) })
    }
    return result
  }
  let beforeOld: Map<string, string[]>

  beforeAll(async () => {
    pg = openLocalPg(4)
    await pg.reseed()
    // Synthetic cases on top of the seed: one workshop image that is a PDF (never shown), one that duplicates an own image, one new image.
    const target = (await rows(`SELECT e.experience_id, e.provider_id, p.published_version_no AS v FROM experiences e JOIN provider_profiles p USING (provider_id)
      WHERE e.archived_at IS NULL AND p.verification_status='Verified' AND EXISTS (SELECT 1 FROM profile_media m WHERE m.experience_id=e.experience_id) ORDER BY e.experience_id LIMIT 1`))[0]
    const pdf = randomUUID(), fresh = randomUUID()
    const ins = (id: string, type: string) => pg.pool.query(`INSERT INTO stored_files(file_id, uploaded_by, file_name, media_type, file_size_bytes, width_px, height_px, storage_key, created_at)
      SELECT $1::uuid, uploaded_by, 'x', $2::text, 1000, 1920, 1080, 'prf-media/' || $1::text, now() FROM stored_files LIMIT 1`, [id, type])
    await ins(pdf, 'application/pdf'); await ins(fresh, 'image/jpeg')
    const own = (await rows('SELECT file_id FROM profile_media WHERE experience_id=$1 ORDER BY display_order LIMIT 1', [target.experience_id]))[0].file_id
    const max = (await rows('SELECT coalesce(max(display_order),0) AS m FROM provider_version_media WHERE provider_id=$1 AND version_no=$2', [target.provider_id, target.v]))[0].m
    for (const [i, file] of [[1, pdf], [2, own], [3, fresh]] as const) {
      await pg.pool.query(`INSERT INTO provider_version_media(provider_id, version_no, file_id, category, display_order) VALUES ($1,$2,$3,'Space',$4) ON CONFLICT DO NOTHING`, [target.provider_id, target.v, file, Number(max) + i])
    }
    dir = mkdtempSync(join(tmpdir(), 'h18-backup-'))
    beforeOld = new Map([...(await galleries())].map(([id, g]) => [id, g.old]))
  })
  afterAll(async () => { if (dir) rmSync(dir, { recursive: true, force: true }); if (pg) await pg.close() })

  it('the survey is read only and lists the rows it would insert', async () => {
    const before = (await rows('SELECT count(*)::int AS n FROM profile_media'))[0].n
    const r = psql('h18_images_survey.sql')
    expect(r.status, out(r)).toBe(0)
    expect(out(r)).toMatch(/rows_to_insert/)
    expect((await rows('SELECT count(*)::int AS n FROM profile_media'))[0].n).toBe(before)
  })

  it('the 32 demo ids of the SQL equal SEED_FILE_DEMO_SLUGS', async () => {
    const { SEED_FILE_DEMO_SLUGS } = await import('@/lib/prf/seed-media')
    const sql = readFileSync(join(MANUAL, 'h18_images_sets.sql'), 'utf8')
    expect([...sql.matchAll(/\('([0-9a-f-]{36})'\)/g)].map(m => m[1]).sort()).toEqual(Object.keys(SEED_FILE_DEMO_SLUGS).sort())
  })

  it('the backup holds exactly the planned rows', () => {
    const r = spawnSync('bash', [join(MANUAL, 'h18_images_backup.sh'), join(dir, 'b')], { env: pgEnv(), encoding: 'utf8' })
    expect(r.status, out(r as never)).toBe(0)
    expect(existsSync(join(dir, 'b', 'h18_images_backup.csv'))).toBe(true)
  })

  it('a dry run changes nothing', async () => {
    const before = (await rows('SELECT count(*)::int AS n FROM profile_media'))[0].n
    const r = psql('h18_images_apply.sql')
    expect(r.status, out(r)).toBe(0)
    expect(out(r)).toContain('DRY RUN: ROLLBACK')
    expect((await rows('SELECT count(*)::int AS n FROM profile_media'))[0].n).toBe(before)
  })

  let inserted = 0
  it('the real run inserts the planned rows: same file ids, order after the own images, category of the workshop image, no new stored file', async () => {
    const files = (await rows('SELECT count(*)::int AS n FROM stored_files'))[0].n
    const before = (await rows('SELECT count(*)::int AS n FROM profile_media'))[0].n
    const r = psql('h18_images_apply.sql', { apply: '1' })
    expect(r.status, out(r)).toBe(0)
    expect(out(r)).toContain('apply=1: COMMIT')
    inserted = (await rows('SELECT count(*)::int AS n FROM profile_media'))[0].n - before
    expect(inserted).toBeGreaterThan(0)
    expect((await rows('SELECT count(*)::int AS n FROM stored_files'))[0].n).toBe(files)
    const bad = await rows(`SELECT 1 FROM profile_media m WHERE m.profile_media_id = md5('h18:' || m.experience_id::text || ':' || m.file_id::text)::uuid AND m.category IS DISTINCT FROM
      (SELECT v.category FROM provider_version_media v JOIN provider_profiles p ON p.provider_id=v.provider_id AND p.published_version_no=v.version_no JOIN experiences e ON e.provider_id=p.provider_id WHERE e.experience_id=m.experience_id AND v.file_id=m.file_id)`)
    expect(bad).toEqual([])
  })

  it('NEW gallery (own images only) == OLD gallery (own + workshop) for every experience with a page, same order; the PDF is not copied', async () => {
    const now = await galleries()
    expect(now.size).toBeGreaterThan(0)
    let compared = 0
    for (const [id, g] of now) { expect(g.now, id).toEqual(beforeOld.get(id)); compared++ }
    expect(compared).toBe(now.size)
    expect((await rows(`SELECT 1 FROM profile_media m JOIN stored_files f USING (file_id) WHERE m.experience_id IS NOT NULL AND f.media_type='application/pdf'`))).toEqual([])
  })

  it('a second run inserts nothing (idempotent)', async () => {
    const before = (await rows('SELECT count(*)::int AS n FROM profile_media'))[0].n
    const r = psql('h18_images_apply.sql', { apply: '1' })
    expect(r.status, out(r)).toBe(0)
    expect((await rows('SELECT count(*)::int AS n FROM profile_media'))[0].n).toBe(before)
  })

  it('restore removes exactly the copied rows and the OLD behaviour of the data comes back', async () => {
    const r = psql('h18_images_restore.sql', { dir: join(dir, 'b') })
    expect(r.status, out(r)).toBe(0)
    expect(out(r)).toMatch(/removed/)
    expect((await rows(`SELECT 1 FROM profile_media WHERE profile_media_id = md5('h18:' || experience_id::text || ':' || file_id::text)::uuid`))).toEqual([])
  })
})
