import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { LOCAL_PG_URL, localPgEnabled, openLocalPg, type LocalPg } from '../helpers/local-pg'

// H17 (Entry 166) on a LOCAL throw-away PostgreSQL with the synthetic seed:
// - migration 20261209170000 (capacity trigger checks only INSERT and a changed group_size / experience_id), its undo and its check file;
// - supabase/manual/h17_{survey,backup.sh,booking_terms_fill,address_fix,restore}.sql.
// Run: HAB_LOCAL_PG_URL=postgresql://me@localhost:5432/hab_tmp_h17 npm run test:postgres:local -- h17-scripts
const ROOT = process.cwd()
const MANUAL = join(ROOT, 'supabase', 'manual')
const MIGRATION = join(ROOT, 'supabase', 'migrations', '20261209170000_hab_booking_capacity_on_change.sql')
const PSQL_DIR = process.env.HAB_PSQL_DIR ?? '/Applications/Postgres.app/Contents/Versions/17/bin'
const KEYS = ['price_per_person', 'group_discounts', 'location_address']
const PLACEHOLDER = 'Địa điểm minh họa tại Bát Tràng, Hà Nội — không phải địa chỉ kinh doanh thật'

const pgEnv = () => {
  const url = new URL(LOCAL_PG_URL!)
  return { ...process.env, PATH: `${PSQL_DIR}:${process.env.PATH}`, PGHOST: url.hostname, PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username), PGDATABASE: decodeURIComponent(url.pathname.slice(1)) }
}
const psqlFile = (file: string, vars: Record<string, string> = {}, single = false) =>
  spawnSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', ...(single ? ['-1'] : []), ...Object.entries(vars).flatMap(([k, v]) => ['-v', `${k}=${v}`]), '-f', file], { env: pgEnv(), encoding: 'utf8' })
const psql = (name: string, vars: Record<string, string> = {}) => psqlFile(join(MANUAL, name), vars)
const out = (r: ReturnType<typeof psqlFile>) => `${r.stdout}\n${r.stderr}`
const backup = (part: 'fill' | 'address') => {
  const dir = join(mkdtempSync(join(tmpdir(), 'h17-backup-')), 'b')
  return { dir, r: spawnSync('bash', [join(MANUAL, 'h17_backup.sh'), dir, part], { env: pgEnv(), encoding: 'utf8' }) }
}

describe.skipIf(!localPgEnabled())('H17 capacity trigger migration + booking terms fill + placeholder address fix', () => {
  let pg: LocalPg
  const dirs: string[] = []
  const q = async (sql: string, params: unknown[] = []) => (await pg.pool.query(sql, params)).rows
  const snapshots = async (): Promise<Record<string, Record<string, unknown>>> => Object.fromEntries((await q('SELECT booking_id, conditions_snapshot FROM bookings ORDER BY booking_id')).map(r => [r.booking_id, r.conditions_snapshot]))
  const addresses = async () => ({
    experiences: await q('SELECT experience_id, experience_location_address FROM experiences ORDER BY 1'),
    versions: await q('SELECT provider_id, version_no, location_address FROM provider_profile_versions ORDER BY 1, 2'),
  })
  let EXP = '', PROVIDER = '', VILLAGE_ADDRESS = '', COMPLETED = ''

  beforeAll(async () => {
    pg = openLocalPg()
    await pg.reseed()
    await q(`CREATE SCHEMA IF NOT EXISTS hab_internal; CREATE TABLE IF NOT EXISTS hab_internal.migrations(name text PRIMARY KEY, sha256 text NOT NULL DEFAULT '', applied_at timestamptz NOT NULL DEFAULT now())`)
    // reseed() empties tables only: start every run from the B5 trigger body (the state before the migration).
    const reset = psqlFile(join(MANUAL, '20261209170000_hab_booking_capacity_on_change_undo.sql'))
    if (reset.status !== 0) throw new Error(out(reset))
    // A Completed booking of an experience whose workshop has a complete village.
    const row = (await q(`SELECT b.booking_id, b.experience_id, b.provider_id, b.group_size, concat_ws(', ', v.name, v.district, v.city_province) AS village
      FROM bookings b JOIN provider_profiles p ON p.provider_id = b.provider_id JOIN villages v ON v.village_id = p.village_id
      WHERE b.status = 'Completed' AND v.district IS NOT NULL ORDER BY b.booking_id LIMIT 1`))[0]
    COMPLETED = row.booking_id; EXP = row.experience_id; PROVIDER = row.provider_id; VILLAGE_ADDRESS = row.village
    await q(`UPDATE experiences SET experience_location_address = $2 WHERE experience_id = $1`, [EXP, PLACEHOLDER])
    await q(`UPDATE provider_profile_versions SET location_address = $2 WHERE provider_id = $1`, [PROVIDER, PLACEHOLDER])
  })
  afterAll(async () => { for (const dir of dirs) rmSync(join(dir, '..'), { recursive: true, force: true }); if (pg) await pg.close() })

  it('before the migration: any UPDATE of a Booking above the current max_participants fails (the B5 trigger)', async () => {
    await q(`UPDATE experiences SET max_participants = 1 WHERE experience_id = $1`, [EXP])
    await expect(q(`UPDATE bookings SET updated_at = updated_at WHERE booking_id = $1`, [COMPLETED])).rejects.toThrow(/exceeds Experience max_participants/)
  })

  it('the fill refuses to run before the migration and changes nothing', async () => {
    const before = await snapshots()
    const r = psql('h17_booking_terms_fill.sql', { apply: '1' })
    expect(r.status).not.toBe(0)
    expect(out(r)).toContain('apply migration 20261209170000')
    expect(await snapshots()).toEqual(before)
  })

  it('migration: an UPDATE that keeps group_size passes; a bigger group or a new booking above the maximum still fails; check file 4 × t', async () => {
    const r = psqlFile(MIGRATION, {}, true)
    expect(r.status, out(r)).toBe(0)
    await expect(q(`UPDATE bookings SET updated_at = updated_at WHERE booking_id = $1`, [COMPLETED])).resolves.toBeDefined()
    await expect(q(`UPDATE bookings SET group_size = group_size + 1 WHERE booking_id = $1`, [COMPLETED])).rejects.toThrow(/exceeds Experience max_participants/)
    const check = psqlFile(join(MANUAL, '20261209170000_hab_booking_capacity_on_change_check.sql'))
    expect(check.status, out(check)).toBe(0)
    expect(check.stdout.match(/\| t$/gm)).toHaveLength(4)
    expect(check.stdout).not.toMatch(/\| f$/m)
  })

  it('undo puts the B5 body back (and removes the ledger row); re-applying works again', async () => {
    await q(`INSERT INTO hab_internal.migrations(name) VALUES ('20261209170000_hab_booking_capacity_on_change.sql') ON CONFLICT DO NOTHING`)
    const undo = psqlFile(join(MANUAL, '20261209170000_hab_booking_capacity_on_change_undo.sql'))
    expect(undo.status, out(undo)).toBe(0)
    await expect(q(`UPDATE bookings SET updated_at = updated_at WHERE booking_id = $1`, [COMPLETED])).rejects.toThrow(/exceeds/)
    expect(await q(`SELECT 1 FROM hab_internal.migrations WHERE name = '20261209170000_hab_booking_capacity_on_change.sql'`)).toHaveLength(0)
    expect(psqlFile(MIGRATION, {}, true).status).toBe(0)
  })

  it('survey: counts, five examples, the placeholder rows and no odd row; read only', async () => {
    const [before, addrBefore] = [await snapshots(), await addresses()]
    const r = psql('h17_survey.sql')
    expect(r.status, out(r)).toBe(0)
    const total = (await q('SELECT count(*)::int AS n FROM bookings'))[0].n
    expect(r.stdout).toMatch(new RegExp(`bookings_to_fill \\| bookings_total\\s*\\n-+\\+-+\\n\\s*${total} \\|\\s*${total}\\b`))
    expect(r.stdout).toContain(PLACEHOLDER)
    expect(r.stdout).toContain(VILLAGE_ADDRESS)
    expect(r.stdout).toMatch(/experiences\.experience_location_address\s*\|\s*1\s*\|\s*1\s*\|\s*1\s*\|\s*0/)
    expect(r.stdout).toMatch(/migration_20261209170000_applied\s*\n-+\+-+\n\s*1 \| t/)
    expect(await snapshots()).toEqual(before)
    expect(await addresses()).toEqual(addrBefore)
  })

  it('address fix: stops on an odd value and changes nothing', async () => {
    const other = (await q(`SELECT experience_id FROM experiences WHERE experience_id <> $1 ORDER BY 1 LIMIT 1`, [EXP]))[0].experience_id
    const old = (await q(`SELECT experience_location_address AS a FROM experiences WHERE experience_id = $1`, [other]))[0].a
    await q(`UPDATE experiences SET experience_location_address = 'Địa điểm minh họa — không phải địa chỉ thật' WHERE experience_id = $1`, [other])
    const before = await addresses()
    const r = psql('h17_address_fix.sql', { apply: '1' })
    expect(r.status).not.toBe(0)
    expect(out(r)).toContain('not the expected form')
    expect(await addresses()).toEqual(before)
    await q(`UPDATE experiences SET experience_location_address = $2 WHERE experience_id = $1`, [other, old])
  })

  it('address fix: backup, dry run unchanged, apply replaces only the placeholders with the village address; restore puts them back', async () => {
    const before = await addresses()
    const b = backup('address'); dirs.push(b.dir)
    expect(b.r.status, out(b.r)).toBe(0)
    expect(b.r.stdout).toMatch(/C placeholder addresses\s+(\d+) rows/)
    const placeholders = (await q(`SELECT count(*)::int AS n FROM provider_profile_versions WHERE provider_id = $1`, [PROVIDER]))[0].n + 1
    expect(b.r.stdout).toMatch(new RegExp(`C placeholder addresses\\s+${placeholders} rows`))
    expect(b.r.stdout).toMatch(/A1 bookings to fill\s+0 rows/)
    const dry = psql('h17_address_fix.sql')
    expect(dry.status, out(dry)).toBe(0)
    expect(dry.stdout).toContain('DRY RUN: ROLLBACK')
    expect(await addresses()).toEqual(before)
    const real = psql('h17_address_fix.sql', { apply: '1' })
    expect(real.status, out(real)).toBe(0)
    expect(real.stdout).toContain('apply=1: COMMIT')
    expect((await q(`SELECT experience_location_address AS a FROM experiences WHERE experience_id = $1`, [EXP]))[0].a).toBe(VILLAGE_ADDRESS)
    expect((await q(`SELECT DISTINCT location_address AS a FROM provider_profile_versions WHERE provider_id = $1`, [PROVIDER])).map(r => r.a)).toEqual([VILLAGE_ADDRESS])
    const after = await addresses()
    const changedRows = after.experiences.filter((row, i) => row.experience_location_address !== before.experiences[i].experience_location_address).length
      + after.versions.filter((row, i) => row.location_address !== before.versions[i].location_address).length
    expect(changedRows).toBe(placeholders)
    const restore = psql('h17_restore.sql', { dir: b.dir })
    expect(restore.status, out(restore)).toBe(0)
    expect(await addresses()).toEqual(before)
    expect(psql('h17_address_fix.sql', { apply: '1' }).status).toBe(0) // leave it fixed for the next tests
  })

  it('fill: backup, dry run unchanged, apply adds only the missing keys; other keys untouched; a Booking above the maximum is filled', async () => {
    const own = (await q(`SELECT booking_id FROM bookings WHERE booking_id <> $1 ORDER BY 1 LIMIT 1`, [COMPLETED]))[0].booking_id
    await q(`UPDATE bookings SET conditions_snapshot = conditions_snapshot || '{"price_per_person": 1}'::jsonb WHERE booking_id = $1`, [own])
    const before = await snapshots()
    const b = backup('fill'); dirs.push(b.dir)
    expect(b.r.status, out(b.r)).toBe(0)
    expect(b.r.stdout).toMatch(new RegExp(`A1 bookings to fill\\s+${Object.keys(before).length} rows`))
    expect(b.r.stdout).toMatch(/C placeholder addresses\s+0 rows/)
    const dry = psql('h17_booking_terms_fill.sql')
    expect(dry.status, out(dry)).toBe(0)
    expect(await snapshots()).toEqual(before)
    const real = psql('h17_booking_terms_fill.sql', { apply: '1' })
    expect(real.status, out(real)).toBe(0)
    const after = await snapshots()
    for (const [id, snap] of Object.entries(after)) {
      for (const key of KEYS) expect(snap, id).toHaveProperty(key)
      const strip = (s: Record<string, unknown>) => Object.fromEntries(Object.entries(s).filter(([k]) => !KEYS.includes(k)))
      expect(strip(snap), id).toEqual(strip(before[id]))
    }
    expect(after[own].price_per_person).toBe(1) // an existing key is never overwritten
    const exp = (await q(`SELECT price_per_person, experience_location_address FROM experiences WHERE experience_id = $1`, [EXP]))[0]
    expect(after[COMPLETED].price_per_person).toBe(Number(exp.price_per_person))
    expect(after[COMPLETED].location_address).toBe(VILLAGE_ADDRESS)
    expect(Array.isArray(after[COMPLETED].group_discounts)).toBe(true)
  })

  it('fill is idempotent: a second run plans 0 and changes nothing', async () => {
    const before = await snapshots()
    const r = psql('h17_booking_terms_fill.sql', { apply: '1' })
    expect(r.status, out(r)).toBe(0)
    expect(await snapshots()).toEqual(before)
    const s = psql('h17_survey.sql')
    expect(s.stdout).toMatch(/bookings_to_fill \| bookings_total\s*\n-+\+-+\n\s*0 \|/)
  })

  it('restore of the fill backup puts every snapshot back exactly', async () => {
    const dir = dirs[dirs.length - 1]
    const r = psql('h17_restore.sql', { dir })
    expect(r.status, out(r)).toBe(0)
    expect(r.stdout).toMatch(/A1 bookings\s*\|\s*\d+\s*\|\s*0/)
    const rows = readFileSync(join(dir, 'h17_fill_backup.csv'), 'utf8').trim().split('\n').length - 1
    expect(rows).toBeGreaterThan(0)
    const restored = await snapshots()
    expect(Object.values(restored).filter(s => !KEYS.every(k => k in s)).length).toBe(rows)
  })
})
