import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { LOCAL_PG_URL, localPgEnabled, openLocalPg, type LocalPg } from '../helpers/local-pg'

// H27 (Khánh Linh 20/12) on a LOCAL throw-away PostgreSQL migrated with supabase/migrations (the new CHECK of
// 20261220100000_hab_booking_hold_before_start) and the synthetic seed, plus planted On hold bookings around now():
//   OK (start in 40 h) → start − 24 h · LATE (start in 10 h, 24 h mark passed) → least(start − 1 h, now + 2 h) · PAID (reported) untouched
//   MANUAL (start in 30 min) untouched · EXPIRED (hold passed) untouched · FAR (hold already before start − 24 h) not a candidate
// Run: HAB_LOCAL_PG_URL=postgresql://me@localhost:5432/hab_tmp_h27 npm run test:postgres:local -- h27-hold-fix
const MANUAL = join(process.cwd(), 'supabase', 'manual')
const MIGRATION = join(process.cwd(), 'supabase', 'migrations', '20261220100000_hab_booking_hold_before_start.sql')
const PSQL_DIR = process.env.HAB_PSQL_DIR ?? '/Applications/Postgres.app/Contents/Versions/17/bin'

const pgEnv = (extra: Record<string, string> = {}) => {
  const url = new URL(LOCAL_PG_URL!)
  return { ...process.env, PATH: `${PSQL_DIR}:${process.env.PATH}`, PGHOST: url.hostname, PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)), PGPASSWORD: '', HAB_H27_ANY_DB: '1', ...extra }
}
const psqlFile = (path: string, vars: Record<string, string> = {}) =>
  spawnSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', ...Object.entries(vars).flatMap(([k, v]) => ['-v', `${k}=${v}`]), '-f', path], { env: pgEnv(), encoding: 'utf8' })
const psql = (file: string, vars: Record<string, string> = {}) => psqlFile(join(MANUAL, file), vars)
const out = (r: { stdout: string; stderr: string }) => `${r.stdout}\n${r.stderr}`
const changedCount = (o: string) => Number(/rows_to_change\s*\n[-+\s]*\n\s*(\d+)/.exec(o)?.[1] ?? NaN)
const HOUR = 3_600_000

describe.skipIf(!localPgEnabled())('H27 hold before start: migration, survey, apply, backup, restore', () => {
  let pg: LocalPg
  let dir: string
  const rows = async (sql: string, params: unknown[] = []) => (await pg.pool.query(sql, params)).rows
  const one = async (sql: string, params: unknown[] = []) => (await rows(sql, params))[0]
  const snapshot = async () => (await one(`SELECT md5(string_agg(to_jsonb(b)::text, '|' ORDER BY booking_id)) AS h FROM bookings b`)).h as string
  const hold = async (bookingId: string) => Date.parse((await one(`SELECT hold_expires_at FROM bookings WHERE booking_id=$1`, [bookingId])).hold_expires_at)
  const id: Record<string, string> = {}
  let original = ''
  let expected = 0
  let startOf: Record<string, number> = {}

  // plant one On hold booking: times in hours from now(); created < hold <= created + 72 h (the new CHECK)
  const plant = async (key: string, bookingId: string, createdH: number, holdH: number, startH: number, paid = false) => {
    await pg.pool.query(`UPDATE bookings SET status='On hold', arrival_at=NULL, refund_status=NULL, paid_reported_at=${paid ? 'now()' : 'NULL'},
        created_at=now() + make_interval(secs => $2::float8 * 3600), updated_at=now() + make_interval(secs => $2::float8 * 3600),
        hold_expires_at=now() + make_interval(secs => $3::float8 * 3600), start_at=now() + make_interval(secs => $4::float8 * 3600),
        end_at=now() + make_interval(secs => $4::float8 * 3600) + make_interval(mins => duration_minutes) WHERE booking_id=$1`, [bookingId, createdH, holdH, startH])
    id[key] = bookingId
  }

  beforeAll(async () => {
    pg = openLocalPg(4)
    await pg.reseed()
    const ids = (await rows(`SELECT booking_id::text AS b FROM bookings ORDER BY booking_id::text COLLATE "C" LIMIT 6`)).map(r => r.b as string)
    // every other On hold / Booked booking out of the way of the planted slots (they are in the past in the seed)
    await pg.pool.query(`UPDATE bookings SET status='Cancelled' WHERE booking_id <> ALL($1::uuid[]) AND status IN ('On hold','Booked') AND start_at > now() - interval '1 day'`, [ids])
    await plant('OK', ids[0], -1, 71, 40)
    await plant('LATE', ids[1], -30, 42, 10)
    await plant('PAID', ids[2], -1, 71, 50, true)
    await plant('MANUAL', ids[3], -10, 62, 0.5)
    await plant('EXPIRED', ids[4], -80, -8, 12)
    await plant('FAR', ids[5], -1, 71, 200)
    startOf = Object.fromEntries(await Promise.all(Object.entries(id).map(async ([k, b]) => [k, Date.parse((await one(`SELECT start_at FROM bookings WHERE booking_id=$1`, [b])).start_at)])))
    original = await snapshot()
    dir = mkdtempSync(join(tmpdir(), 'h27-'))
  }, 120_000)
  afterAll(async () => { if (dir) rmSync(dir, { recursive: true, force: true }); await pg?.close() })

  it('the migration is in place, re-runnable, and the CHECK is "created < hold <= created + 72 h" (no rule on start_at)', async () => {
    const r = psqlFile(MIGRATION)
    expect(r.status, out(r)).toBe(0)
    const def = (await one(`SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conname='booking_hold_expiry_chk'`)).d as string
    expect(def).toMatch(/hold_expires_at > created_at\) AND \(hold_expires_at <= \(created_at \+ '72:00:00'::interval\)/)
    expect(def).not.toContain('start_at')
    const b = id.FAR
    for (const [value, ok] of [[`created_at + interval '72 hours'`, true], [`created_at + interval '10 hours'`, true], [`created_at + interval '73 hours'`, false], [`created_at`, false]] as const) {
      const client = await pg.pool.connect()
      try {
        await client.query('BEGIN')
        const attempt = client.query(`UPDATE bookings SET hold_expires_at = ${value} WHERE booking_id=$1`, [b])
        if (ok) await expect(attempt).resolves.toBeTruthy(); else await expect(attempt).rejects.toThrow(/booking_hold_expiry_chk/)
      } finally { await client.query('ROLLBACK'); client.release() }
    }
    expect(await snapshot()).toBe(original)
  })

  it('the survey changes nothing and lists codes, kinds and times only', async () => {
    const r = psql('h27_survey.sql')
    expect(r.status, out(r)).toBe(0)
    const o = out(r)
    expected = changedCount(o)
    expect(expected).toBe(2)
    expect(o).toMatch(/check_moi\s*\n[-+\s]*\n.*\| t\b/)
    const code = (key: string) => `HAB-${id[key].slice(0, 6).toUpperCase()}`
    expect(o).toContain(code('LATE'))
    expect(o).toContain(code('PAID'))
    expect(o).toContain(code('MANUAL'))
    expect(o).toContain(code('EXPIRED'))
    expect(o).not.toContain(code('FAR'))
    expect(o).not.toMatch(/@|company_name|full_name/)
    expect(await snapshot()).toBe(original)
  })

  it('the backup refuses a folder inside the repository and a database that is not the PROD ref; else holds the planned rows', () => {
    const inside = spawnSync('bash', [join(MANUAL, 'h27_backup.sh'), join(process.cwd(), 'h27-backup-test')], { env: pgEnv(), encoding: 'utf8' })
    expect(inside.status).not.toBe(0)
    expect(existsSync(join(process.cwd(), 'h27-backup-test'))).toBe(false)
    const noRef = spawnSync('bash', [join(MANUAL, 'h27_backup.sh'), join(dir, 'x')], { env: pgEnv({ HAB_H27_ANY_DB: '0' }), encoding: 'utf8' })
    expect(noRef.status).not.toBe(0)
    const r = spawnSync('bash', [join(MANUAL, 'h27_backup.sh'), join(dir, 'b')], { env: pgEnv(), encoding: 'utf8' })
    expect(r.status, out(r)).toBe(0)
    const lines = readFileSync(join(dir, 'b', 'h27_backup.csv'), 'utf8').trim().split('\n')
    expect(lines[0]).toBe('booking_id,kind,old_hold,new_hold')
    expect(lines.slice(1).map(l => l.split(',').slice(0, 2).join(',')).sort()).toEqual([`${id.LATE},late`, `${id.OK},ok`].sort())
  })

  it('a dry run changes nothing; apply=1 needs -v expect equal to the survey', async () => {
    const dry = psql('h27_apply.sql')
    expect(dry.status, out(dry)).toBe(0)
    expect(out(dry)).toMatch(/DRY RUN: ROLLBACK/)
    expect(await snapshot()).toBe(original)
    expect(psql('h27_apply.sql', { apply: '1' }).status).not.toBe(0)
    const wrong = psql('h27_apply.sql', { apply: '1', expect: String(expected - 1) })
    expect(wrong.status).not.toBe(0)
    expect(out(wrong)).toMatch(/Run the survey again/)
    expect(await snapshot()).toBe(original)
  })

  it('apply waits for the app lock of a booking it changes and gives up after lock_timeout, changing nothing', async () => {
    const client = await pg.pool.connect()
    try {
      await client.query('BEGIN')
      await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`hab:booking:${id.OK}`])
      const r = psql('h27_apply.sql', { apply: '1', expect: String(expected) })
      expect(r.status).not.toBe(0)
      expect(out(r)).toMatch(/lock timeout/i)
    } finally { await client.query('ROLLBACK'); client.release() }
    expect(await snapshot()).toBe(original)
  }, 30_000)

  it('the real run changes exactly the hold of OK and LATE; PAID, MANUAL, EXPIRED, FAR untouched', async () => {
    const before = Object.fromEntries(await Promise.all(Object.entries(id).map(async ([k, b]) => [k, await hold(b)])))
    const others = await one(`SELECT md5(string_agg((to_jsonb(b) - 'hold_expires_at')::text, '|' ORDER BY booking_id)) AS h FROM bookings b`)
    const r = psql('h27_apply.sql', { apply: '1', expect: String(expected) })
    expect(r.status, out(r)).toBe(0)
    expect(out(r)).toMatch(/apply=1: COMMIT/)
    expect(await hold(id.OK)).toBe(startOf.OK - 24 * HOUR)
    const now = Date.now()
    const late = await hold(id.LATE)
    expect(late).toBeGreaterThan(now + 1.5 * HOUR)
    expect(late).toBeLessThanOrEqual(now + 2 * HOUR + 60_000)
    for (const key of ['PAID', 'MANUAL', 'EXPIRED', 'FAR']) expect(await hold(id[key])).toBe(before[key])
    expect((await one(`SELECT md5(string_agg((to_jsonb(b) - 'hold_expires_at')::text, '|' ORDER BY booking_id)) AS h FROM bookings b`)).h).toBe(others.h)
    // a second survey finds nothing left to change
    expect(changedCount(out(psql('h27_survey.sql')))).toBe(0)
  })

  it('restore puts the old holds back (dry run first)', async () => {
    const dry = psql('h27_restore.sql', { dir: join(dir, 'b') })
    expect(dry.status, out(dry)).toBe(0)
    expect(out(dry)).toMatch(/DRY RUN/)
    const r = psql('h27_restore.sql', { dir: join(dir, 'b'), apply: '1' })
    expect(r.status, out(r)).toBe(0)
    expect(out(r)).toMatch(/restored \| skipped\s*\n[-+]+\n\s*2 \|\s*0/)
    expect(await snapshot()).toBe(original)
  })
})
