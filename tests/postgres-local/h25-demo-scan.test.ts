import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { LOCAL_PG_URL, localPgEnabled, openLocalPg, type LocalPg } from '../helpers/local-pg'

// H25: supabase/manual/h25_demo_survey.sql (scan of every text / varchar / jsonb column of public) and
// h25_artisan_{rules,plan,apply,restore}.sql + h25_artisan_backup.sh (fake "[DEMO] Nghệ nhân mẫu N" artisan names → the
// workshop owner's user_accounts.full_name) on a LOCAL throw-away PostgreSQL with the synthetic seed.
// Run: HAB_LOCAL_PG_URL=postgresql://me@localhost:5432/hab_tmp_h25 npm run test:postgres:local -- h25-demo-scan
const MANUAL = join(process.cwd(), 'supabase', 'manual')
const PSQL_DIR = process.env.HAB_PSQL_DIR ?? '/Applications/Postgres.app/Contents/Versions/17/bin'

const pgEnv = (extra: Record<string, string> = {}) => {
  const url = new URL(LOCAL_PG_URL!)
  return { ...process.env, PATH: `${PSQL_DIR}:${process.env.PATH}`, PGHOST: url.hostname, PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)), PGPASSWORD: '', HAB_H25_ANY_DB: '1', ...extra }
}
const psql = (file: string, vars: Record<string, string> = {}) =>
  spawnSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', ...Object.entries(vars).flatMap(([k, v]) => ['-v', `${k}=${v}`]), '-f', join(MANUAL, file)], { env: pgEnv(), encoding: 'utf8' })
const out = (r: { stdout: string; stderr: string }) => `${r.stdout}\n${r.stderr}`
const fake = (n: number) => `[DEMO] Nghệ nhân mẫu ${n}`

describe.skipIf(!localPgEnabled())('H25 demo leftovers: survey of every text column, artisan names → owner name', () => {
  let pg: LocalPg
  let dir: string
  const rows = async (sql: string, params: unknown[] = []) => (await pg.pool.query(sql, params)).rows
  const names = async (providerId: string, versionNo: number) =>
    (await rows('SELECT artisan_names AS a FROM provider_profile_versions WHERE provider_id=$1 AND version_no=$2', [providerId, versionNo]))[0].a as string[] | null
  const setNames = (providerId: string, versionNo: number, value: string[]) =>
    pg.pool.query('UPDATE provider_profile_versions SET artisan_names=$3::jsonb WHERE provider_id=$1 AND version_no=$2', [providerId, versionNo, JSON.stringify(value)])
  const setOwner = (providerId: string, fullName: string) =>
    pg.pool.query('UPDATE user_accounts SET full_name=$2 WHERE user_id=(SELECT user_id FROM provider_profiles WHERE provider_id=$1)', [providerId, fullName])
  const addVersion = (providerId: string, from: number, to: number, status: string, value: string[]) =>
    pg.pool.query(`INSERT INTO provider_profile_versions SELECT (jsonb_populate_record(NULL::provider_profile_versions, to_jsonb(v) || jsonb_build_object(
      'version_no', $3::int, 'version_status', $4::text, 'published_at', CASE WHEN $4 = 'Superseded' THEN to_jsonb(v.published_at) ELSE 'null'::jsonb END,
      'artisan_names', $5::jsonb))).* FROM provider_profile_versions v WHERE v.provider_id=$1 AND v.version_no=$2`, [providerId, from, to, status, JSON.stringify(value)])
  // every text-ish value of the tables a script could touch, to prove "nothing else changed"
  const snapshot = async () => (await rows(`SELECT md5(string_agg(t, '|' ORDER BY t)) AS h FROM (
      SELECT 'v:' || provider_id || ':' || version_no || ':' || to_jsonb(v)::text AS t FROM provider_profile_versions v
      UNION ALL SELECT 'u:' || to_jsonb(u)::text FROM user_accounts u
      UNION ALL SELECT 'p:' || to_jsonb(p)::text FROM provider_profiles p
      UNION ALL SELECT 'e:' || to_jsonb(e)::text FROM experiences e
      UNION ALL SELECT 'a:' || to_jsonb(a)::text FROM audit_logs a) s`))[0].h as string

  let P: Array<{ id: string; v: number; w: number }> = []
  let before: Map<string, string[] | null>

  beforeAll(async () => {
    pg = openLocalPg(4)
    await pg.reseed()
    P = await rows(`SELECT p.provider_id::text AS id, p.published_version_no AS v FROM provider_profiles p
      JOIN provider_profile_versions v ON v.provider_id=p.provider_id AND v.version_no=p.published_version_no AND v.version_status='Verified'
      ORDER BY p.provider_id::text COLLATE "C" LIMIT 5`)
    expect(P.length).toBe(5)
    // P5: a workshop with no published version (first submission still in review)
    P.push((await rows(`SELECT p.provider_id::text AS id, max(v.version_no)::int AS v FROM provider_profiles p JOIN provider_profile_versions v USING (provider_id)
      WHERE p.published_version_no IS NULL GROUP BY p.provider_id ORDER BY p.provider_id::text COLLATE "C" LIMIT 1`))[0])
    for (const p of P) p.w = (await rows('SELECT max(version_no)::int + 1 AS n FROM provider_profile_versions WHERE provider_id=$1', [p.id]))[0].n
    // P0: one fake name (the bug report) + a Superseded fake version (history, never touched)
    await setOwner(P[0].id, 'Phan Văn Tiến'); await setNames(P[0].id, P[0].v, [fake(6)])
    await addVersion(P[0].id, P[0].v, P[0].w, 'Superseded', [fake(6)])
    // P1: two fake names; its working version still holds a fake one
    await setOwner(P[1].id, 'Đỗ Thị Hằng'); await setNames(P[1].id, P[1].v, [fake(1), fake(2)])
    await addVersion(P[1].id, P[1].v, P[1].w, 'Pending Verification', [fake(1)])
    // P2: a real name next to a fake one; the working version was already fixed by the workshop itself
    await setOwner(P[2].id, 'Trần Văn Bình'); await setNames(P[2].id, P[2].v, ['Nguyễn Thị Hoa', fake(3)])
    await addVersion(P[2].id, P[2].v, P[2].w, 'Revision Required', ['Lê Văn Cường'])
    // P3: fake names, but the owner name is itself fake → not changed, listed
    await setOwner(P[3].id, fake(9)); await setNames(P[3].id, P[3].v, [fake(4)])
    // P4: the owner name is already in the list next to a fake one → only the owner name stays
    await setOwner(P[4].id, 'Phan Văn Tiến'); await setNames(P[4].id, P[4].v, [' Phan Văn Tiến', fake(5)])
    // P5: no published version → nothing is changed for it
    await setNames(P[5].id, P[5].v, [fake(7)])
    // other leftovers for the survey
    await pg.pool.query(`UPDATE user_accounts SET email='demo84-private-h25@example.invalid' WHERE user_id=(SELECT user_id FROM provider_profiles WHERE provider_id=$1)`, [P[0].id])
    await pg.pool.query(`UPDATE experiences SET name='[DEMO] Nặn gốm H25', description=repeat('Lorem ipsum dolor sit amet ', 10)
      WHERE experience_id=(SELECT experience_id FROM experiences ORDER BY experience_id::text COLLATE "C" LIMIT 1)`)
    await pg.pool.query(`UPDATE audit_logs SET action='[DEMO] audit H25' WHERE audit_id=(SELECT audit_id FROM audit_logs ORDER BY audit_id::text COLLATE "C" LIMIT 1)`)
    // every seed OTP challenge has expired; one is made current again
    await pg.pool.query(`UPDATE registration_otp_challenges SET issued_at=now(), expires_at=now() + interval '10 minutes'
      WHERE challenge_id=(SELECT challenge_id FROM registration_otp_challenges ORDER BY challenge_id::text COLLATE "C" LIMIT 1)`)
    before = new Map()
    for (const p of P) for (const n of [p.v, p.w]) before.set(`${p.id}:${n}`, (await rows('SELECT artisan_names AS a FROM provider_profile_versions WHERE provider_id=$1 AND version_no=$2', [p.id, n]))[0]?.a ?? null)
    dir = mkdtempSync(join(tmpdir(), 'h25-'))
  }, 120_000)

  afterAll(async () => { if (dir) rmSync(dir, { recursive: true, force: true }); await pg?.close() })

  it('the survey scans every text / varchar / jsonb column once, changes nothing, prints counts and short examples', async () => {
    const h = await snapshot()
    const r = psql('h25_demo_survey.sql')
    expect(r.status, out(r)).toBe(0)
    const o = out(r)
    expect(await snapshot()).toBe(h)
    expect(o).toMatch(/provider_profile_versions\s*\|\s*artisan_names\s*\|\s*\d+\s*\|\s*\{.*Nghệ nhân mẫu/)
    expect(o).toMatch(/experiences\s*\|\s*name\s*\|\s*1\s*\|\s*\{.*\[DEMO\] Nặn gốm H25/)
    expect(o).toMatch(/villages\s*\|\s*source_code\s*\|\s*\d+\s*\|/)
    // an example is at most 60 characters
    const lorem = o.split('\n').find(line => /experiences\s*\|\s*description\s*\|/.test(line))!
    expect(lorem).toBeTruthy()
    const example = lorem.split('|')[3].trim().replace(/^\{"?|"?\}$/g, '')
    expect(example.length).toBeLessThanOrEqual(60)
    expect(example.length).toBeGreaterThan(0)
    // columns of the column count are all listed, once
    expect(o).toMatch(/cot_da_quet\s*\|\s*cot_co_dau_vet[\s\S]*?\n\s*\d{2,}\s*\|\s*\d+/)
  })

  it('the survey prints no personal data: e-mail / phone / contact / token columns give a count only', async () => {
    const o = out(psql('h25_demo_survey.sql'))
    // every seed login e-mail is @example.invalid, so the count is all of them (+ the demo84 one set above)
    const emails = (await rows(`SELECT count(*)::int AS n FROM user_accounts WHERE email ~* 'example\\.invalid|demo84'`))[0].n
    expect(emails).toBeGreaterThan(1)
    expect(o).toMatch(new RegExp(`user_accounts\\s*\\|\\s*email\\s*\\|\\s*${emails}\\s*\\|\\s*\\(ẩn: dữ liệu cá nhân\\)`))
    expect(o).not.toContain('@example.invalid')
    expect(o).not.toContain('demo84-private')
    expect(o).not.toMatch(/\+84\d/)
  })

  it('the survey skips audit_logs and expired tokens / OTP challenges', () => {
    const o = out(psql('h25_demo_survey.sql'))
    expect(o).not.toMatch(/audit_logs\s*\|/)
    expect(o).not.toContain('audit H25')
    expect(o).toMatch(/registration_otp_challenges\s*\|\s*email\s*\|\s*1\s*\|/)
  })

  it('the survey shows the artisan-name plan: labels and versions to change', () => {
    const o = out(psql('h25_demo_survey.sql'))
    expect(o).toMatch(/versions_to_change\s*\n[-+\s]*\n\s*5\b/)
    expect(o).toMatch(/cong_khai\s*\|\s*chu_xuong_khong_ro\s*\|\s*1/)
    expect(o).toMatch(/dang_lam\s*\|\s*giu\s*\|\s*1/)
    expect(o).toMatch(/khong_ban_cong_khai\s*\|\s*1/)
    expect(o).toContain(P[3].id)
  })

  it('the backup refuses a folder inside the repository and a database that is not the PROD ref', () => {
    const inside = spawnSync('bash', [join(MANUAL, 'h25_artisan_backup.sh'), join(process.cwd(), 'h25-backup-test')], { env: pgEnv(), encoding: 'utf8' })
    expect(inside.status).not.toBe(0)
    expect(existsSync(join(process.cwd(), 'h25-backup-test'))).toBe(false)
    const noRef = spawnSync('bash', [join(MANUAL, 'h25_artisan_backup.sh'), join(dir, 'x')], { env: pgEnv({ HAB_H25_ANY_DB: '0' }), encoding: 'utf8' })
    expect(noRef.status).not.toBe(0)
    expect(out(noRef)).toMatch(/PROD/)
  })

  it('the backup holds the old and the planned names of exactly the versions to change', () => {
    const r = spawnSync('bash', [join(MANUAL, 'h25_artisan_backup.sh'), join(dir, 'b')], { env: pgEnv(), encoding: 'utf8' })
    expect(r.status, out(r)).toBe(0)
    const lines = readFileSync(join(dir, 'b', 'h25_artisan_backup.csv'), 'utf8').trim().split('\n')
    expect(lines[0]).toBe('provider_id,version_no,kind,old_names,new_names')
    expect(lines.length).toBe(1 + 5)
  })

  it('a dry run changes nothing; apply=1 needs -v expect equal to the survey', async () => {
    const h = await snapshot()
    const dry = psql('h25_artisan_apply.sql')
    expect(dry.status, out(dry)).toBe(0)
    expect(out(dry)).toMatch(/DRY RUN: ROLLBACK/)
    expect(out(dry)).toMatch(/planned\s*\|\s*changed[\s\S]*?\b5\s*\|\s*5\b/)
    expect(psql('h25_artisan_apply.sql', { apply: '1' }).status).not.toBe(0)
    const wrong = psql('h25_artisan_apply.sql', { apply: '1', expect: '4' })
    expect(wrong.status).not.toBe(0)
    expect(out(wrong)).toMatch(/expect/)
    expect(await snapshot()).toBe(h)
  })

  it('the real run puts the owner name in place of the fake names, keeps the rest', async () => {
    const r = psql('h25_artisan_apply.sql', { apply: '1', expect: '5' })
    expect(r.status, out(r)).toBe(0)
    expect(out(r)).toMatch(/apply=1: COMMIT/)
    expect(await names(P[0].id, P[0].v)).toEqual(['Phan Văn Tiến'])
    expect(await names(P[0].id, P[0].w)).toEqual([fake(6)]) // Superseded: untouched
    expect(await names(P[1].id, P[1].v)).toEqual(['Đỗ Thị Hằng'])
    expect(await names(P[1].id, P[1].w)).toEqual(['Đỗ Thị Hằng']) // working version still fake → fixed
    expect(await names(P[2].id, P[2].v)).toEqual(['Nguyễn Thị Hoa', 'Trần Văn Bình'])
    expect(await names(P[2].id, P[2].w)).toEqual(['Lê Văn Cường']) // fixed by the workshop itself → kept
    expect(await names(P[3].id, P[3].v)).toEqual([fake(4)]) // owner name not usable → kept, listed
    expect(await names(P[4].id, P[4].v)).toEqual(['Phan Văn Tiến'])
    expect(await names(P[5].id, P[5].v)).toEqual([fake(7)]) // no published version → kept
    // nothing else changed: every other version keeps its names
    const all = await rows('SELECT provider_id::text AS id, version_no AS n, artisan_names AS a FROM provider_profile_versions')
    const changed = new Set([`${P[0].id}:${P[0].v}`, `${P[1].id}:${P[1].v}`, `${P[1].id}:${P[1].w}`, `${P[2].id}:${P[2].v}`, `${P[4].id}:${P[4].v}`])
    for (const row of all) {
      const key = `${row.id}:${row.n}`
      if (!changed.has(key) && before.has(key)) expect(row.a, key).toEqual(before.get(key))
    }
  })

  it('a second run changes nothing (survey 0, apply expect=0)', async () => {
    const s = out(psql('h25_demo_survey.sql'))
    expect(s).toMatch(/versions_to_change\s*\n[-+\s]*\n\s*0\b/)
    const h = await snapshot()
    const r = psql('h25_artisan_apply.sql', { apply: '1', expect: '0' })
    expect(r.status, out(r)).toBe(0)
    expect(await snapshot()).toBe(h)
  })

  it('restore puts the old names back where they are still what H25 wrote, skips a version changed since', async () => {
    await setNames(P[0].id, P[0].v, ['Phan Văn Tiến', 'Ngô Thị Lan']) // the workshop edited it after H25
    const h = await snapshot()
    const dry = psql('h25_artisan_restore.sql', { dir: join(dir, 'b') })
    expect(dry.status, out(dry)).toBe(0)
    expect(await snapshot()).toBe(h)
    const r = psql('h25_artisan_restore.sql', { dir: join(dir, 'b'), apply: '1' })
    expect(r.status, out(r)).toBe(0)
    expect(out(r)).toMatch(/restored\s*\|\s*skipped[\s\S]*?\b4\s*\|\s*1\b/)
    expect(await names(P[0].id, P[0].v)).toEqual(['Phan Văn Tiến', 'Ngô Thị Lan'])
    expect(await names(P[1].id, P[1].v)).toEqual([fake(1), fake(2)])
    expect(await names(P[1].id, P[1].w)).toEqual([fake(1)])
    expect(await names(P[2].id, P[2].v)).toEqual(['Nguyễn Thị Hoa', fake(3)])
    expect(await names(P[4].id, P[4].v)).toEqual([' Phan Văn Tiến', fake(5)])
  })
})
